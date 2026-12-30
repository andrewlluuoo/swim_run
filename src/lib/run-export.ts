// EXPORTS: exportRunsToXlsx
import { format } from 'date-fns';
import * as XLSX from 'xlsx';
import { calcElapsedMs, getAbortReason, STATUS_LABELS, type IRunRecord } from './run-storage';
import { fmtDuration } from './run-format';

/**
 * 将跑机记录导出为真正的 .xlsx 文件（SheetJS 生成）：
 * - 开始时间/结束时间为日期类型单元格（cellDates），Excel/WPS 打开即为
 *   可识别的时间类型，可直接排序/筛选，显示格式 yyyy-mm-dd hh:mm:ss
 * - 末尾附统计汇总行，文件名含导出日期
 */
export function exportRunsToXlsx(runs: IRunRecord[], now: number): void {
  // 列顺序与跑机记录表格保持一致（勾选框/操作列除外）
  const header = [
    '机器阶段',
    '机器编号',
    '固件版本',
    '备注',
    '状态',
    '终止原因',
    '清洁模式',
    '泳池',
    '尘盒类型',
    '清洗',
    '开始时间',
    '结束时间',
    '计划时长(分)',
    '实际时长',
    '测试人员',
  ];
  const rows: (string | number | Date)[][] = runs.map((r) => {
    const elapsed = calcElapsedMs(r, now);
    return [
      r.stage ?? '',
      r.machineId,
      r.firmwareVersion ?? '',
      r.remark ?? '',
      STATUS_LABELS[r.status],
      getAbortReason(r),
      r.cleanMode ?? '',
      r.poolName || (r.poolId != null ? `${r.poolId} 号泳池` : ''),
      r.dustbinType ?? '',
      r.dustbinClean ?? '',
      new Date(r.startedAt),
      r.endedAt != null ? new Date(r.endedAt) : '',
      r.unlimited ? 'MAX' : r.plannedMinutes,
      fmtDuration(elapsed),
      r.tester ?? '',
    ];
  });

  const totalMs = runs.reduce((sum, r) => sum + calcElapsedMs(r, now), 0);
  const completed = runs.filter((r) => r.status === 'completed').length;
  const avgMin = runs.length > 0 ? totalMs / runs.length / 60000 : 0;
  const completionPct =
    runs.length > 0 ? Math.round((completed / runs.length) * 100) : 0;
  const summary: (string | number | Date)[][] = [
    [],
    [
      `统计汇总: 共 ${runs.length} 次 | 累计时长 ${fmtDuration(totalMs)} | 平均单次 ${avgMin.toFixed(1)} 分钟 | 完成率 ${completionPct}%`,
    ],
  ];

  const aoa: (string | number | Date)[][] = [header, ...rows, ...summary];
  const sheet = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });

  // 时间两列（第 11/12 列，索引 K/L）设为日期类型 + 标准格式，
  // Excel/WPS 打开即识别为时间，可参与排序筛选
  const TIME_COLS = ['K', 'L'];
  const DATE_FMT = 'yyyy-mm-dd hh:mm:ss';
  for (let i = 1; i <= rows.length; i++) {
    for (const col of TIME_COLS) {
      const addr = `${col}${i + 1}`;
      const cell = sheet[addr];
      if (cell && cell.t === 'd') {
        cell.z = DATE_FMT;
      }
    }
  }
  // 列宽自适应（时间列固定 20，其余按表头/内容估算）
  sheet['!cols'] = header.map((h, idx) =>
    TIME_COLS.includes(String.fromCharCode(65 + idx))
      ? { wch: 20 }
      : { wch: Math.max(10, h.length * 2 + 4) }
  );

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, '跑机记录');
  XLSX.writeFile(book, `泳池机器人跑机记录_${format(now, 'yyyy-MM-dd')}.xlsx`);
}
