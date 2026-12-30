// EXPORTS: IImportSummary, parseRunRows, readImportFile, IMPORT_COLUMNS
import type { IRunRecord, RunStatus } from './run-storage';
import { parseRunMeta } from './run-meta';
import { splitPackedAbortReason } from './run-storage';

/**
 * 飞书多维表格历史数据 Excel 导入：
 * 解析多维表格导出的 xlsx/csv（列名 = 原云端表 RUNS_FIELDS 中文列名），
 * 把每行还原为 IRunRecord（含「测试结果」列打包的元数据拆解，见 run-meta.ts）。
 * 纯解析层不落库：落库由调用方按「项目」列路由后走 upsertRuns（服务端幂等，可重复导入去重）。
 */

/** 多维表格导出列名（列头空白字符已归一剔除） */
export const IMPORT_COLUMNS = {
  project: '项目',
  machineId: '机器编号',
  model: '机器型号',
  stage: '机器阶段',
  firmware: '固件版本',
  startedAt: '开始时间',
  endedAt: '结束时间',
  elapsedSec: '计时秒数',
  status: '状态',
  meta: '测试结果',
  operator: '操作人',
  remark: '备注',
} as const;

/** 多维表格「状态」列 → 记录状态（与原 cloud-sync 单选枚举一致） */
const STATUS_MAP: Record<string, RunStatus> = {
  已完成: 'completed',
  手动中止: 'aborted',
  终止: 'aborted',
  进行中: 'running',
  已暂停: 'paused',
};

/** 解析结果汇总（预览确认用） */
export interface IImportSummary {
  /** 按项目名分组的待导入记录 */
  byProject: { project: string; runs: IRunRecord[] }[];
  /** 未完结行数（进行中/已暂停，且用户选择跳过） */
  skippedUnfinished: number;
  /** 无法解析的行（含原因） */
  invalidRows: { index: number; reason: string }[];
  /** 总数据行数 */
  totalRows: number;
}

/** FNV-1a 32 位哈希 → base36（原表无 RID 的行生成确定性 id，重复导入幂等） */
function hashId(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** 读单元格：按候选列名取第一个非空值 */
function col(row: Record<string, unknown>, ...names: string[]): unknown {
  for (const name of names) {
    const v = row[name];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

/** 解析时间单元格：Date 对象（cellDates）/ 字符串（YYYY-MM-DD[ ]HH:mm[:ss]）/
 * 数字（>1e12 视为毫秒时间戳，否则按 Excel 序列值换算）。
 * 多维表格时间为秒级精度，统一四舍五入到整秒（去除 xlsx 序列换算的毫秒噪声） */
function parseTime(value: unknown): number | null {
  const roundToSec = (t: number) => Math.round(t / 1000) * 1000;
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) ? roundToSec(t) : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value > 1e12) return roundToSec(value);
    // Excel 序列值（1899-12-30 起的天数）
    return roundToSec((value - 25569) * 86_400_000);
  }
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s) return null;
    const m = s.match(
      /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/
    );
    if (m) {
      const sec = m[6] ? Number(m[6]) : 0;
      // 按本地时区解析（多维表格导出无时区标记，数据即测试现场时间）
      const t = new Date(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4] ?? 0),
        Number(m[5] ?? 0),
        sec
      ).getTime();
      return Number.isFinite(t) ? roundToSec(t) : null;
    }
    const n = Number(s);
    if (Number.isFinite(n) && n > 1e12) return roundToSec(n);
  }
  return null;
}

/** 读数值列（秒数等） */
function parseNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value.trim());
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** 读文本列 */
function parseText(value: unknown): string {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

/**
 * 把多维表格导出行批量还原为跑机记录。
 * @param rows sheet_to_json 产出的对象数组（键为中文列名，已剔除空白）
 * @param opts.importUnfinished true 时把「进行中/已暂停」行按「终止」入库
 *   （endedAt 取结束时间列或 开始时间+计时秒数，终止原因注明原状态）；
 *   false 时跳过并计入 skippedUnfinished
 */
export function parseRunRows(
  rows: Record<string, unknown>[],
  opts: { importUnfinished: boolean }
): IImportSummary {
  const byProject = new Map<string, IRunRecord[]>();
  const invalidRows: { index: number; reason: string }[] = [];
  let skippedUnfinished = 0;

  rows.forEach((row, i) => {
    const machineId = parseText(col(row, IMPORT_COLUMNS.machineId));
    if (!machineId) {
      invalidRows.push({ index: i + 2, reason: '缺少机器编号' });
      return;
    }
    const startedAt = parseTime(col(row, IMPORT_COLUMNS.startedAt));
    if (startedAt == null) {
      invalidRows.push({ index: i + 2, reason: '开始时间无法解析' });
      return;
    }
    const project = parseText(col(row, IMPORT_COLUMNS.project)) || '未分组';
    const stage = parseText(col(row, IMPORT_COLUMNS.stage));
    const firmwareVersion = parseText(col(row, IMPORT_COLUMNS.firmware));
    const operator = parseText(col(row, IMPORT_COLUMNS.operator));
    const remarkRaw = parseText(col(row, IMPORT_COLUMNS.remark));
    const elapsedSec = parseNumber(col(row, IMPORT_COLUMNS.elapsedSec));
    const statusText = parseText(col(row, IMPORT_COLUMNS.status));
    const status = STATUS_MAP[statusText] ?? null;
    const meta = parseRunMeta(parseText(col(row, IMPORT_COLUMNS.meta)));
    // 旧版终止原因可能打包在备注尾部（「备注；终止原因：xxx」），优先用元数据里的
    const packedRemark = splitPackedAbortReason(remarkRaw || undefined);

    const unfinished = status === 'running' || status === 'paused' || (status == null && !meta.rid && parseTime(col(row, IMPORT_COLUMNS.endedAt)) == null);
    if (unfinished && !opts.importUnfinished) {
      skippedUnfinished += 1;
      return;
    }

    let endedAt = parseTime(col(row, IMPORT_COLUMNS.endedAt));
    let finalStatus: RunStatus = status ?? 'completed';
    let abortReason = meta.abortReason ?? packedRemark.abortReason;
    if (unfinished && opts.importUnfinished) {
      // 未完结记录按「终止」入库：结束时间取 结束时间列，否则 开始时间 + 计时秒数
      endedAt ??= elapsedSec != null && elapsedSec > 0
        ? startedAt + elapsedSec * 1000
        : startedAt + (meta.plannedMinutes ?? 0) * 60_000;
      if (endedAt == null || endedAt <= startedAt) endedAt = startedAt;
      finalStatus = 'aborted';
      abortReason = abortReason || `历史数据导入：原状态「${statusText || '进行中'}」，未完结`;
    }
    if (finalStatus === 'completed' || finalStatus === 'aborted') {
      if (endedAt == null) {
        endedAt =
          elapsedSec != null && elapsedSec > 0
            ? startedAt + elapsedSec * 1000
            : startedAt + (meta.plannedMinutes ?? 0) * 60_000;
      }
      if (endedAt == null || endedAt <= startedAt) endedAt = startedAt + 1000;
    } else {
      endedAt = null;
    }

    const totalMs = endedAt != null ? endedAt - startedAt : 0;
    // 累计暂停：优先元数据「暂停:xx秒」，否则由 结束-开始 与 计时秒数 差值推算（对齐整秒）
    let pausedDurationMs = meta.pausedMs ?? 0;
    if (pausedDurationMs <= 0 && elapsedSec != null && totalMs > 0) {
      const derived = totalMs - elapsedSec * 1000;
      pausedDurationMs =
        derived > 0
          ? Math.min(totalMs, Math.round(derived / 1000) * 1000)
          : 0;
    }
    const tester = meta.tester || operator;
    // 计划时长：优先元数据「计划:xx分钟」；否则按实际时长整分钟推算（≥1）
    const unlimited = meta.unlimited === true;
    const actualMs = endedAt != null ? Math.max(0, totalMs - pausedDurationMs) : 0;
    const plannedMinutes = meta.plannedMinutes ??
      Math.max(1, Math.round(actualMs / 60_000));

    const id = meta.rid && meta.rid.length >= 4
      ? meta.rid
      : `imp-${hashId(`${machineId}|${startedAt}`)}`;

    const record: IRunRecord = {
      id,
      machineId,
      tester: tester || undefined,
      plannedMinutes,
      unlimited: unlimited || undefined,
      startedAt,
      endedAt,
      pausedDurationMs,
      firmwareVersion: firmwareVersion || undefined,
      pluginVersion: meta.pluginVersion,
      poolId: meta.poolId,
      poolName: meta.poolId != null ? undefined : meta.poolName,
      dustbinClean: meta.dustbinClean,
      dustbinType: meta.dustbinType,
      stage: stage || undefined,
      cleanMode: meta.cleanMode,
      status: finalStatus,
      initiator: meta.initiator || tester || undefined,
      holder: meta.holder,
      abortReason:
        finalStatus === 'aborted' ? abortReason || undefined : undefined,
      remark: packedRemark.remark,
    };

    const list = byProject.get(project);
    if (list) list.push(record);
    else byProject.set(project, [record]);
  });

  return {
    byProject: [...byProject.entries()].map(([project, runs]) => ({
      project,
      runs,
    })),
    skippedUnfinished,
    invalidRows,
    totalRows: rows.length,
  };
}

/**
 * 浏览器端读取 xlsx/csv 文件首表为对象数组（xlsx 体积大，动态加载）。
 * 列键归一：剔除列名中的空白字符，兼容「机 器 编 号」等导出格式。
 */
export async function readImportFile(
  file: File
): Promise<Record<string, unknown>[]> {
  const XLSX = await import('xlsx');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { cellDates: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return [];
  const ws = wb.Sheets[sheetName];
  if (!ws) return [];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: '',
  });
  return raw.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      const normalized = key.replace(/\s+/g, '');
      if (normalized) out[normalized] = value;
    }
    return out;
  });
}
