// EXPORTS: ApiError, IProjectConfig, dtoToConfig, login, register, fetchMe, updateMyPhoneInfo, fetchUsers, fetchRuns, fetchActiveRuns, upsertRuns, updateRun, deleteRuns, fetchMachines, upsertMachines, updateMachine, deleteMachines, fetchProjects, createProject, createDefaultProjects, patchProject, archiveProject, restoreProject, deleteProject, adminExportBackup, adminImportBackup, saveProjectCache, loadProjectCache
import type {
  IActiveRunsResponse,
  IAuthResponse,
  IMachineInfo,
  IMeResponse,
  IPhoneInfo,
  IProjectDTO,
  IRunRecord,
  IRunsSnapshot,
  IUserDTO,
  ProjectStatus,
} from '@shared/api-types';
import { logger } from '@/lib/logger';
import { scopedStorage } from '@/lib/storage';
import {
  clearCachedUser,
  clearToken,
  loadToken,
} from '@/lib/auth';
import { DEFAULT_ABORT_TAGS, DEFAULT_CLEAN_MODES } from '@/lib/run-storage';

/**
 * 自建服务器同步层（替代原飞书多维表格 cloud-sync）。
 * 函数签名与原 cloud-sync 尽量对齐，AppStore 同步状态机（轮询/写队列/指纹短路）不变：
 * - 记录 id / 机器 id 即服务端主键，不再需要「行 id 映射」
 * - 服务端整条 upsert（last-write-wins），与原多维表格行为一致
 */

/** 服务端错误（带 HTTP 状态码；status = 0 表示网络不可达） */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** 登录态失效广播事件名（request 内 401 时触发，AppStore 监听后回到登录页） */
export const UNAUTHORIZED_EVENT = 'poolbot:unauthorized';

/** 项目状态：启用中可正常使用，归档后不再出现在项目下拉与使用流程中（数据保留可查） */
export type { ProjectStatus, IRunsSnapshot };

/** 项目配置（前端使用的形态：ids 用于权限判断与提交，names 用于展示） */
export interface IProjectConfig {
  /** 项目 id（服务端主键；本地新建尚未同步时为 0） */
  id: number;
  name: string;
  /** 成员姓名（展示用） */
  members: string[];
  /** 成员用户 id（权限判断用） */
  memberIds: number[];
  /** 项目管理员姓名（展示用） */
  admins: string[];
  /** 项目管理员用户 id（权限判断用） */
  adminIds: number[];
  cleanModes: string[];
  /** 终止原因快捷标签（项目级共享，成员均可维护） */
  abortTags: string[];
  status?: ProjectStatus;
}

/** DTO → 前端项目配置 */
export function dtoToConfig(dto: IProjectDTO): IProjectConfig {
  return {
    id: dto.id,
    name: dto.name,
    members: dto.memberNames,
    memberIds: dto.memberIds,
    admins: dto.adminNames,
    adminIds: dto.adminIds,
    cleanModes: dto.cleanModes,
    abortTags: dto.abortTags,
    status: dto.status,
  };
}

/* ------------------------------ 请求封装 ------------------------------ */

/** 发起 /api 请求：自动携带 token；非 2xx 抛 ApiError；
 * 401（非登录接口）时清 token 并广播登录态失效 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = loadToken();
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiError('无法连接服务器，请检查网络或服务状态', 0);
  }
  if (!res.ok) {
    let msg = `请求失败（HTTP ${res.status}）`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // 响应体不是 JSON：保留默认文案
    }
    if (res.status === 401 && token && !path.startsWith('/auth/')) {
      clearToken();
      clearCachedUser();
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    throw new ApiError(msg, res.status);
  }
  return (await res.json()) as T;
}

/** 去掉客户端本地标记（pendingSync），避免污染服务端数据 */
function toWire(run: IRunRecord): IRunRecord {
  return { ...run, pendingSync: undefined };
}

/* ------------------------------ 认证 ------------------------------ */

export async function login(
  username: string,
  password: string
): Promise<IAuthResponse> {
  return request<IAuthResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export async function register(
  username: string,
  password: string,
  displayName: string
): Promise<IAuthResponse> {
  return request<IAuthResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password, displayName }),
  });
}

export async function fetchMe(): Promise<IMeResponse> {
  return request<IMeResponse>('/me');
}

/** 更新当前登录用户的个人手机信息（仅本人） */
export async function updateMyPhoneInfo(
  phoneInfo: IPhoneInfo
): Promise<IUserDTO> {
  return request<IUserDTO>('/me/phone-info', {
    method: 'PATCH',
    body: JSON.stringify({ phoneInfo }),
  });
}

/** 全部用户（项目管理对话框选人 / 姓名解析用） */
export async function fetchUsers(): Promise<IUserDTO[]> {
  const res = await request<{ users: IUserDTO[] }>('/users');
  return res.users;
}

/* ------------------------------ 跑机记录 ------------------------------ */

/** 拉取某项目的跑机记录快照（已结束 + 进行中分列，均按开始时间倒序） */
export async function fetchRuns(projectId: number): Promise<IRunsSnapshot> {
  const res = await request<IRunsSnapshot>(`/projects/${projectId}/runs`);
  const runs = [...res.runs].sort((a, b) => b.startedAt - a.startedAt);
  const activeRuns = [...res.activeRuns].sort(
    (a, b) => b.startedAt - a.startedAt
  );
  return { runs, activeRuns };
}

/** 轻量拉取某项目的进行中记录（10 秒轮询专用，服务端过滤） */
export async function fetchActiveRuns(
  projectId: number
): Promise<IRunsSnapshot> {
  const res = await request<IActiveRunsResponse>(
    `/projects/${projectId}/runs/active`
  );
  const activeRuns = [...res.activeRuns].sort(
    (a, b) => b.startedAt - a.startedAt
  );
  return { runs: [], activeRuns };
}

/** 批量整条 upsert（发起即上云 / 完结批量写 / 补写共用，幂等） */
export async function upsertRuns(
  projectId: number,
  runs: IRunRecord[]
): Promise<void> {
  if (runs.length === 0) return;
  await request(`/projects/${projectId}/runs`, {
    method: 'POST',
    body: JSON.stringify({ runs: runs.map(toWire) }),
  });
}

/** 单条更新（暂停/恢复/完结/编辑/接手）：整条覆盖，last-write-wins */
export async function updateRun(
  projectId: number,
  run: IRunRecord
): Promise<void> {
  await request(`/runs/${encodeURIComponent(run.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ run: toWire(run), projectId }),
  });
}

/** 删除跑机记录（幂等：不存在的 id 静默成功） */
export async function deleteRuns(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await request('/runs', { method: 'DELETE', body: JSON.stringify({ ids }) });
}

/* ------------------------------ 机器登记 ------------------------------ */

/** 拉取某项目的全部机器登记（按登记时间倒序） */
export async function fetchMachines(projectId: number): Promise<IMachineInfo[]> {
  const res = await request<{ machines: IMachineInfo[] }>(
    `/projects/${projectId}/machines`
  );
  return [...res.machines].sort((a, b) => b.createdAt - a.createdAt);
}

/** 批量登记/upsert（服务端按 (项目, 机器编号) 查重跳过重复） */
export async function upsertMachines(
  projectId: number,
  machines: IMachineInfo[]
): Promise<void> {
  if (machines.length === 0) return;
  await request(`/projects/${projectId}/machines`, {
    method: 'POST',
    body: JSON.stringify({ machines }),
  });
}

/** 单条更新机器登记 */
export async function updateMachine(
  projectId: number,
  machine: IMachineInfo
): Promise<void> {
  await request(`/machines/${encodeURIComponent(machine.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ machine, projectId }),
  });
}

/** 删除机器登记（幂等） */
export async function deleteMachines(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await request('/machines', {
    method: 'DELETE',
    body: JSON.stringify({ ids }),
  });
}

/** 按机器 SN 从外部平台查询 DeviceID（服务端代理 ci.xingmai，避免跨域与凭证外泄） */
export async function lookupDeviceId(
  sn: string
): Promise<{ deviceId: string; fwVersion?: string; pluginVersion?: string }> {
  return request<{
    deviceId: string;
    fwVersion?: string;
    pluginVersion?: string;
  }>('/device-lookup', {
    method: 'POST',
    body: JSON.stringify({ sn }),
  });
}

/* ------------------------------ 项目配置 ------------------------------ */

/** 拉取全部项目（启用 + 归档分组） */
export async function fetchProjects(): Promise<{
  projects: IProjectConfig[];
  archived: IProjectConfig[];
}> {
  const res = await request<{ projects: IProjectDTO[]; archived: IProjectDTO[] }>(
    '/projects'
  );
  const toCfg = (p: IProjectDTO) => dtoToConfig(p);
  return {
    projects: res.projects.map(toCfg),
    archived: res.archived.map(toCfg),
  };
}

/** 创建项目（仅工具管理员） */
export async function createProject(input: {
  name: string;
  adminIds: number[];
  memberIds?: number[];
  cleanModes?: string[];
  abortTags?: string[];
}): Promise<IProjectConfig> {
  const dto = await request<IProjectDTO>('/projects', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return dtoToConfig(dto);
}

/** 首次使用：初始化 A1 / F0 两个默认项目（仅工具管理员） */
export async function createDefaultProjects(adminUserId: number): Promise<void> {
  const mk = (name: string) =>
    createProject({
      name,
      adminIds: [adminUserId],
      cleanModes: [...DEFAULT_CLEAN_MODES],
      abortTags: [...DEFAULT_ABORT_TAGS],
    }).catch((error) => {
      logger.warn(`默认项目 ${name} 初始化失败:`, String(error));
    });
  await Promise.all([mk('A1'), mk('F0')]);
}

/** 更新项目配置（部分字段提交：仅传需要变更的键） */
export async function patchProject(
  projectId: number,
  patch: {
    name?: string;
    cleanModes?: string[];
    abortTags?: string[];
    memberIds?: number[];
    adminIds?: number[];
  }
): Promise<IProjectConfig> {
  const dto = await request<IProjectDTO>(`/projects/${projectId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return dtoToConfig(dto);
}

/** 归档项目（仅工具管理员） */
export async function archiveProject(projectId: number): Promise<void> {
  await request(`/projects/${projectId}/archive`, { method: 'POST' });
}

/** 恢复已归档项目（仅工具管理员） */
export async function restoreProject(projectId: number): Promise<void> {
  await request(`/projects/${projectId}/restore`, { method: 'POST' });
}

/** 删除项目配置（仅工具管理员；跑机/机器数据保留为遗留数据） */
export async function deleteProject(projectId: number): Promise<void> {
  await request(`/projects/${projectId}`, { method: 'DELETE' });
}

/* ------------------------------ 管理员备份 ------------------------------ */

/** 全库备份导出（仅工具管理员）：JSON Blob，调用方负责触发下载 */
export async function adminExportBackup(): Promise<Blob> {
  const token = loadToken();
  let res: Response;
  try {
    res = await fetch('/api/admin/export', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    throw new ApiError('无法连接服务器，请检查网络或服务状态', 0);
  }
  if (!res.ok) {
    let msg = `备份导出失败（HTTP ${res.status}）`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // 非 JSON 响应体，保留默认文案
    }
    throw new ApiError(msg, res.status);
  }
  return res.blob();
}

/** 全库恢复（仅工具管理员）：整库替换，调用方需二次确认 */
export async function adminImportBackup(data: unknown): Promise<void> {
  await request('/admin/import', {
    method: 'POST',
    body: JSON.stringify({ data }),
  });
}

/* ------------------------------ 项目数据本地缓存 ------------------------------ */

const CACHE_PREFIX = '__poolbot_server_cache_';

/** 项目数据缓存（stale-while-revalidate：打开秒开，后台同步服务器） */
export interface IProjectCache {
  /** 已结束的跑机记录（与服务端口径一致，不含进行中） */
  runs: IRunRecord[];
  /** 进行中的跑机记录（上次同步的服务器快照，二次打开秒展示） */
  activeRuns?: IRunRecord[];
  /** 机器登记 */
  machines: IMachineInfo[];
  /** 缓存写入时间（ms） */
  savedAt: number;
}

/** 写入项目数据缓存（失败静默，缓存仅加速不影响正确性） */
export function saveProjectCache(projectId: number, cache: IProjectCache): void {
  try {
    scopedStorage.setItem(CACHE_PREFIX + projectId, JSON.stringify(cache));
  } catch (error) {
    logger.warn('项目缓存写入失败:', String(error));
  }
}

/** 读取项目数据缓存（无缓存/结构异常返回 null） */
export function loadProjectCache(projectId: number): IProjectCache | null {
  try {
    const raw = scopedStorage.getItem(CACHE_PREFIX + projectId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<IProjectCache>;
    if (!Array.isArray(parsed.runs) || !Array.isArray(parsed.machines)) return null;
    return {
      runs: parsed.runs,
      activeRuns: Array.isArray(parsed.activeRuns) ? parsed.activeRuns : [],
      machines: parsed.machines,
      savedAt: Number(parsed.savedAt) || 0,
    };
  } catch {
    return null;
  }
}
