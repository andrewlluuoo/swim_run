import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface SectionHeadingProps {
  /** 右侧或标题上方的英文眉标，如 LIVE TIMER / ARCHIVE */
  eyebrow?: string;
  title: string;
  description?: string;
  /** 右侧操作区或统计徽标 */
  actions?: ReactNode;
  className?: string;
}

/** 区块标题：统一样式（眉标 + 仪表字体标题 + 右侧操作），保持整页节奏一致 */
export default function SectionHeading({
  eyebrow,
  title,
  description,
  actions,
  className,
}: SectionHeadingProps) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-end justify-between gap-x-4 gap-y-2',
        className
      )}
    >
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h2 className="mt-1 font-display text-xl font-semibold tracking-tight md:text-2xl">
          {title}
        </h2>
        {description && (
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}
