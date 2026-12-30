// EXPORTS: fmtDuration, fmtDateTime, fmtHuman
import { format } from 'date-fns';

/** 毫秒 → HH:MM:SS */
export function fmtDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

/** 时间戳 → YYYY-MM-DD HH:mm，null 显示占位符 */
export function fmtDateTime(ts: number | null): string {
  if (!ts) return '—';
  return format(ts, 'yyyy-MM-dd HH:mm');
}

/** 毫秒 → 人类可读时长（X.X 小时 / X 分钟） */
export function fmtHuman(ms: number): string {
  const minutes = ms / 60000;
  if (minutes >= 60) return `${(minutes / 60).toFixed(1)} 小时`;
  return `${minutes.toFixed(0)} 分钟`;
}
