import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';
import type { IAuthResponse, IPhoneInfo, IUserDTO } from '@shared/api-types';
import { scopedStorage } from '@/lib/storage';
import { logger } from '@/lib/logger';
import {
  clearCachedUser,
  clearToken,
  loadCachedUser,
  loadToken,
  saveCachedUser,
  saveToken,
} from '@/lib/auth';
import * as api from '@/lib/api-client';
import type { IProjectConfig } from '@/lib/api-client';
import { ApiError } from '@/lib/api-client';
import {
  loadAbortTags,
  loadActiveRuns,
  loadCleanModes,
  loadPhoneInfo,
  loadRuns,
  runsFingerprint,
  saveActiveRuns,
  savePhoneInfo as persistPhoneInfo,
  saveRuns,
  type IRunRecord,
} from '@/lib/run-storage';
import {
  loadMachines,
  saveMachines,
  type IMachineInfo,
} from '@/lib/machine-registry';
import { isProjectAdmin, isToolAdmin } from '@/lib/permissions';

/** 同步模式：cloud = 已连接服务器（多人同步）；local = 服务器不可达，退回单机本地存储 */
export type SyncMode = 'cloud' | 'local';

/** 二维码 data URL 的轻量指纹（避免把超长 base64 拼进整体指纹字符串） */
function qrFingerprint(qr: string | undefined): string {
  if (!qr) return '';
  let h = 5381;
  for (let i = 0; i < qr.length; i++) h = ((h << 5) + h + qr.charCodeAt(i)) | 0;
  return `${(h >>> 0).toString(36)}:${qr.length}`;
}

/** 机器集合指纹：登记字段无变化时轮询刷新不触发 re-render */
function machinesFingerprint(machines: IMachineInfo[]): string {
  if (machines.length === 0) return '0';
  return `${machines.length}::${machines
    .map((m) => `${m.id}|${m.machineId}|${m.sn}|${m.deviceId ?? ''}|${m.stage}|${m.tester}|${m.firmwareVersion ?? ''}|${m.pluginVersion ?? ''}|${m.dustbinType ?? ''}|${m.archived ? '1' : '0'}|${qrFingerprint(m.qrCode)}`)
    .sort()
    .join(';')}`;
}

/** 应用全局状态：登录态 / 项目隔离 / 服务器同步数据与写操作 */
export interface AppStoreValue {
  /** 初始化中（登录态检查 + 服务器连接） */
  initializing: boolean;
  /** 当前登录用户（未登录为 null → 渲染登录页） */
  me: IUserDTO | null;
  /** 同步模式 */
  mode: SyncMode;
  /** 服务器不可用原因（离线模式下展示） */
  cloudError: string | null;
  /** 当前用户姓名（展示与署名用） */
  userName: string;

  /** 全部项目配置（仅启用状态） */
  projects: IProjectConfig[];
  /** 已归档项目配置（归档区展示用，不进入使用流程） */
  archivedProjects: IProjectConfig[];
  /** 当前项目名称（cloud 模式未选项目时为 null） */
  currentProject: string | null;
  /** 我所在名单的项目 */
  myProjects: IProjectConfig[];

  /** 当前项目全部跑机记录 */
  runs: IRunRecord[];
  /** 本机未上云的进行中任务（旧版本地任务或服务器写入失败兜底，引导迁移） */
  unsyncedActiveRuns: IRunRecord[];
  /** 当前项目全部机器登记 */
  machines: IMachineInfo[];
  /** 当前项目清洁模式选项 */
  cleanModes: string[];
  /** 当前项目终止原因快捷标签（项目级共享） */
  abortTags: string[];
  /** 当前登录用户的个人手机信息（仅本人可见并维护，不随项目变化） */
  phoneInfo: IPhoneInfo;

  /** 当前项目数据首次加载中 */
  dataLoading: boolean;
  /** 后台同步中 */
  syncing: boolean;
  /** 上次成功同步时间戳 */
  lastSyncedAt: number | null;

  /** 登录 / 注册 / 退出 */
  login: (username: string, password: string) => Promise<void>;
  register: (
    username: string,
    password: string,
    displayName: string
  ) => Promise<void>;
  logout: () => void;

  selectProject: (id: number) => void;
  refresh: () => Promise<void>;
  retryCloud: () => void;

  addRuns: (newRuns: IRunRecord[]) => void;
  updateRun: (id: string, updater: (run: IRunRecord) => IRunRecord) => void;
  removeRuns: (ids: string[]) => void;
  /** 接手云端进行中任务（获得本机操作权，发起设备提示并失去操作权） */
  takeoverRun: (id: string) => void;
  /** 旧版本地未完结任务转为云端进行中记录 */
  migrateActiveRun: (id: string) => void;
  /** 发起前校验机器是否空闲：返回冲突操作人，null 可发起 */
  ensureMachineFree: (machineId: string) => Promise<string | null>;

  addMachines: (machines: IMachineInfo[]) => void;
  updateMachines: (patches: { id: string; changes: Partial<IMachineInfo> }[]) => void;
  updateMachine: (id: string, changes: Partial<IMachineInfo>) => void;
  removeMachines: (ids: string[]) => void;

  saveCleanModes: (modes: string[]) => void;
  /** 保存终止原因快捷标签（项目成员均可维护） */
  saveAbortTags: (tags: string[]) => void;
  /** 保存个人手机信息（仅本人，随登录用户） */
  savePhoneInfo: (info: IPhoneInfo) => void;
  saveProjectConfig: (
    config: IProjectConfig,
    options?: { silentSuccess?: boolean }
  ) => void;
  /** 归档项目（仅工具管理员） */
  archiveProject: (id: number) => void;
  /** 删除项目配置（仅工具管理员，项目数据服务器保留为遗留数据） */
  deleteProject: (id: number) => void;
  /** 恢复已归档项目（仅工具管理员） */
  restoreProject: (id: number) => void;
}

const StoreContext = createContext<AppStoreValue | null>(null);

const LAST_PROJECT_KEY = '__poolbot_last_project';

/** 提取错误信息 */
function errMsg(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error ?? '').slice(0, 120);
}

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [initializing, setInitializing] = useState(true);
  /** 当前登录用户（服务器身份；离线兜底用缓存） */
  const [me, setMe] = useState<IUserDTO | null>(null);
  const [mode, setMode] = useState<SyncMode>('local');
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [projects, setProjects] = useState<IProjectConfig[]>([]);
  const [archivedProjects, setArchivedProjects] = useState<
    IProjectConfig[]
  >([]);
  /** 当前项目 id（同步与权限判断的内部主键） */
  const [currentProjectId, setCurrentProjectId] = useState<number | null>(null);
  const [runs, setRuns] = useState<IRunRecord[]>([]);
  /** 本机未上云的进行中任务（旧版本地任务 / 服务器写入失败兜底） */
  const [unsyncedActiveRuns, setUnsyncedActiveRuns] = useState<IRunRecord[]>([]);
  const [machines, setMachines] = useState<IMachineInfo[]>([]);
  const [cleanModes, setCleanModes] = useState<string[]>(() => loadCleanModes());
  const [abortTags, setAbortTags] = useState<string[]>(() => loadAbortTags());
  const [phoneInfo, setPhoneInfo] = useState<IPhoneInfo>(() => loadPhoneInfo());
  const [dataLoading, setDataLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  /** 当前项目名称（展示用，由项目列表派生） */
  const currentProject = useMemo(
    () => projects.find((p) => p.id === currentProjectId)?.name ?? null,
    [projects, currentProjectId]
  );
  const userName = me?.displayName ?? '';

  /** 数据镜像 ref：写操作需要同步读到最新数据 */
  const runsRef = useRef<IRunRecord[]>([]);
  const machinesRef = useRef<IMachineInfo[]>([]);
  const projectsRef = useRef<IProjectConfig[]>([]);
  const archivedProjectsRef = useRef<IProjectConfig[]>([]);
  const meRef = useRef<IUserDTO | null>(null);
  /** 项目配置镜像 ref（setState 后同步代码立即读最新值用） */
  const cleanModesRef = useRef<string[]>(cleanModes);
  const abortTagsRef = useRef<string[]>(abortTags);
  const phoneInfoRef = useRef<IPhoneInfo>(phoneInfo);
  /** 项目列表指纹：无变化时跳过 setState，避免每 30 秒全量刷新无谓 re-render */
  const projectsFingerprintRef = useRef<string>('');
  const modeRef = useRef<SyncMode>('local');
  const projectRef = useRef<number | null>(null);
  /** 当前 runs 状态所属项目 id（防止跨项目合并残留） */
  const runsProjectRef = useRef<number | null>(null);
  /** 服务器进行中记录 ID 集（区分本机未上云任务，避免把云端任务重复存入本机活动库） */
  const cloudActiveIdsRef = useRef<Set<string>>(new Set());
  /** 上一轮快照的云端进行中 ID 集：曾上云但已消失的记录（被其他设备结束/删除）
   * 不算本机未上云任务，避免残留幽灵卡片 */
  const prevCloudActiveIdsRef = useRef<Set<string>>(new Set());
  /** 云端写操作串行队列 */
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const queueBusyRef = useRef(false);
  /** refresh 节流 */
  const lastRefreshRef = useRef(0);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    projectRef.current = currentProjectId;
  }, [currentProjectId]);
  useEffect(() => {
    meRef.current = me;
  }, [me]);

  const applyRuns = useCallback((updater: (prev: IRunRecord[]) => IRunRecord[]) => {
    runsRef.current = updater(runsRef.current);
    setRuns(runsRef.current);
  }, []);
  /** 统一更新清洁模式（state + ref 同步，避免 setState 后读旧镜像） */
  const updateCleanModes = useCallback((modes: string[]) => {
    cleanModesRef.current = modes;
    setCleanModes(modes);
  }, []);
  /** 统一更新终止标签（state + ref 同步） */
  const updateAbortTags = useCallback((tags: string[]) => {
    abortTagsRef.current = tags;
    setAbortTags(tags);
  }, []);
  /** 统一更新个人手机信息（state + ref 同步） */
  const updatePhoneInfo = useCallback((info: IPhoneInfo) => {
    phoneInfoRef.current = info;
    setPhoneInfo(info);
  }, []);

  /** 登录后从服务器身份同步个人手机信息（本地模式回退 localStorage 初值） */
  useEffect(() => {
    if (me) updatePhoneInfo(me.phoneInfo ?? {});
  }, [me, updatePhoneInfo]);

  const applyMachines = useCallback(
    (updater: (prev: IMachineInfo[]) => IMachineInfo[]) => {
      machinesRef.current = updater(machinesRef.current);
      setMachines(machinesRef.current);
    },
    []
  );
  const applyProjects = useCallback(
    (updater: (prev: IProjectConfig[]) => IProjectConfig[]) => {
      projectsRef.current = updater(projectsRef.current);
      setProjects(projectsRef.current);
    },
    []
  );
  const applyArchived = useCallback(
    (updater: (prev: IProjectConfig[]) => IProjectConfig[]) => {
      archivedProjectsRef.current = updater(archivedProjectsRef.current);
      setArchivedProjects(archivedProjectsRef.current);
    },
    []
  );

  /** 按状态拆分项目列表并写入启用/归档两组状态 */
  const applyProjectLists = useCallback(
    (list: IProjectConfig[]) => {
      applyProjects(() => list.filter((p) => p.status !== '归档'));
      applyArchived(() => list.filter((p) => p.status === '归档'));
    },
    [applyProjects, applyArchived]
  );

  /** 应用服务器项目列表：配置指纹无变化时跳过；
   * 与 runs 数据解耦——他端删除标签/改清洁模式后，本端 runs 无变化也能同步到新配置 */
  const applyCloudProjects = useCallback(
    (list: IProjectConfig[], projectId: number) => {
      // 写队列进行中：本轮快照可能在本端提交前读出（读到旧值），
      // 此时覆盖会把刚删除的标签/刚改的清洁模式「弹回来」；跳过应用与指纹更新，
      // 队列空闲后的下一轮同步（写后刷新或 30 秒轮询）再统一对齐
      if (queueBusyRef.current) return;
      const fp = JSON.stringify(
        list
          .map((p) =>
            [
              p.id,
              p.name,
              p.status ?? '',
              p.memberIds.join(','),
              p.adminIds.join(','),
              p.cleanModes.join(','),
              p.abortTags.join(','),
            ].join('#')
          )
          .sort()
      );
      if (projectsFingerprintRef.current === fp) return;
      projectsFingerprintRef.current = fp;
      applyProjectLists(list);
      const cfg = list.find((p) => p.id === projectId && p.status !== '归档');
      if (cfg) {
        if (cleanModesRef.current.join(',') !== cfg.cleanModes.join(','))
          updateCleanModes(cfg.cleanModes);
        if (abortTagsRef.current.join(',') !== cfg.abortTags.join(','))
          updateAbortTags(cfg.abortTags);
      }
    },
    [applyProjectLists, updateCleanModes, updateAbortTags]
  );

  /* --------------------------- 云端数据加载 --------------------------- */

  /** 将服务器跑机快照合并进本机状态（全量/轻量刷新共用）：
   * - 服务器进行中记录为权威，直接进列表（跨设备可见、可接手）
   * - 本机活动库中已成功上云的记录剔除（以服务器为准，避免重复）
   * - 未上云的进行中记录保留在本机活动库（旧任务迁移/写失败兑底），暴露给迁移引导 */
  const applyRunsSnapshot = useCallback(
    (
      project: number,
      runsRes: api.IRunsSnapshot,
      projectList: IProjectConfig[]
    ): boolean => {
      const cloudActiveIds = new Set(runsRes.activeRuns.map((r) => r.id));
      cloudActiveIdsRef.current = cloudActiveIds;
      const prevCloudActiveIds = prevCloudActiveIdsRef.current;
      prevCloudActiveIdsRef.current = cloudActiveIds;
      // prev 属于其他项目时（首次加载/切换项目/重试），先回落到该项目本机活动库
      const prevRuns =
        runsProjectRef.current === project ? runsRef.current : loadActiveRuns(String(project));
      runsProjectRef.current = project;
      const isActiveRun = (r: IRunRecord) => r.status === 'running' || r.status === 'paused';
      const cloudEndedIds = new Set(runsRes.runs.map((r) => r.id));
      const localActive = prevRuns.filter(isActiveRun);
      // 本地待同步兑底：仅保留带 pendingSync 标记（本地新增/完结尚未确认写入服务器）的已结束记录。
      // 无标记且服务器已不存在的记录 = 已被其他成员删除，直接丢弃（服务器为准，不残留）
      const localPending = prevRuns.filter(
        (r) =>
          !isActiveRun(r) &&
          !cloudEndedIds.has(r.id) &&
          !cloudActiveIds.has(r.id) &&
          r.pendingSync === true
      );
      // 本机已上云的进行中任务由服务器权威数据替代；未上云的保留（等待迁移或重试）。
      // 曾出现在服务器但本轮消失的记录（被其他设备结束/删除）直接丢弃，不残留幽灵卡片
      const localUnsynced = localActive.filter(
        (r) => !cloudActiveIds.has(r.id) && !prevCloudActiveIds.has(r.id)
      );
      saveActiveRuns(String(project), [...localUnsynced, ...localPending]);
      const merged: IRunRecord[] = [
        ...localUnsynced,
        ...runsRes.activeRuns,
        ...localPending,
        ...runsRes.runs,
      ];
      setUnsyncedActiveRuns(localUnsynced);
      // 项目配置（成员/清洁模式/终止标签）以服务器为准，与 runs 指纹解耦：
      // 他端删除标签后本端 runs 无变化时也要应用新配置，否则已删标签一直显示
      applyCloudProjects(projectList, project);
      // 无变化短路：拉回数据与当前完全一致时不再触发全量 re-render 与缓存重写
      // （千条级记录下 React 全量重渲染是轮询卡顿主因）
      if (runsProjectRef.current === project && runsFingerprint(merged) === runsFingerprint(prevRuns)) {
        setLastSyncedAt(Date.now());
        return false;
      }
      runsRef.current = merged;
      setRuns(runsRef.current);
      setLastSyncedAt(Date.now());
      return true;
    },
    [applyCloudProjects]
  );
  /** 轻量合并：仅用服务器进行中快照刷新（10 秒轮询专用）：
   * - 已结束记录完全不动（由本机写后刷新 / 30 秒全量刷新负责）
   * - 服务器进行中为权威；本机未上云活动保留；曾上云但本轮消失的丢弃（防幽灵卡片）
   * - 无变化短路：不 setState、不重写项目缓存 */
  const applyActiveSnapshot = useCallback(
    (project: number, activeRes: api.IRunsSnapshot) => {
      const prevRuns =
        runsProjectRef.current === project ? runsRef.current : loadActiveRuns(String(project));
      // 全量数据未就绪（切换项目窗口期）时轻量合并结果不完整，禁止覆盖项目缓存
      const hadFullData = runsProjectRef.current === project;
      const cloudActiveIds = new Set(activeRes.activeRuns.map((r) => r.id));
      const prevCloudActiveIds = prevCloudActiveIdsRef.current;
      prevCloudActiveIdsRef.current = cloudActiveIds;
      cloudActiveIdsRef.current = cloudActiveIds;
      const isActiveRun = (r: IRunRecord) => r.status === 'running' || r.status === 'paused';
      const endedRuns = prevRuns.filter((r) => !isActiveRun(r));
      const localActive = prevRuns.filter(isActiveRun);
      const localUnsynced = localActive.filter(
        (r) => !cloudActiveIds.has(r.id) && !prevCloudActiveIds.has(r.id)
      );
      const merged: IRunRecord[] = [...localUnsynced, ...activeRes.activeRuns, ...endedRuns];
      runsProjectRef.current = project;
      if (runsFingerprint(merged) === runsFingerprint(prevRuns)) {
        setLastSyncedAt(Date.now());
        return;
      }
      saveActiveRuns(String(project), localUnsynced);
      runsRef.current = merged;
      setRuns(merged);
      setUnsyncedActiveRuns(localUnsynced);
      setLastSyncedAt(Date.now());
      // 仅进行中集合变化时才重写项目缓存（避免每 10 秒全量序列化 MB 级数据）
      if (hadFullData) {
        api.saveProjectCache(project, {
          runs: endedRuns,
          activeRuns: activeRes.activeRuns,
          machines: machinesRef.current,
          savedAt: Date.now(),
        });
      }
    },
    []
  );

  /** 拉取当前项目数据（跑机记录 + 机器登记 + 项目配置）
   * prefetchedProjects：启动路径已拉过的项目列表（含归档），传入则不再重复拉取 */
  const refreshInternal = useCallback(
    async (prefetchedProjects?: IProjectConfig[]) => {
    if (modeRef.current !== 'cloud' || projectRef.current == null) return;
    const project = projectRef.current;
    const [runsRes, machines, projectList] = await Promise.all([
      api.fetchRuns(project),
      api.fetchMachines(project),
      prefetchedProjects ??
        api.fetchProjects().then((r) => [...r.projects, ...r.archived]),
    ]);
    // 切换项目期间返回的旧数据丢弃
    if (projectRef.current !== project) return;
    // 机器登记无变化时短路，避免每 30 秒全量刷新触发无谓 re-render
    if (machinesFingerprint(machines) !== machinesFingerprint(machinesRef.current)) {
      machinesRef.current = machines;
      setMachines(machines);
    } else {
      machinesRef.current = machines;
    }
    // 写入项目数据缓存：下次打开秒开（后台同步刷新），含进行中快照；
    // 数据无变化时跳过，避免每 30 秒全量序列化 MB 级数据阻塞主线程
    const changed = applyRunsSnapshot(project, runsRes, projectList);
    if (changed) {
      api.saveProjectCache(project, {
        runs: runsRes.runs,
        activeRuns: runsRes.activeRuns,
        machines,
        savedAt: Date.now(),
      });
    }
  }, [applyRunsSnapshot]);

  /** 轻量刷新：仅拉进行中记录（服务端过滤，单次调用几条而非全量千条），
   * 跨设备进行中任务 10 秒内可见可接手；他机完结的已结束记录由 30 秒全量刷新/写后刷新负责 */
  const lightRefresh = useCallback(async () => {
    if (modeRef.current !== 'cloud' || projectRef.current == null) return;
    const project = projectRef.current;
    const activeRes = await api.fetchActiveRuns(project);
    if (projectRef.current !== project) return;
    applyActiveSnapshot(project, activeRes);
  }, [applyActiveSnapshot]);

  /** 公开刷新入口（带状态 + 节流） */
  const refresh = useCallback(async () => {
    if (modeRef.current !== 'cloud' || projectRef.current == null) return;
    if (Date.now() - lastRefreshRef.current < 3000) return;
    lastRefreshRef.current = Date.now();
    setSyncing(true);
    try {
      await refreshInternal();
    } catch (error) {
      logger.error('刷新失败:', String(error));
    } finally {
      setSyncing(false);
    }
  }, [refreshInternal]);

  /** 串行执行云端写操作，完成后统一刷新 */
  const withCloudWrite = useCallback(
    (task: () => Promise<void>) => {
      if (modeRef.current !== 'cloud') return;
      queueBusyRef.current = true;
      writeQueueRef.current = writeQueueRef.current
        .then(async () => {
          await task();
          await refreshInternal();
        })
        .catch(async (error) => {
          logger.error('服务器同步失败:', String(error));
          toast.error(`服务器同步失败：${errMsg(error)}，本机未同步数据已保留`);
          try {
            await refreshInternal();
          } catch {
            // 恢复失败静默，等待下轮轮询
          }
        })
        .finally(() => {
          queueBusyRef.current = false;
        });
    },
    [refreshInternal]
  );

  /* ------------------------------ 初始化 ------------------------------ */

  /** 用本地缓存秒开项目数据（返回是否命中）；服务器同步由调用方后台执行 */
  const applyProjectCache = useCallback((project: number): boolean => {
    const cached = api.loadProjectCache(project);
    if (!cached) return false;
    // 缓存含上次同步的服务器进行中快照；本机活动库中已上云的记录剔除，未上云的保留
    const cachedActiveIds = new Set((cached.activeRuns ?? []).map((r) => r.id));
    cloudActiveIdsRef.current = cachedActiveIds;
    prevCloudActiveIdsRef.current = new Set(cachedActiveIds);
    const localActive = loadActiveRuns(String(project));
    const localUnsynced = localActive.filter(
      (r) =>
        (r.status === 'running' || r.status === 'paused') &&
        !cachedActiveIds.has(r.id)
    );
    runsProjectRef.current = project;
    runsRef.current = [
      ...localUnsynced,
      ...(cached.activeRuns ?? []),
      // 本机活动库中已结束的记录仅保留待同步兑底（pendingSync），
      // 其余（含历史残留/服务器已删）不进秒开展示，后台同步后以服务器为准
      ...localActive.filter(
        (r) =>
          r.status !== 'running' &&
          r.status !== 'paused' &&
          r.pendingSync === true
      ),
      ...cached.runs,
    ];
    setUnsyncedActiveRuns(localUnsynced);
    machinesRef.current = cached.machines;
    setRuns(runsRef.current);
    setMachines(cached.machines);
    setLastSyncedAt(cached.savedAt);
    return true;
  }, []);

  /** 进入离线模式：恢复本机旧数据 + 上次项目的活动跑机（进行中计时） */
  const enterLocalMode = useCallback((message: string) => {
    setMode('local');
    modeRef.current = 'local';
    setCloudError(message);
    const last = scopedStorage.getItem(LAST_PROJECT_KEY);
    const active = last ? loadActiveRuns(last) : [];
    const activeIds = new Set(active.map((r) => r.id));
    runsProjectRef.current = null;
    runsRef.current = [...active, ...loadRuns().filter((r) => !activeIds.has(r.id))];
    machinesRef.current = loadMachines();
    setRuns(runsRef.current);
    setMachines(machinesRef.current);
    updateCleanModes(loadCleanModes());
    updateAbortTags(loadAbortTags());
    updatePhoneInfo(loadPhoneInfo());
  }, [updateCleanModes, updateAbortTags, updatePhoneInfo]);

  /** 连接服务器：拉项目列表 → 决定进入哪个项目 → 缓存秒开 + 后台刷新 */
  const initServer = useCallback(async () => {
    const meNow = meRef.current;
    if (!meNow) throw new Error('未登录');
    const resp = await api.fetchProjects();
    let enabled = resp.projects;
    // 仅启用项目参与首次初始化判断（全部归档不算首次使用）
    if (enabled.length === 0 && meNow.role === 'admin') {
      // 首次使用：初始化 A1 / F0 两个默认项目
      try {
        await api.createDefaultProjects(meNow.id);
        const again = await api.fetchProjects();
        enabled = again.projects;
      } catch (error) {
        logger.warn('默认项目初始化失败:', String(error));
      }
    }
    const list = [...enabled, ...resp.archived];
    applyProjectLists(list);

    // 决定进入哪个项目：上次选择（仍在名单内）优先，其次唯一名单匹配
    const last = scopedStorage.getItem(LAST_PROJECT_KEY);
    const myEnabled = enabled.filter((p) => p.memberIds.includes(meNow.id));
    let target: number | null = null;
    if (last) {
      const id = Number(last);
      const cfg = enabled.find((p) => p.id === id);
      if (cfg && cfg.memberIds.includes(meNow.id)) target = id;
    }
    if (target == null && myEnabled.length === 1) target = myEnabled[0].id;

    setMode('cloud');
    // modeRef 由渲染后的 effect 同步，但后续代码（后台刷新）在本次渲染前就要读它，
    // 必须在此同步赋值，否则 refreshInternal 的 mode 守卫会直接跳过初始加载
    modeRef.current = 'cloud';
    setCloudError(null);
    if (target != null) {
      // 先用本地缓存秒开（如有），未命中才显示加载态
      const cacheHit = applyProjectCache(target);
      if (!cacheHit) setDataLoading(true);
      setCurrentProjectId(target);
      projectRef.current = target;
      const cfg = enabled.find((p) => p.id === target);
      if (cfg) updateCleanModes(cfg.cleanModes);
      if (cfg) updateAbortTags(cfg.abortTags);
      // 服务器同步后台执行，不阻塞首屏（缓存命中时数据立即可见，顶栏显示同步中）
      setSyncing(true);
      (async () => {
        try {
          await refreshInternal(list);
        } catch (error) {
          logger.error('项目数据后台同步失败:', String(error));
          if (!cacheHit) {
            toast.error(`项目数据加载失败：${errMsg(error)}`);
          }
        } finally {
          setSyncing(false);
          setDataLoading(false);
        }
      })();
    } else {
      setCurrentProjectId(null);
      projectRef.current = null;
    }
  }, [applyProjectCache, applyProjectLists, refreshInternal, updateCleanModes, updateAbortTags]);

  /** 登录/注册成功后的统一处理 */
  const applyAuth = useCallback(
    async (res: IAuthResponse) => {
      saveToken(res.token);
      saveCachedUser(res.user);
      meRef.current = res.user;
      setMe(res.user);
      setInitializing(true);
      try {
        await initServer();
      } catch (error) {
        enterLocalMode(errMsg(error));
      } finally {
        setInitializing(false);
      }
    },
    [initServer, enterLocalMode]
  );

  const login = useCallback(
    async (username: string, password: string) => {
      await applyAuth(await api.login(username, password));
    },
    [applyAuth]
  );

  const register = useCallback(
    async (username: string, password: string, displayName: string) => {
      await applyAuth(await api.register(username, password, displayName));
    },
    [applyAuth]
  );

  const logout = useCallback(() => {
    clearToken();
    clearCachedUser();
    meRef.current = null;
    setMe(null);
    setMode('local');
    modeRef.current = 'local';
    setCurrentProjectId(null);
    projectRef.current = null;
    runsProjectRef.current = null;
    applyProjects(() => []);
    applyArchived(() => []);
    runsRef.current = [];
    setRuns([]);
    machinesRef.current = [];
    setMachines([]);
    setUnsyncedActiveRuns([]);
    setCloudError(null);
    // 清空个人手机信息，避免退出后以本地模式把上一账号的手机信息写回 localStorage
    updatePhoneInfo({});
    toast.success('已退出登录');
  }, [applyProjects, applyArchived, updatePhoneInfo]);

  /** 启动：检查 token → 拉登录态 → 连服务器初始化 */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const token = loadToken();
      if (!token) {
        // 未登录 → 登录页（finally 不会执行，需在此结束初始化）
        setInitializing(false);
        return;
      }
      // 服务器不可达时用缓存用户兜底（离线模式仍可署名操作）
      const cached = loadCachedUser();
      if (cached) {
        meRef.current = cached;
        setMe(cached);
      }
      try {
        const meResp = await api.fetchMe();
        if (cancelled) return;
        saveCachedUser(meResp.user);
        meRef.current = meResp.user;
        setMe(meResp.user);
        await initServer();
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          // token 失效：request 内已清 token/缓存，回到登录页
          meRef.current = null;
          setMe(null);
        } else {
          enterLocalMode(errMsg(error));
        }
      } finally {
        if (!cancelled) setInitializing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // 初始化仅执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 登录态失效（token 过期，任意请求 401）：回到登录页 */
  useEffect(() => {
    const onUnauthorized = () => {
      if (meRef.current) toast.error('登录已过期，请重新登录');
      meRef.current = null;
      setMe(null);
      setMode('local');
      modeRef.current = 'local';
      setCurrentProjectId(null);
      projectRef.current = null;
      runsProjectRef.current = null;
      applyProjects(() => []);
      applyArchived(() => []);
      runsRef.current = [];
      setRuns([]);
      machinesRef.current = [];
      setMachines([]);
      setUnsyncedActiveRuns([]);
    };
    window.addEventListener(api.UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(api.UNAUTHORIZED_EVENT, onUnauthorized);
  }, [applyProjects, applyArchived]);

  /** 手动重试连接服务器 */
  const retryCloud = useCallback(() => {
    setInitializing(true);
    (async () => {
      try {
        runsRef.current = [];
        machinesRef.current = [];
        setRuns([]);
        setMachines([]);
        setCurrentProjectId(null);
        projectRef.current = null;
        // 重新校验登录态（token 可能已过期）
        const meResp = await api.fetchMe();
        saveCachedUser(meResp.user);
        meRef.current = meResp.user;
        setMe(meResp.user);
        await initServer();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          meRef.current = null;
          setMe(null);
        } else {
          enterLocalMode(errMsg(error));
        }
      } finally {
        setInitializing(false);
      }
    })();
  }, [initServer, enterLocalMode]);

  /* --------------------------- 本地模式持久化 --------------------------- */

  useEffect(() => {
    if (mode === 'cloud') {
      // 云端模式：本机按项目留存「未上云」的记录——进行中但未成功写云端的任务 +
      // 已结束但尚未确认同步到云端的记录；已上云的进行中任务以云端为准，不重复留存
      if (currentProjectId != null && runsProjectRef.current === currentProjectId) {
        saveActiveRuns(
          String(currentProjectId),
          runs.filter((r) =>
            r.status === 'running' || r.status === 'paused'
              ? !cloudActiveIdsRef.current.has(r.id)
              : r.pendingSync === true
          )
        );
      }
      return;
    }
    saveRuns(runs);
  }, [runs, mode, currentProjectId]);
  useEffect(() => {
    if (mode === 'local') saveMachines(machines);
  }, [machines, mode]);
  useEffect(() => {
    if (mode === 'local') saveCleanModes(cleanModes);
  }, [cleanModes, mode]);
  useEffect(() => {
    if (mode === 'local') saveAbortTags(abortTags);
  }, [abortTags, mode]);
  useEffect(() => {
    if (mode === 'local') persistPhoneInfo(phoneInfo);
  }, [phoneInfo, mode]);

  /* ------------------------------ 轮询同步 ------------------------------ */

  useEffect(() => {
    if (mode !== 'cloud' || currentProjectId == null) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (queueBusyRef.current) return;
      refresh().catch(() => {});
    }, 30000);
    return () => clearInterval(timer);
  }, [mode, currentProjectId, refresh]);

  // 轻量轮询：仅拉进行中记录，跨设备任务 10 秒内可见（页面可见时才触发，
  // 写队列执行中跳过，不干扰全量刷新与首屏性能）
  useEffect(() => {
    if (mode !== 'cloud' || currentProjectId == null) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (queueBusyRef.current) return;
      lightRefresh().catch(() => {});
    }, 10000);
    return () => clearInterval(timer);
  }, [mode, currentProjectId, lightRefresh]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && mode === 'cloud' && currentProjectId != null) {
        refresh().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [mode, currentProjectId, refresh]);

  /* ------------------------------ 项目操作 ------------------------------ */

  const selectProject = useCallback(
    (id: number) => {
      const cfg = projectsRef.current.find((p) => p.id === id);
      if (!cfg) return;
      const meNow = meRef.current;
      if (meNow && !cfg.memberIds.includes(meNow.id)) {
        toast.error(`您不在「${cfg.name}」项目的成员名单中，请联系项目管理员将您加入`);
        return;
      }
      // 先用本地缓存秒开（如有），未命中才显示加载态
      if (!applyProjectCache(id)) setDataLoading(true);
      setCurrentProjectId(id);
      projectRef.current = id;
      scopedStorage.setItem(LAST_PROJECT_KEY, String(id));
      updateCleanModes(cfg.cleanModes);
      updateAbortTags(cfg.abortTags);
      setSyncing(true);
      (async () => {
        try {
          await refreshInternal();
        } catch (error) {
          logger.error('项目数据加载失败:', String(error));
          toast.error(`项目数据加载失败：${errMsg(error)}`);
        } finally {
          setSyncing(false);
          setDataLoading(false);
        }
      })();
    },
    [applyProjectCache, refreshInternal, updateCleanModes, updateAbortTags]
  );

  const saveProjectConfig = useCallback(
    (
      rawConfig: IProjectConfig,
      saveOptions?: { silentSuccess?: boolean }
    ) => {
      const meNow = meRef.current;
      const exists = rawConfig.id > 0 && projectsRef.current.some((p) => p.id === rawConfig.id);
      // 三级权限校验：新建项目仅工具管理员可操作，且必须设置项目管理员；
      // 修改项目仅工具管理员/项目管理员可操作，项目管理员不能借保存变更管理员名单
      let config = rawConfig;
      if (!exists) {
        if (!isToolAdmin(meNow)) {
          toast.error('仅工具管理员可以创建新项目');
          return;
        }
        if (config.admins.length === 0) {
          toast.error('创建项目时必须设置一名项目管理员');
          return;
        }
      } else {
        const current = projectsRef.current.find((p) => p.id === rawConfig.id);
        if (!current) return;
        if (!isProjectAdmin(meNow, current)) {
          toast.error('仅项目管理员可以修改项目成员名单或清洁模式');
          return;
        }
        if (!isToolAdmin(meNow)) {
          config = { ...config, admins: current.admins, adminIds: current.adminIds };
        }
      }
      applyProjects((prev) =>
        exists ? prev.map((p) => (p.id === config.id ? config : p)) : [...prev, config]
      );
      if (config.id === projectRef.current) {
        updateCleanModes(config.cleanModes);
        updateAbortTags(config.abortTags);
      }
      if (modeRef.current === 'local') {
        if (!saveOptions?.silentSuccess) {
          toast.success(`项目「${config.name}」配置已保存（离线模式，仅本机可见）`);
        }
        return;
      }
      withCloudWrite(async () => {
        // 名单以用户 id 为准（项目管理对话框多选产生）；
        // id 缺失时退回「姓名 → 用户 id」解析兜底
        const resolveIds = async (names: string[], ids: number[]) => {
          if (ids.length > 0) return ids;
          const users = await api.fetchUsers();
          const byName = new Map(users.map((u) => [u.displayName, u.id]));
          const resolved: number[] = [];
          const missing: string[] = [];
          for (const name of names) {
            const uid = byName.get(name);
            if (uid != null) resolved.push(uid);
            else missing.push(name);
          }
          if (missing.length > 0) {
            throw new Error(`以下成员尚未注册账号，无法加入名单：${missing.join('、')}`);
          }
          return resolved;
        };
        const memberIds = await resolveIds(config.members, config.memberIds);
        const adminIds = await resolveIds(config.admins, config.adminIds);
        // 管理员必须在成员名单内（服务端也会合并，此处保持显式）
        const mergedMemberIds = [...new Set([...memberIds, ...adminIds])];
        if (exists) {
          await api.patchProject(config.id, {
            name: config.name,
            cleanModes: config.cleanModes,
            abortTags: config.abortTags,
            memberIds: mergedMemberIds,
            ...(isToolAdmin(meNow) ? { adminIds } : {}),
          });
        } else {
          const created = await api.createProject({
            name: config.name,
            cleanModes: config.cleanModes,
            abortTags: config.abortTags,
            adminIds,
            memberIds: mergedMemberIds,
          });
          // 用服务端返回的正式配置替换本地临时配置（拿到真实 id）
          applyProjects((prev) =>
            prev.map((p) => (p.id <= 0 && p.name === config.name ? created : p))
          );
        }
      });
      if (!saveOptions?.silentSuccess) {
        toast.success(`项目「${config.name}」配置已保存并同步`);
      }
    },
    [applyProjects, withCloudWrite, updateCleanModes, updateAbortTags]
  );

  /** 当前项目被归档/删除后：切到用户仍在名单的第一个启用项目，否则退出到无项目状态 */
  const switchAfterProjectRemoved = useCallback(
    (removedId: number) => {
      if (projectRef.current !== removedId) return;
      const meNow = meRef.current;
      const next = projectsRef.current.find(
        (p) => p.id !== removedId && (!meNow || p.memberIds.includes(meNow.id))
      );
      if (next) {
        selectProject(next.id);
      } else {
        setCurrentProjectId(null);
        projectRef.current = null;
        runsProjectRef.current = null;
        scopedStorage.removeItem(LAST_PROJECT_KEY);
      }
    },
    [selectProject]
  );

  /** 归档项目（仅工具管理员）：状态改为归档，数据保留可在归档区查看/恢复 */
  const archiveProject = useCallback(
    (id: number) => {
      if (!isToolAdmin(meRef.current)) {
        toast.error('仅工具管理员可以归档项目');
        return;
      }
      const cfg = projectsRef.current.find((p) => p.id === id);
      if (!cfg) return;
      applyProjects((prev) => prev.filter((p) => p.id !== id));
      applyArchived((prev) => [
        ...prev.filter((p) => p.id !== id),
        { ...cfg, status: '归档' as const },
      ]);
      withCloudWrite(async () => {
        await api.archiveProject(id);
      });
      toast.success(`项目「${cfg.name}」已归档，可在归档区查看或恢复`);
      switchAfterProjectRemoved(id);
    },
    [applyProjects, applyArchived, withCloudWrite, switchAfterProjectRemoved]
  );

  /** 删除项目配置（仅工具管理员）：项目下的机器登记与跑机记录服务器保留，成为无法访问的遗留数据 */
  const deleteProject = useCallback(
    (id: number) => {
      if (!isToolAdmin(meRef.current)) {
        toast.error('仅工具管理员可以删除项目');
        return;
      }
      const cfg = projectsRef.current.find((p) => p.id === id);
      if (!cfg) return;
      applyProjects((prev) => prev.filter((p) => p.id !== id));
      withCloudWrite(async () => {
        await api.deleteProject(id);
      });
      toast.success(`项目「${cfg.name}」已删除，其机器登记与跑机记录服务器保留为遗留数据`);
      switchAfterProjectRemoved(id);
    },
    [applyProjects, withCloudWrite, switchAfterProjectRemoved]
  );

  /** 恢复已归档项目（仅工具管理员） */
  const restoreProject = useCallback(
    (id: number) => {
      if (!isToolAdmin(meRef.current)) {
        toast.error('仅工具管理员可以恢复项目');
        return;
      }
      const cfg = archivedProjectsRef.current.find((p) => p.id === id);
      if (!cfg) return;
      applyArchived((prev) => prev.filter((p) => p.id !== id));
      applyProjects((prev) => [
        ...prev.filter((p) => p.id !== id),
        { ...cfg, status: '启用' as const },
      ]);
      withCloudWrite(async () => {
        await api.restoreProject(id);
      });
      toast.success(`项目「${cfg.name}」已恢复启用`);
    },
    [applyProjects, applyArchived, withCloudWrite]
  );

  const saveCleanModes = useCallback(
    (modes: string[]) => {
      if (modeRef.current !== 'cloud') {
        updateCleanModes(modes);
        return;
      }
      const cfg = projectsRef.current.find((p) => p.id === projectRef.current);
      if (!cfg) return;
      // 清洁模式为项目级配置，仅工具管理员/项目管理员可修改
      if (!isProjectAdmin(meRef.current, cfg)) {
        toast.error('仅项目管理员可以修改项目清洁模式');
        return;
      }
      updateCleanModes(modes);
      withCloudWrite(async () => {
        // 部分字段提交：仅更新清洁模式，不会覆盖他端刚写入的其他配置
        await api.patchProject(cfg.id, { cleanModes: modes });
      });
    },
    [withCloudWrite, updateCleanModes]
  );

  /** 保存终止原因快捷标签（项目级共享，项目成员均可维护，不设管理员限制） */
  const saveAbortTags = useCallback(
    (tags: string[]) => {
      if (modeRef.current !== 'cloud') {
        updateAbortTags(tags);
        return;
      }
      const cfg = projectsRef.current.find((p) => p.id === projectRef.current);
      if (!cfg) return;
      updateAbortTags(tags);
      withCloudWrite(async () => {
        // 部分字段提交：仅更新终止标签
        await api.patchProject(cfg.id, { abortTags: tags });
      });
    },
    [updateAbortTags, withCloudWrite]
  );

  /** 保存个人手机信息（仅本人，随登录用户，不设项目权限限制） */
  const savePhoneInfo = useCallback(
    (info: IPhoneInfo) => {
      if (modeRef.current !== 'cloud') {
        updatePhoneInfo(info);
        return;
      }
      updatePhoneInfo(info);
      withCloudWrite(async () => {
        // 更新本人信息：服务器返回最新用户，同步回 me 与缓存
        const updated = await api.updateMyPhoneInfo(info);
        meRef.current = updated;
        setMe(updated);
        saveCachedUser(updated);
      });
    },
    [updatePhoneInfo, withCloudWrite]
  );

  /* ---------------------------- 跑机记录操作 ---------------------------- */

  const addRuns = useCallback(
    (newRuns: IRunRecord[]) => {
      if (newRuns.length === 0) return;
      const cloud = modeRef.current === 'cloud';
      // 云端模式下已结束记录打「待同步」标记：写成功后由云端快照替代（无标记），
      // 写失败时本地保留兑底；同时避免被快照合并误判为「云端已删」
      const marked = newRuns.map((r) =>
        cloud && (r.status === 'completed' || r.status === 'aborted')
          ? { ...r, pendingSync: true }
          : r
      );
      applyRuns((prev) => [...marked, ...prev]);
      if (!cloud || projectRef.current == null) return;
      const project = projectRef.current;
      const me = meRef.current?.displayName ?? '';
      // 进行中任务发起即上云（跨设备可见、可接手）；已结束记录直接写云端
      withCloudWrite(async () => {
        const wire = newRuns.map((r) =>
          (r.status === 'running' || r.status === 'paused') && !r.initiator
            ? { ...r, initiator: me || '未知成员' }
            : r
        );
        await api.upsertRuns(project, wire);
      });
    },
    [applyRuns, withCloudWrite]
  );

  const updateRun = useCallback(
    (id: string, updater: (run: IRunRecord) => IRunRecord) => {
      const target = runsRef.current.find((r) => r.id === id);
      if (!target) return;
      const next = updater(target);
      applyRuns((prev) => prev.map((r) => (r.id === id ? next : r)));
      if (modeRef.current !== 'cloud' || projectRef.current == null) return;
      const wasActive = target.status === 'running' || target.status === 'paused';
      const isActive = next.status === 'running' || next.status === 'paused';
      const project = projectRef.current;
      const me = meRef.current?.displayName ?? '';
      withCloudWrite(async () => {
        if (wasActive && isActive) {
          // 进行中任务的过程更新（暂停/继续/编辑）：已上云才写云端，未上云留待迁移
          if (cloudActiveIdsRef.current.has(id)) {
            await api.updateRun(project, next);
          }
          return;
        }
        if (wasActive && !isActive) {
          // 计时结束：测试人员/操作人按实际完结人记录，发起人保留在元数据。
          // 打「待同步」标记：云端更新失败时本地保留兑底，成功后由云端快照替代
          const finalRun: IRunRecord = {
            ...next,
            tester: me || next.tester,
            pendingSync: true,
          };
          await api.upsertRuns(project, [finalRun]);
          return;
        }
        if (isActive) {
          // 已结束记录被重新置为进行中：删除云端行，仅本机留存
          if (next.pendingSync !== true) {
            await api.deleteRuns([id]);
          }
          return;
        }
        // 已结束记录编辑：无待同步标记 = 来自服务器，直接更新；
        // 待同步标记 = 本地新增尚未确认写入，补写
        await api.upsertRuns(project, [next]);
      });
    },
    [applyRuns, withCloudWrite]
  );

  const removeRuns = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      // 已上云记录（进行中或已结束）同步删除云端行；未上云任务仅删本机
      const known = runsRef.current
        .filter((r) => idSet.has(r.id))
        .filter(
          (r) =>
            (r.status === 'running' || r.status === 'paused'
              ? cloudActiveIdsRef.current.has(r.id)
              : r.pendingSync !== true)
        )
        .map((r) => r.id);
      applyRuns((prev) => prev.filter((r) => !idSet.has(r.id)));
      if (modeRef.current !== 'cloud' || projectRef.current == null) return;
      if (known.length === 0) return;
      const project = projectRef.current;
      withCloudWrite(async () => {
        try {
          await api.deleteRuns(known);
        } catch (error) {
          // 可能已被其他成员删除：重拉云端对账，行已不存在则视为成功（幂等，不报错）
          const fresh = await api.fetchRuns(project);
          const alive = new Set([
            ...fresh.runs.map((r) => r.id),
            ...fresh.activeRuns.map((r) => r.id),
          ]);
          const remaining = known.filter((cid) => alive.has(cid));
          if (remaining.length > 0) throw error;
          logger.info(
            `删除的 ${known.length} 条记录已被其他成员先行删除，按成功处理`
          );
        }
      });
    },
    [applyRuns, withCloudWrite]
  );

  /** 接手云端进行中任务：拉最新云端状态校验后写入持有人，
   * 任务刚被完结则提示「已被 XX 结束」 */
  const takeoverRun = useCallback(
    (id: string) => {
      if (modeRef.current !== 'cloud' || projectRef.current == null) return;
      const project = projectRef.current;
      const me = meRef.current?.displayName ?? '';
      if (!me) {
        toast.error('无法获取当前用户信息，请刷新后重试');
        return;
      }
      withCloudWrite(async () => {
        const fresh = await api.fetchRuns(project);
        const target = fresh.activeRuns.find((r) => r.id === id);
        if (!target) throw new Error('该任务刚被其他成员结束');
        if (target.holder && target.holder !== me) {
          throw new Error(`任务已被 ${target.holder} 接手`);
        }
        await api.updateRun(project, { ...target, holder: me });
        toast.success(`已接手机器 ${target.machineId} 的跑机任务`);
      });
    },
    [withCloudWrite]
  );

  /** 旧版本地未完结任务 → 转为云端进行中记录（跨设备可见、可接手） */
  const migrateActiveRun = useCallback(
    (id: string) => {
      if (modeRef.current !== 'cloud' || projectRef.current == null) return;
      const run = runsRef.current.find((r) => r.id === id);
      if (!run || (run.status !== 'running' && run.status !== 'paused')) return;
      const project = projectRef.current;
      const me = meRef.current?.displayName ?? '';
      withCloudWrite(async () => {
        await api.upsertRuns(project, [
          run.initiator ? run : { ...run, initiator: me || '未知成员' },
        ]);
      });
    },
    [withCloudWrite]
  );

  /** 发起前校验机器是否空闲：本机即时校验 + 云端实时拉取校验（
   * 其他设备刚发起的任务也能拦住），返回冲突操作人，null 表示可发起 */
  const ensureMachineFree = useCallback(async (machineId: string): Promise<string | null> => {
    const norm = machineId.trim();
    const isActiveRun = (r: IRunRecord) => r.status === 'running' || r.status === 'paused';
    if (modeRef.current !== 'cloud' || projectRef.current == null) {
      const local = runsRef.current.find(
        (r) => isActiveRun(r) && r.machineId.trim() === norm
      );
      return local ? local.holder || local.initiator || local.tester || '本人' : null;
    }
    try {
      const fresh = await api.fetchActiveRuns(projectRef.current);
      const conflict = fresh.activeRuns.find((r) => r.machineId.trim() === norm);
      if (!conflict) return null;
      return conflict.holder || conflict.initiator || conflict.tester || '其他成员';
    } catch {
      // 校验失败不阻塞发起（写入后其他设备刷新可见，双开冲突由云端状态兜底）
      return null;
    }
  }, []);

  /* ---------------------------- 机器登记操作 ---------------------------- */

  const addMachines = useCallback(
    (newMachines: IMachineInfo[]) => {
      if (newMachines.length === 0) return;
      applyMachines((prev) => [...newMachines, ...prev]);
      if (modeRef.current !== 'cloud' || projectRef.current == null) return;
      const project = projectRef.current;
      withCloudWrite(async () => {
        await api.upsertMachines(project, newMachines);
      });
    },
    [applyMachines, withCloudWrite]
  );

  const updateMachines = useCallback(
    (patches: { id: string; changes: Partial<IMachineInfo> }[]) => {
      if (patches.length === 0) return;
      applyMachines((prev) =>
        prev.map((m) => {
          const patch = patches.find((x) => x.id === m.id);
          return patch ? { ...m, ...patch.changes } : m;
        })
      );
      if (modeRef.current !== 'cloud' || projectRef.current == null) return;
      const project = projectRef.current;
      withCloudWrite(async () => {
        for (const patch of patches) {
          const machine = machinesRef.current.find((m) => m.id === patch.id);
          if (!machine) continue;
          await api.updateMachine(project, machine);
        }
      });
    },
    [applyMachines, withCloudWrite]
  );

  const updateMachine = useCallback(
    (id: string, changes: Partial<IMachineInfo>) => {
      updateMachines([{ id, changes }]);
    },
    [updateMachines]
  );

  const removeMachines = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      // 已上云（无待同步概念，机器登记实时写）按 id 删除；服务端幂等
      const known = machinesRef.current
        .filter((m) => idSet.has(m.id))
        .map((m) => m.id);
      applyMachines((prev) => prev.filter((m) => !idSet.has(m.id)));
      if (modeRef.current !== 'cloud' || projectRef.current == null) return;
      if (known.length === 0) return;
      const project = projectRef.current;
      withCloudWrite(async () => {
        try {
          await api.deleteMachines(known);
        } catch (error) {
          // 可能已被其他成员删除：重拉云端对账，行已不存在则视为成功（幂等）
          const fresh = await api.fetchMachines(project);
          const alive = new Set(fresh.map((m) => m.id));
          const remaining = known.filter((cid) => alive.has(cid));
          if (remaining.length > 0) throw error;
          logger.info(
            `删除的 ${known.length} 台机器已被其他成员先行删除，按成功处理`
          );
        }
      });
    },
    [applyMachines, withCloudWrite]
  );

  /* ------------------------------ 汇总导出 ------------------------------ */

  const myProjects = useMemo(
    () =>
      me
        ? projects.filter((p) => p.memberIds.includes(me.id))
        : ([] as IProjectConfig[]),
    [projects, me]
  );

  const value = useMemo<AppStoreValue>(
    () => ({
      initializing,
      me,
      mode,
      cloudError,
      userName,
      projects,
      archivedProjects,
      currentProject,
      myProjects,
      runs,
      unsyncedActiveRuns,
      machines,
      cleanModes,
      abortTags,
      phoneInfo,
      dataLoading,
      syncing,
      lastSyncedAt,
      login,
      register,
      logout,
      selectProject,
      refresh,
      retryCloud,
      addRuns,
      updateRun,
      removeRuns,
      takeoverRun,
      migrateActiveRun,
      ensureMachineFree,
      addMachines,
      updateMachines,
      updateMachine,
      removeMachines,
      saveCleanModes,
      saveAbortTags,
      savePhoneInfo,
      saveProjectConfig,
      archiveProject,
      deleteProject,
      restoreProject,
    }),
    [
      initializing,
      me,
      mode,
      cloudError,
      userName,
      projects,
      archivedProjects,
      currentProject,
      myProjects,
      runs,
      unsyncedActiveRuns,
      machines,
      cleanModes,
      abortTags,
      phoneInfo,
      dataLoading,
      syncing,
      lastSyncedAt,
      login,
      register,
      logout,
      selectProject,
      refresh,
      retryCloud,
      addRuns,
      updateRun,
      removeRuns,
      takeoverRun,
      migrateActiveRun,
      ensureMachineFree,
      addMachines,
      updateMachines,
      updateMachine,
      removeMachines,
      saveCleanModes,
      saveAbortTags,
      savePhoneInfo,
      saveProjectConfig,
      archiveProject,
      deleteProject,
      restoreProject,
    ]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

/** 读取全局状态的 hook */
export function useAppStore(): AppStoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useAppStore 必须在 AppStoreProvider 内使用');
  return ctx;
}
