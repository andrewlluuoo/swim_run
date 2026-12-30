// EXPORTS: buildStageItems, buildFirmwareItems, buildAbortReasonItems, TOP_N, MAX_VERSIONS
import type { IAbortReasonItem } from '@/components/AbortReasonBarList';
import type { IMetricBarItem } from '@/components/MetricBarList';
import { getStageColor, CHART_COLORS, STAGE_FALLBACK_COLOR } from '@/lib/chart-colors';
import {
  MACHINE_STAGES,
  getAbortReason,
  type IRunRecord,
} from '@/lib/run-storage';

/** 固件版本数超过该值时取 Top N + 「其他」聚合 */
export const TOP_N = 13;
export const MAX_VERSIONS = 14;

/**
 * 各机器阶段统计（跑机次数 + 清洁完成率）：
 * 按 T0 → MP 成熟度排序，「未填写」垫底；阶段配色全局统一。
 */
export function buildStageItems(runs: IRunRecord[]): IMetricBarItem[] {
  const stageMap = new Map<string, { count: number; completed: number }>();
  for (const r of runs) {
    const stage = r.stage || '未填写';
    const entry = stageMap.get(stage) ?? { count: 0, completed: 0 };
    entry.count += 1;
    if (r.status === 'completed') entry.completed += 1;
    stageMap.set(stage, entry);
  }
  return [...MACHINE_STAGES, '未填写']
    .filter((s) => stageMap.has(s))
    .map((s) => ({
      key: s,
      label: s,
      count: stageMap.get(s)!.count,
      completed: stageMap.get(s)!.completed,
      color: getStageColor(s),
    }));
}

/**
 * 各固件版本统计（跑机次数 + 清洁完成率）：
 * 按次数降序；版本数超过上限时取 Top N + 「其他」聚合（muted 弱化展示，不可下钻）。
 */
export function buildFirmwareItems(runs: IRunRecord[]): {
  items: IMetricBarItem[];
  versionCount: number;
} {
  const fwMap = new Map<string, { count: number; completed: number }>();
  for (const r of runs) {
    const fw = r.firmwareVersion || '未填写';
    const entry = fwMap.get(fw) ?? { count: 0, completed: 0 };
    entry.count += 1;
    if (r.status === 'completed') entry.completed += 1;
    fwMap.set(fw, entry);
  }
  // 按跑机次数降序（并列时按版本名稳定排序）
  const sorted = [...fwMap.keys()].sort(
    (a, b) => fwMap.get(b)!.count - fwMap.get(a)!.count || a.localeCompare(b)
  );

  let items: IMetricBarItem[];
  if (sorted.length > MAX_VERSIONS) {
    // 版本过多：Top N + 「其他」聚合，保证几十个版本仍清晰可读
    const top = sorted.slice(0, TOP_N);
    const rest = sorted.slice(TOP_N);
    const restCount = rest.reduce((sum, fw) => sum + fwMap.get(fw)!.count, 0);
    const restCompleted = rest.reduce(
      (sum, fw) => sum + fwMap.get(fw)!.completed,
      0
    );
    items = [
      ...top.map((fw) => ({
        key: fw,
        label: fw,
        count: fwMap.get(fw)!.count,
        completed: fwMap.get(fw)!.completed,
        color: CHART_COLORS[0],
      })),
      {
        key: '__others__',
        label: `其他（${rest.length} 个版本）`,
        count: restCount,
        completed: restCompleted,
        color: STAGE_FALLBACK_COLOR,
        muted: true,
      },
    ];
  } else {
    items = sorted.map((fw) => ({
      key: fw,
      label: fw,
      count: fwMap.get(fw)!.count,
      completed: fwMap.get(fw)!.completed,
      color: CHART_COLORS[0],
    }));
  }
  return { items, versionCount: sorted.length };
}

/**
 * 终止原因分布：
 * 取「终止」状态记录的终止原因（自由文本 / 多标签组合），
 * 按顿号/逗号/分号/空白拆分成单个原因词，去首尾空格合并同形词后统计出现次数；
 * 无法归一的长文本原样作为一个词参与统计，不强行归类。
 * 原因词超过上限时取 Top N + 「其他」聚合（与固件视图同范式）。
 */
export function buildAbortReasonItems(runs: IRunRecord[]): {
  items: IAbortReasonItem[];
  reasonCount: number;
  abortedTotal: number;
} {
  const aborted = runs.filter((r) => r.status === 'aborted');
  const counter = new Map<string, number>();
  for (const r of aborted) {
    const raw = getAbortReason(r).trim();
    if (!raw) {
      // 终止原因为必填，仅为兼容历史/异常数据：空原因归入「未填写」
      counter.set('未填写', (counter.get('未填写') ?? 0) + 1);
      continue;
    }
    for (const token of raw.split(/[\s,，、;；]+/)) {
      const t = token.trim();
      if (!t) continue;
      counter.set(t, (counter.get(t) ?? 0) + 1);
    }
  }
  const abortedTotal = aborted.length;
  const pct = (count: number) =>
    abortedTotal > 0 ? Math.round((count / abortedTotal) * 1000) / 10 : 0;
  // 按出现次数降序（并列时按原因词稳定排序）
  const sorted = [...counter.keys()].sort(
    (a, b) => counter.get(b)! - counter.get(a)! || a.localeCompare(b, 'zh-CN')
  );

  let items: IAbortReasonItem[];
  if (sorted.length > MAX_VERSIONS) {
    // 原因词过多：Top N + 「其他」聚合，保证长尾仍清晰可读
    const top = sorted.slice(0, TOP_N);
    const rest = sorted.slice(TOP_N);
    const restCount = rest.reduce((sum, k) => sum + counter.get(k)!, 0);
    items = [
      ...top.map((k) => ({
        key: k,
        label: k,
        count: counter.get(k)!,
        pct: pct(counter.get(k)!),
      })),
      {
        key: '__others__',
        label: `其他（${rest.length} 个原因）`,
        count: restCount,
        pct: pct(restCount),
        muted: true,
      },
    ];
  } else {
    items = sorted.map((k) => ({
      key: k,
      label: k,
      count: counter.get(k)!,
      pct: pct(counter.get(k)!),
    }));
  }
  return { items, reasonCount: sorted.length, abortedTotal };
}
