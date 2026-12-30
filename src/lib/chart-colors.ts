// EXPORTS: CHART_COLORS, getStageColor, STAGE_FALLBACK_COLOR, getRateColor
// 图表库不解析 CSS 变量，颜色必须用 hex 字面量（与主题 --chart-1..5 对应）
export const CHART_COLORS = [
  '#109CC6', // 泳池青蓝（primary）
  '#3D7EB5', // 沉稳蓝
  '#36A8A0', // 青 绿
  '#CF8517', // 琥珀（与主题 warning 饱和度对齐）
  '#CA2B45', // 绯红（与主题 destructive 对齐）
];

/**
 * 机器阶段配色：按阶段成熟度使用青蓝渐进色阶（T0 最浅 → MP 最深），
 * 「未填写」与未收录阶段用中性灰。同一阶段在所有视图中颜色全局一致。
 */
const STAGE_COLOR_MAP: Record<string, string> = {
  T0: '#A5DCEA',
  EVT1: '#7CC8DE',
  EVT2: '#4FB3CE',
  DVT: '#109CC6',
  PVT: '#0C7A96',
  MP: '#08566A',
  未填写: '#94A3B8',
};

/** 未收录阶段（自定义阶段等）的兜底色 */
export const STAGE_FALLBACK_COLOR = '#94A3B8';

/** 按阶段名取全局统一的图表配色 */
export function getStageColor(stage: string): string {
  return STAGE_COLOR_MAP[stage] ?? STAGE_FALLBACK_COLOR;
}

/**
 * 清洁完成率档位色（两视图统一语义）：
 * ≥90% 成功青绿 / 60%~90% 泳池青蓝 / <60% 警告琥珀，与主题语义色饱和度对齐。
 */
export function getRateColor(rate: number): string {
  if (rate >= 90) return '#31A592';
  if (rate >= 60) return '#109CC6';
  return '#CF8517';
}
