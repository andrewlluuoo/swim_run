/**
 * 前后端共享 DTO 类型（纯类型文件，无任何运行时依赖）。
 * 前端经 `@shared/api-types` 引用；后端（server/）以相对路径引用。
 */

/* ------------------------------ 跑机记录 ------------------------------ */

export type RunStatus = 'running' | 'paused' | 'completed' | 'aborted';

/** 跑机测试记录（本地存储 / 服务端存储同构，整条读写） */
export interface IRunRecord {
  /** 唯一标识（客户端生成） */
  id: string;
  /** 机器编号（必填） */
  machineId: string;
  /** 测试人员 */
  tester?: string;
  /** 计划跑机时长（分钟），MAX 模式下为 0 */
  plannedMinutes: number;
  /** MAX 模式：不限时长，运行至没电为止 */
  unlimited?: boolean;
  /** 开始时间戳 (ms) */
  startedAt: number;
  /** 结束时间戳 (ms)，进行中为 null */
  endedAt: number | null;
  /** 累计暂停时长 (ms)，用于计算实际跑机时长 */
  pausedDurationMs: number;
  /** 本轮暂停开始时间戳 (ms)，恢复/结束时结算进 pausedDurationMs */
  pausedAt?: number;
  /** 机器固件版本 */
  firmwareVersion?: string;
  /** App 插件版本 */
  pluginVersion?: string;
  /** 跑机泳池号 (1-14) */
  poolId?: number;
  /** 自定义泳池名称（非预设泳池号时填写） */
  poolName?: string;
  /** 跑机前尘盒清洗情况：已清洗 / 未清洗 / 较干净未清洗 */
  dustbinClean?: string;
  /** 尘盒类型：标准尘盒 / 加密尘盒 */
  dustbinType?: string;
  /** 机器阶段 */
  stage?: string;
  /** 清洁模式 */
  cleanMode?: string;
  /** 状态 */
  status: RunStatus;
  /** 发起人（进行中任务跨设备可见；完结后仍保留） */
  initiator?: string;
  /** 当前持有人（接手后更新；未接手时与发起人一致或为空） */
  holder?: string;
  /** 终止原因（手动中止时必填；正常完成为空） */
  abortReason?: string;
  /** 备注 */
  remark?: string;
  /** 客户端标记（本地新增/完结尚未确认同步），不参与传输，服务端忽略 */
  pendingSync?: boolean;
}

/* ------------------------------ 机器登记 ------------------------------ */

export interface IMachineInfo {
  /** 唯一标识（客户端生成） */
  id: string;
  /** 机器编号（必填，同一项目内不允许重复登记） */
  machineId: string;
  /** 机器 SN 序列号（必填） */
  sn: string;
  /** 设备 DeviceID（可选，由「更新」按键从外部平台按 SN 查询回填） */
  deviceId?: string;
  /** 机器阶段 */
  stage: string;
  /** 机器所属测试人员 */
  tester: string;
  /** 固件版本（可选，发起跑机时自动预填） */
  firmwareVersion?: string;
  /** 插件版本（可选，登记机器时填写） */
  pluginVersion?: string;
  /** 尘盒类型：标准尘盒 / 加密尘盒（可选，发起跑机时自动预填） */
  dustbinType?: string;
  /** 机器二维码图片（base64 data URL，可选，由本地上传） */
  qrCode?: string;
  /** 已归档（按阶段归档后置灰，不参与 DeviceID 批量操作与发起跑机） */
  archived?: boolean;
  /** 登记时间戳 (ms) */
  createdAt: number;
}

/* ------------------------------ 用户与认证 ------------------------------ */

export type UserRole = 'admin' | 'user';

/**
 * 个人手机信息（每账号一份，随登录用户，不随项目变化）：
 * 记录该测试人员当前使用的手机型号与外壳版本。
 */
export interface IPhoneInfo {
  /** iOS 手机型号 */
  iosPhoneModel?: string;
  /** iOS 外壳版本 */
  iosShellVersion?: string;
  /** Android 手机型号 */
  androidPhoneModel?: string;
  /** Android 外壳版本 */
  androidShellVersion?: string;
}

export interface IUserDTO {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
  /** 个人手机信息（仅 /me、登录、注册响应携带，列表接口不返回） */
  phoneInfo?: IPhoneInfo;
}

export interface IAuthResponse {
  token: string;
  user: IUserDTO;
}

export interface IMembershipDTO {
  projectId: number;
  isAdmin: boolean;
}

export interface IMeResponse {
  user: IUserDTO;
  memberships: IMembershipDTO[];
}

/* ------------------------------ 项目配置 ------------------------------ */

export type ProjectStatus = '启用' | '归档';

/**
 * 项目配置（服务端权威形态）：成员/管理员以用户 id 为准，names 仅供展示，
 * 避免重名问题；前端展示与选择用 names，权限判断用 ids。
 */
export interface IProjectDTO {
  id: number;
  name: string;
  status: ProjectStatus;
  cleanModes: string[];
  abortTags: string[];
  memberIds: number[];
  adminIds: number[];
  memberNames: string[];
  adminNames: string[];
  createdAt: number;
}

export interface IProjectsResponse {
  projects: IProjectDTO[];
  archived: IProjectDTO[];
}

/* ------------------------------ 数据快照 ------------------------------ */

export interface IRunsSnapshot {
  /** 已结束记录（已完成 / 手动中止） */
  runs: IRunRecord[];
  /** 进行中记录（running / paused），10s 轻量轮询单独返回 */
  activeRuns: IRunRecord[];
}

export interface IMachinesResponse {
  machines: IMachineInfo[];
}

export interface IActiveRunsResponse {
  activeRuns: IRunRecord[];
}

/* ------------------------------ 管理员备份 ------------------------------ */

/** 全库 JSON 备份（原始行结构，含密码哈希，仅管理员可读写） */
export interface IAdminExport {
  exportedAt: number;
  users: Record<string, unknown>[];
  projects: Record<string, unknown>[];
  project_members: Record<string, unknown>[];
  machines: Record<string, unknown>[];
  runs: Record<string, unknown>[];
}
