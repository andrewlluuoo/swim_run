// EXPORTS: buildReportData, generateReportPdf
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { format } from 'date-fns';
import { logger } from '@/lib/logger';
import ReportDocument, {
  type IReportAbortedRun,
  type IReportData,
  type IReportKpi,
} from './ReportDocument';
import {
  buildAbortReasonItems,
  buildFirmwareItems,
  buildStageItems,
} from '@/lib/run-stats';
import {
  calcElapsedMs,
  getAbortReason,
  type IRunRecord,
} from '@/lib/run-storage';
import { fmtDateTime, fmtDuration, fmtHuman } from '@/lib/run-format';

/** 终止记录清单上限，超出部分截断并说明 */
const ABORTED_LIMIT = 30;

/** 报告数据构建入参（筛选展示文案由看板侧生成） */
interface BuildReportOptions {
  /** 已按当前筛选（阶段/固件/时间范围）过滤的记录 */
  runs: IRunRecord[];
  now: number;
  projectName: string;
  /** 筛选范围展示行（阶段 / 固件 / 时间范围 / 记录数） */
  filterSummary: string[];
}

/** 基于看板当前筛选范围构建报告数据（KPI 口径与看板一致） */
export function buildReportData({
  runs,
  now,
  projectName,
  filterSummary,
}: BuildReportOptions): IReportData {
  const totalMs = runs.reduce((sum, r) => sum + calcElapsedMs(r, now), 0);
  const completed = runs.filter((r) => r.status === 'completed').length;
  const completionPct =
    runs.length > 0 ? Math.round((completed / runs.length) * 100) : 0;

  const kpis: IReportKpi[] = [
    { label: '累计跑机次数', value: `${runs.length.toLocaleString('zh-CN')} 次` },
    { label: '清洁完成率', value: `${completionPct}%` },
    { label: '累计跑机总时长', value: fmtHuman(totalMs) },
    {
      label: '平均单次时长',
      value: fmtHuman(runs.length > 0 ? totalMs / runs.length : 0),
    },
    {
      label: '终止记录',
      value: `${(runs.length - completed).toLocaleString('zh-CN')} 次`,
    },
  ];

  const abortedAll = runs
    .filter((r) => r.status === 'aborted')
    .sort((a, b) => b.startedAt - a.startedAt);
  const abortedRuns: IReportAbortedRun[] = abortedAll
    .slice(0, ABORTED_LIMIT)
    .map((r) => ({
      id: r.id,
      machineId: r.machineId,
      stage: r.stage || '未填写',
      firmware: r.firmwareVersion || '未填写',
      startedAt: fmtDateTime(r.startedAt),
      duration: fmtDuration(calcElapsedMs(r, r.endedAt ?? now)),
      reason: getAbortReason(r) || '—',
    }));
  const abortedNote =
    abortedAll.length > ABORTED_LIMIT
      ? `终止记录共 ${abortedAll.length} 条，仅列出最近 ${ABORTED_LIMIT} 条`
      : '';

  return {
    projectName,
    generatedAt: format(Date.now(), 'yyyy-MM-dd HH:mm'),
    filterSummary,
    kpis,
    stageItems: buildStageItems(runs),
    firmwareItems: buildFirmwareItems(runs).items,
    abortReasonItems: buildAbortReasonItems(runs).items,
    abortedRuns,
    abortedNote,
  };
}

/**
 * 生成并下载 PDF 报告：
 * 离屏渲染报告文档 → html2canvas 截图 → jsPDF 按 A4 分页输出。
 */
export async function generateReportPdf(data: IReportData): Promise<void> {
  // 离屏容器（不可见、不拦截交互），宽度 = A4 @96dpi
  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  container.style.cssText =
    'position:fixed;top:0;left:-9999px;width:794px;background:#ffffff;z-index:-1;pointer-events:none;';
  document.body.appendChild(container);

  const root: Root = createRoot(container);
  root.render(createElement(ReportDocument, { data }));
  // 等待 React 渲染 + 字体就绪 + 两帧布局
  await new Promise((resolve) => setTimeout(resolve, 150));
  try {
    await document.fonts.ready;
  } catch {
    // 字体 API 不可用时忽略，继续截图
  }
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  );

  try {
    // 截图/PDF 库体积较大（仅导出时需要），动态加载不进首屏
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import('html2canvas-pro'),
      import('jspdf'),
    ]);
    const canvas = await html2canvas(container, {
      scale: 2,
      backgroundColor: '#ffffff',
      logging: false,
    });
    // 调试/QA 辅助：留存最近一次报告 DOM，便于校验报告内容
    (window as unknown as { __lastReportHtml?: string }).__lastReportHtml =
      container.innerHTML;

    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const PAGE_W = 210;
    const PAGE_H = 297;
    const pxPerMm = canvas.width / PAGE_W;
    const pageHpx = Math.floor(PAGE_H * pxPerMm);

    // 按页高切片截图，逐页写入 PDF
    let y = 0;
    let first = true;
    while (y < canvas.height) {
      const sliceH = Math.min(pageHpx, canvas.height - y);
      const page = document.createElement('canvas');
      page.width = canvas.width;
      page.height = pageHpx;
      const ctx = page.getContext('2d');
      if (!ctx) throw new Error('canvas 2d context unavailable');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, page.width, page.height);
      ctx.drawImage(
        canvas,
        0,
        y,
        canvas.width,
        sliceH,
        0,
        0,
        canvas.width,
        sliceH
      );
      if (!first) pdf.addPage();
      pdf.addImage(page.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, PAGE_W, PAGE_H);
      first = false;
      y += pageHpx;
    }

    pdf.save(`泳池机器人跑机报告_${format(Date.now(), 'yyyy-MM-dd')}.pdf`);
  } catch (error) {
    logger.error('生成 PDF 报告失败:', String(error));
    throw error;
  } finally {
    root.unmount();
    container.remove();
  }
}
