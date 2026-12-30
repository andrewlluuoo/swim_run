import { memo } from 'react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { getRateColor } from '@/lib/chart-colors';

/** 复合条形行数据项：一个分组（阶段/固件版本）的跑机次数与完成情况 */
export interface IMetricBarItem {
  /** 行唯一 key */
  key: string;
  /** 行标签（阶段名 / 固件版本号） */
  label: string;
  /** 跑机次数（已完成 + 终止） */
  count: number;
  /** 已完成记录数 */
  completed: number;
  /** 条形主色 */
  color: string;
  /** 弱化展示（「其他」聚合行） */
  muted?: boolean;
}

interface MetricBarListProps {
  items: IMetricBarItem[];
  /** 标签列宽度 class（默认 w-20） */
  labelClassName?: string;
  /** 列表区最大高度，超出滚动（表头吸附） */
  maxHeight?: number;
  /** 表头「标签」列名（机器阶段 / 固件版本） */
  headerLabel: string;
  /** 点击行下钻（如跳转记录页带筛选）；聚合行（muted）不触发 */
  onItemClick?: (item: IMetricBarItem) => void;
}

/** 次数千分位 */
const fmtCount = (n: number) => n.toLocaleString('zh-CN');

/** 完成率：保留 1 位小数（count 为 0 时记 0） */
function calcRate(completed: number, count: number): number {
  if (count <= 0) return 0;
  return Math.round((completed / count) * 1000) / 10;
}

/**
 * 复合条形列表：每行 = 标签 + 跑机次数条（宽度对齐组内最大值）+ 清洁完成率迷你条。
 * 悬停行显示 tooltip 明细（次数 / 完成率 / 已完成 · 终止）。
 * 阶段视图与固件版本视图共用，保证两图视觉语言统一。
 */
function MetricBarList({
  items,
  labelClassName = 'w-20',
  maxHeight,
  headerLabel,
  onItemClick,
}: MetricBarListProps) {
  const maxCount = Math.max(1, ...items.map((i) => i.count));

  const header = (
    <div className="flex items-center gap-3 px-2 pb-1.5 text-[11px] text-muted-foreground">
      <div className={cn('shrink-0 text-right', labelClassName)}>{headerLabel}</div>
      <div className="min-w-0 flex-1">跑机次数</div>
      <div className="w-[104px] shrink-0">清洁完成率</div>
    </div>
  );

  const rows = items.map((item) => {
    const aborted = item.count - item.completed;
    const rate = calcRate(item.completed, item.count);
    const rateColor = getRateColor(rate);
    const barPct = Math.max(2, (item.count / maxCount) * 100);
    const clickable = Boolean(onItemClick) && !item.muted;
    return (
      <Tooltip key={item.key}>
        <TooltipTrigger asChild>
          <div
            className={cn(
              'flex items-center gap-3 rounded-md px-2 py-1 transition-colors',
              clickable
                ? 'cursor-pointer hover:bg-accent focus-visible:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                : 'cursor-default'
            )}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
            onClick={clickable ? () => onItemClick?.(item) : undefined}
            onKeyDown={
              clickable
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onItemClick?.(item);
                    }
                  }
                : undefined
            }
          >
            {/* 行标签 */}
            <div
              className={cn(
                'shrink-0 truncate text-right text-xs font-medium tabular-nums',
                labelClassName,
                item.muted ? 'text-muted-foreground' : 'text-foreground'
              )}
            >
              {item.label}
            </div>

            {/* 跑机次数条（宽度 = 该组次数 / 组内最大次数） */}
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <div className="h-5 min-w-0 flex-1 overflow-hidden rounded-sm bg-muted/70">
                <div
                  className="h-full rounded-sm transition-[width] duration-500"
                  style={{
                    width: `${barPct}%`,
                    backgroundColor: item.color,
                    opacity: item.muted ? 0.55 : 1,
                  }}
                />
              </div>
              <span className="w-12 shrink-0 text-right text-xs font-semibold tabular-nums text-foreground">
                {fmtCount(item.count)}
              </span>
            </div>

            {/* 清洁完成率迷你条 + 百分比（颜色档位判断高低） */}
            <div className="flex w-[104px] shrink-0 items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full transition-[width] duration-500"
                  style={{
                    width: `${Math.min(100, rate)}%`,
                    backgroundColor: rateColor,
                  }}
                />
              </div>
              <span
                className="w-10 shrink-0 text-right text-xs font-semibold tabular-nums"
                style={{ color: rateColor }}
              >
                {rate}%
              </span>
            </div>
          </div>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-xs">
          <span className="font-semibold">{item.label}</span>
          <span className="mx-1.5 text-muted-foreground">·</span>
          跑机 {fmtCount(item.count)} 次 · 完成率 {rate}%（已完成{' '}
          {fmtCount(item.completed)} / 终止 {fmtCount(aborted)}）
          {clickable && (
            <span className="mt-1 block text-muted-foreground">点击查看明细记录</span>
          )}
        </TooltipContent>
      </Tooltip>
    );
  });

  return (
    <TooltipProvider delayDuration={100}>
      {maxHeight != null ? (
        <div
          className="overflow-y-auto overscroll-contain pr-0.5"
          style={{ maxHeight }}
        >
          <div className="sticky top-0 z-10 bg-card">{header}</div>
          <div className="space-y-0.5">{rows}</div>
        </div>
      ) : (
        <div>
          {header}
          <div className="space-y-0.5">{rows}</div>
        </div>
      )}
    </TooltipProvider>
  );
}

export default memo(MetricBarList);
