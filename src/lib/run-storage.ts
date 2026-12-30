// EXPORTS: IRunRecord, RunStatus, loadRuns, saveRuns, calcElapsedMs, calcRemainingMs, STATUS_LABELS, playBeep, loadActiveRuns, saveActiveRuns, removeActiveRuns, getAbortReason, splitPackedAbortReason, DEFAULT_ABORT_TAGS, loadAbortTags, saveAbortTags, loadPhoneInfo, savePhoneInfo
import { scopedStorage } from '@/lib/storage';

// 记录类型移至 @shared/api-types（前后端同构）；此处 re-export 保持既有 import 路径不变
import type { IPhoneInfo, IRunRecord, RunStatus } from '@shared/api-types';

export type { IRunRecord, RunStatus };

/** 旧版终止原因打包在备注里的固定前缀（历史格式：`备注；终止原因：xxx`） */
const ABORT_REASON_TAG = '终止原因：';

/**
 * 从旧版备注中拆出终止原因（历史记录兼容：旧版把终止原因拼接在备注尾部）。
 * 拆出后备注仅保留原始内容，终止原因进入独立字段。
 */
export function splitPackedAbortReason(
  remark?: string
): { remark?: string; abortReason?: string } {
  if (!remark) return {};
  const idx = remark.indexOf(ABORT_REASON_TAG);
  if (idx < 0) return { remark: remark || undefined };
  const abortReason = remark.slice(idx + ABORT_REASON_TAG.length).trim();
  const rest = remark
    .slice(0, idx)
    .trim()
    .replace(/[；;，,]\s*$/, '');
  return { remark: rest || undefined, abortReason: abortReason || undefined };
}

/**
 * 读取记录的终止原因：优先独立字段，兼容旧版打包在备注里的记录。
 * 正常完成的记录返回空串（列表/导出中留空展示）。
 */
export function getAbortReason(run: IRunRecord): string {
  if (run.status !== 'aborted') return '';
  if (run.abortReason) return run.abortReason;
  return splitPackedAbortReason(run.remark).abortReason ?? '';
}

/** 加载归一化：旧版终止原因打包在备注里的记录拆到独立字段，只改字段不动计时基准 */
function normalizeRun(r: IRunRecord): IRunRecord {
  if (r.abortReason || r.status !== 'aborted' || !r.remark) return r;
  const { remark, abortReason } = splitPackedAbortReason(r.remark);
  return { ...r, remark, abortReason };
}

const STORAGE_KEY = '__poolbot_runs';

/** 尘盒类型选项 */
export const DUSTBIN_TYPE_OPTIONS = ['标准尘盒', '加密尘盒'] as const;

/** 跑机前尘盒清洗选项 */
export const DUSTBIN_CLEAN_OPTIONS = [
  '已清洗',
  '未清洗',
  '较干净未清洗',
] as const;

export function loadRuns(): IRunRecord[] {
  try {
    const raw = scopedStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // 兼容旧版 boolean 尘盒清洗字段，转换为三态字符串；归一化旧版打包在备注里的终止原因
    return (parsed as IRunRecord[]).map((r) => {
      const legacy = r as IRunRecord & { dustbinCleaned?: unknown };
      const base =
        typeof legacy.dustbinCleaned === 'boolean'
          ? (() => {
              const { dustbinCleaned, ...rest } = legacy;
              return {
                ...rest,
                dustbinClean: dustbinCleaned ? '已清洗' : '未清洗',
              } as IRunRecord;
            })()
          : r;
      return normalizeRun(base);
    });
  } catch {
    return [];
  }
}

export function saveRuns(runs: IRunRecord[]): void {
  try {
    scopedStorage.setItem(STORAGE_KEY, JSON.stringify(runs));
  } catch {
    // 存储异常时静默失败，不影响页面正常使用
  }
}

/* --------------------- 活动跑机库（云端模式专用） --------------------- */

/**
 * 云端同步模式下，进行中/已暂停的跑机记录不写云端，按项目隔离存在本机，刷新不丢失。
 * 也包含“已结束但尚未确认同步到云端”的记录，避免同步窗口期刷新丢失数据。
 */
const activeKey = (project: string) => `__poolbot_active_runs::${project}`;

/** 读取某项目的本机活动跑机记录 */
export function loadActiveRuns(project: string): IRunRecord[] {
  try {
    const raw = scopedStorage.getItem(activeKey(project));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as IRunRecord[]).map(normalizeRun);
  } catch {
    return [];
  }
}

/** 保存某项目的本机活动跑机记录（传空数组即清空） */
export function saveActiveRuns(project: string, runs: IRunRecord[]): void {
  try {
    scopedStorage.setItem(activeKey(project), JSON.stringify(runs));
  } catch {
    // 存储异常时静默失败，不影响页面正常使用
  }
}

/** 单条记录的关键变化指纹：影响展示/交互的字段任一变化则指纹变化 */
function runFingerprint(r: IRunRecord): string {
  return `${r.id}|${r.status}|${r.startedAt}|${r.endedAt ?? ''}|${r.holder ?? ''}|${r.pausedAt ?? ''}|${r.pendingSync ? 1 : 0}`;
}

/** 记录集合指纹（顺序无关）：轮询拉回数据与当前一致时短路，避免 3000+ 条无效全量 re-render */
export function runsFingerprint(runs: IRunRecord[]): string {
  if (runs.length === 0) return '0';
  return `${runs.length}::${runs.map(runFingerprint).sort().join(';')}`;
}

/** 清空某项目的本机活动跑机记录（切换回本地模式等场景） */
export function removeActiveRuns(project: string): void {
  try {
    scopedStorage.removeItem(activeKey(project));
  } catch {
    // 忽略
  }
}

/** 实际已跑时长（暂停期间不累计） */
export function calcElapsedMs(run: IRunRecord, now: number): number {
  const end =
    run.status === 'paused' ? (run.pausedAt ?? now) : (run.endedAt ?? now);
  return Math.max(0, end - run.startedAt - run.pausedDurationMs);
}

/** 剩余时长，≤ 0 表示已超时；MAX 模式不限时长，返回无穷大（永不到点） */
export function calcRemainingMs(run: IRunRecord, now: number): number {
  if (run.unlimited) return Number.POSITIVE_INFINITY;
  return run.plannedMinutes * 60_000 - calcElapsedMs(run, now);
}

export const STATUS_LABELS: Record<RunStatus, string> = {
  running: '进行中',
  paused: '已暂停',
  completed: '已完成',
  // 展示层文案统一为「终止」；云端多维表格单选枚举仍读写「手动中止」（见 cloud-sync.ts 映射）
  aborted: '终止',
};

/** 机器阶段选项 */
export const MACHINE_STAGES = ['T0', 'EVT1', 'EVT2', 'DVT', 'PVT', 'MP'] as const;

/** 默认清洁模式选项 */
export const DEFAULT_CLEAN_MODES: string[] = [
  '标准模式',
  '池底模式',
  'ECO模式',
];

const MODES_KEY = '__poolbot_clean_modes';

/** 读取清洁模式选项（首次返回默认项，支持用户自定义增删） */
export function loadCleanModes(): string[] {
  try {
    const raw = scopedStorage.getItem(MODES_KEY);
    if (!raw) return [...DEFAULT_CLEAN_MODES];
    const parsed: unknown = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.every((x) => typeof x === 'string')
    ) {
      return parsed as string[];
    }
    return [...DEFAULT_CLEAN_MODES];
  } catch {
    return [...DEFAULT_CLEAN_MODES];
  }
}

/** 持久化清洁模式选项 */
export function saveCleanModes(modes: string[]): void {
  try {
    scopedStorage.setItem(MODES_KEY, JSON.stringify(modes));
  } catch {
    // 存储异常时静默失败，不影响页面正常使用
  }
}

/** 默认终止原因快捷标签（首次上线预置，用户可增删） */
export const DEFAULT_ABORT_TAGS = [
  '机器卡死',
  '漏水',
  '程序异常',
  '人为中断',
  '清洁效果不合格',
];

const ABORT_TAGS_KEY = '__poolbot_abort_tags';

/** 读取终止原因快捷标签（本地模式，首次返回预置项） */
export function loadAbortTags(): string[] {
  try {
    const raw = scopedStorage.getItem(ABORT_TAGS_KEY);
    if (!raw) return [...DEFAULT_ABORT_TAGS];
    const parsed: unknown = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.every((x) => typeof x === 'string')
    ) {
      return parsed as string[];
    }
    return [...DEFAULT_ABORT_TAGS];
  } catch {
    return [...DEFAULT_ABORT_TAGS];
  }
}

/** 持久化终止原因快捷标签（本地模式） */
export function saveAbortTags(tags: string[]): void {
  try {
    scopedStorage.setItem(ABORT_TAGS_KEY, JSON.stringify(tags));
  } catch {
    // 存储异常时静默失败，不影响页面正常使用
  }
}

const PHONE_INFO_KEY = '__poolbot_phone_info';

/** 读取个人手机信息（本地模式，无数据返回空对象） */
export function loadPhoneInfo(): IPhoneInfo {
  try {
    const raw = scopedStorage.getItem(PHONE_INFO_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const o = parsed as Record<string, unknown>;
    const pick = (key: string): string | undefined => {
      const val = typeof o[key] === 'string' ? (o[key] as string).trim() : '';
      return val || undefined;
    };
    return {
      iosPhoneModel: pick('iosPhoneModel'),
      iosShellVersion: pick('iosShellVersion'),
      androidPhoneModel: pick('androidPhoneModel'),
      androidShellVersion: pick('androidShellVersion'),
    };
  } catch {
    return {};
  }
}

/** 持久化个人手机信息（本地模式） */
export function savePhoneInfo(info: IPhoneInfo): void {
  try {
    scopedStorage.setItem(PHONE_INFO_KEY, JSON.stringify(info));
  } catch {
    // 存储异常时静默失败，不影响页面正常使用
  }
}

const COLLAPSED_GROUPS_KEY = '__poolbot_collapsed_groups';

/** 读取已登记机器列表中已收起的分组（model::stage） */
export function loadCollapsedGroups(): string[] {
  try {
    const raw = scopedStorage.getItem(COLLAPSED_GROUPS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((x) => typeof x === 'string')) {
      return parsed as string[];
    }
    return [];
  } catch {
    return [];
  }
}

/** 持久化已收起的分组（model::stage） */
export function saveCollapsedGroups(groups: string[]): void {
  try {
    scopedStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify(groups));
  } catch {
    // 存储异常时静默失败，不影响页面正常使用
  }
}

/** 泳池总数 */
export const POOL_COUNT = 14;

/** 到点提示音：三连短蜂鸣，每次播报两遍（Web Audio，无需音频文件）。
 * 复用单例 AudioContext：浏览器对同时存在的 AudioContext 实例数有上限，
 * 每次播放新建会在多次提醒后抛错导致无声 */
let beepCtx: AudioContext | null = null;

export function playBeep(): void {
  try {
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    if (!beepCtx || beepCtx.state === 'closed') beepCtx = new AudioCtx();
    const ctx = beepCtx;
    // 后台标签页可能把上下文置为 suspended，播放前尝试恢复
    if (ctx.state === 'suspended') void ctx.resume();
    // 两轮播报：第一轮蜂鸣在 0~1.0s，间隔后 1.45s 起重复一轮
    const ROUND_GAP = 1.45;
    [0, ROUND_GAP].forEach((roundDelay) => {
      [0, 0.35, 0.7].forEach((delay) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        const t = ctx.currentTime + roundDelay + delay;
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.exponentialRampToValueAtTime(0.4, t + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.32);
      });
    });
  } catch {
    // 音频播放失败不影响主流程
  }
}
