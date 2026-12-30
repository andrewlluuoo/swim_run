import { memo } from 'react';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { STAGE_FALLBACK_COLOR } from '@/lib/chart-colors';

/** 终止原因分布条色（与主题 destructive 语义色对齐，表示「中止」） */
const ABORT_BAR_COLOR = '#CA2B45';

/** 终止原因分布条目：归一化后的单个原因词及出现次数 */
export interface IAbortReasonItem {
  /** 行唯一 key */
  key: string;
  /** 原因词（长文本原样展示，超宽截断） */
  label: string;
  /** 出现次数（多条记录拆词后累加） */
  count: number;
  /** 占终止记录总数的百分比（0-100，保留 1 位小数） */
  pct: number;
  /** 弱化展示（「其他」聚合行） */
  muted?: boolean;
}

interface AbortReasonBarListProps {
  items: IAbortReasonItem[];
  /** 标签列宽度 class（默认 w-40） */
  labelClassName?: string;
  /** 列表区最大高度，超出滚动（表头吸附） */
  maxHeight?: number;
}

/** 次数千分位 */
const fmtCount = (n: number) => n.toLocaleString('zh-CN');

/**
 * 终止原因分布条形列表：每行 = 原因词 + 次数条（宽度对齐组内最大值）+ 占比。
 * 悬停行显示 tooltip 明细（原因全文 / 次数 / 占比）。
 * 看板视图与 PDF 报告共用，保证视觉语言统一。
 */
function AbortReasonBarList({
  items,
  labelClassName = 'w-40',
  maxHeight,
}: AbortReasonBarListProps) {
  const maxCount = Math.max(1, ...items.map((i) => i.count));

  const header = (
    <div className="flex items-center gap-3 px-2 pb-1.5 text-[11px] text-muted-foreground">
      <div className={cn('shrink-0 text-right', labelClassName)}>终止原因</div>
      <div className="min-w-0 flex-1">出现次数</div>
      <div className="w-14 shrink-0 text-right">占比</div>
    </div>
  );

  const rows = items.map((item) => {
    const barPct = Math.max(2, (item.count / maxCount) * 100);
    return (
      <Tooltip key={item.key}>
        <TooltipTrigger asChild>
          <div className="flex cursor-default items-center gap-3 rounded-md px-2 py-1 transition-colors hover:bg-accent">
            {/* 原因词（长文本截断，tooltip 显示全文） */}
            <div
              className={cn(
                'shrink-0 truncate text-right text-xs font-medium tabular-nums',
                labelClassName,
                item.muted ? 'text-muted-foreground' : 'text-foreground'
              )}
              title={item.label}
            >
              {item.label}
            </div>

            {/* 次数条（宽度 = 该原因次数 / 组内最大次数） */}
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <div className="h-5 min-w-0 flex-1 overflow-hidden rounded-sm bg-muted/70">
                <div
                  className="h-full rounded-sm transition-[width] duration-500"
                  style={{
                    width: `${barPct}%`,
                    backgroundColor: item.muted
                      ? STAGE_FALLBACK_COLOR
                      : ABORT_BAR_COLOR,
                    opacity: item.muted ? 0.55 : 1,
                  }}
                />
              </div>
              <span className="w-12 shrink-0 text-right text-xs font-semibold tabular-nums text-foreground">
                {fmtCount(item.count)}
              </span>
            </div>

            {/* 占终止总数的百分比 */}
            <div className="w-14 shrink-0 text-right text-xs font-semibold tabular-nums text-muted-foreground">
              {item.pct}%
            </div>
          </div>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-xs">
          <span className="font-semibold">{item.label}</span>
          <span className="mx-1.5 text-muted-foreground">·</span>
          出现 {fmtCount(item.count)} 次 · 占比 {item.pct}%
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

export default memo(AbortReasonBarList);
