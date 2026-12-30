// EXPORTS: IRunMeta, buildRunMeta, parseRunMeta
import type { IRunRecord } from '@/lib/run-storage';

/**
 * 跑机记录元数据打包/解析（原飞书多维表格「测试结果」列格式）：
 * 「RID:xxx | 测试:xx | 泳池:x号 | 计划:30分钟 | ...」
 * 多维表格历史数据 Excel 导入（bitable-import）依赖此解析。
 */

/** 元数据解析结果 */
export interface IRunMeta {
  rid?: string;
  tester?: string;
  poolName?: string;
  poolId?: number;
  dustbinType?: string;
  dustbinClean?: string;
  cleanMode?: string;
  plannedMinutes?: number;
  unlimited?: boolean;
  pausedMs?: number;
  pausedFlag?: boolean;
  pausedAt?: number;
  pluginVersion?: string;
  abortReason?: string;
  initiator?: string;
  holder?: string;
}

/** 把补充字段打包为可读元数据：RID:xxx | 测试:xx | 泳池:x号 | ... */
export function buildRunMeta(run: IRunRecord): string {
  const parts: string[] = [`RID:${run.id}`];
  if (run.tester) parts.push(`测试:${run.tester}`);
  const pool = run.poolName ?? (run.poolId != null ? `${run.poolId}号` : '');
  if (pool) parts.push(`泳池:${pool}`);
  if (run.dustbinType) parts.push(`尘盒:${run.dustbinType}`);
  if (run.dustbinClean) parts.push(`清洗:${run.dustbinClean}`);
  if (run.cleanMode) parts.push(`模式:${run.cleanMode}`);
  parts.push(run.unlimited ? '计划:MAX' : `计划:${run.plannedMinutes}分钟`);
  const pausedSec = Math.round((run.pausedDurationMs ?? 0) / 1000);
  if (pausedSec > 0) parts.push(`暂停:${pausedSec}秒`);
  if (run.pluginVersion) parts.push(`插件:${run.pluginVersion}`);
  // 进行中任务的跨设备信息：发起人/当前持有人/暂停状态（发起人完结后仍保留在元数据）
  if (run.initiator) parts.push(`发起人:${run.initiator}`);
  if (run.holder && run.holder !== run.initiator) parts.push(`接手:${run.holder}`);
  if (run.status === 'paused') {
    parts.push('暂停中:是');
    if (run.pausedAt) parts.push(`暂停于:${Math.round(run.pausedAt)}`);
  }
  // 终止原因作为独立段落打包（仅手动中止时有值）
  if (run.status === 'aborted' && run.abortReason) {
    parts.push(`终止原因:${run.abortReason}`);
  }
  return parts.join(' | ');
}

/** 解析元数据文本 */
export function parseRunMeta(raw: string): IRunMeta {
  const meta: IRunMeta = {};
  for (const part of raw.split('|')) {
    const seg = part.trim();
    const idx = seg.indexOf(':');
    if (idx <= 0) continue;
    const key = seg.slice(0, idx);
    const val = seg.slice(idx + 1).trim();
    if (!val) continue;
    if (key === 'RID') meta.rid = val;
    else if (key === '测试') meta.tester = val;
    else if (key === '泳池') {
      const m = val.match(/^(\d+)号$/);
      if (m) meta.poolId = Number(m[1]);
      else meta.poolName = val;
    } else if (key === '尘盒') meta.dustbinType = val;
    else if (key === '清洗') meta.dustbinClean = val;
    else if (key === '模式') meta.cleanMode = val;
    else if (key === '计划') {
      if (val === 'MAX') meta.unlimited = true;
      else {
        const m = val.match(/^(\d+)分钟$/);
        if (m) meta.plannedMinutes = Number(m[1]);
      }
    } else if (key === '暂停') {
      const m = val.match(/^(\d+)秒$/);
      if (m) meta.pausedMs = Number(m[1]) * 1000;
    } else if (key === '插件') meta.pluginVersion = val;
    else if (key === '终止原因') meta.abortReason = val;
    else if (key === '发起人') meta.initiator = val;
    else if (key === '接手') meta.holder = val;
    else if (key === '暂停中') meta.pausedFlag = val === '是';
    else if (key === '暂停于') {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) meta.pausedAt = n;
    }
  }
  return meta;
}
