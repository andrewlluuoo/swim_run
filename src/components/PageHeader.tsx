import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface PageHeaderProps {
  /** 小号等宽眉标（英文分类标签） */
  eyebrow: string;
  title: string;
  /** 当前项目名，展示为青蓝项目徽标 */
  project?: string | null;
  description?: ReactNode;
  /** 左侧标识（如品牌 Logo） */
  icon?: ReactNode;
  /** 右下角装饰插画（大屏显示，作背景不抢焦点） */
  illustration?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

/**
 * 全站统一页面头部：眉标 + 仪表字体标题 + 项目徽标 + 操作区。
 * 浅色仪器面板质感（点阵纹理 + 底部水线），计时/看板/机器登记共用。
 */
export default function PageHeader({
  eyebrow,
  title,
  project,
  description,
  icon,
  illustration,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'relative overflow-hidden rounded-xl border border-border/70 bg-card/75 shadow-sm backdrop-blur-sm',
        className
      )}
    >
      {/* 水波点阵纹理（呼应泳池场景的克制装饰） */}
      <div
        className="pointer-events-none absolute inset-0 opacity-50"
        style={{
          backgroundImage:
            'radial-gradient(hsl(194 85% 42% / 0.16) 1px, transparent 1px)',
          backgroundSize: '22px 22px',
        }}
        aria-hidden
      />
      {/* 底部水线：一条极淡的泳池水位分隔 */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-primary/35 to-transparent"
        aria-hidden
      />
      {illustration && (
        <div
          className="pointer-events-none absolute -right-5 -bottom-7 hidden opacity-20 lg:block"
          aria-hidden
        >
          {illustration}
        </div>
      )}
      <div className="relative flex flex-col gap-5 px-5 py-5 md:flex-row md:items-center md:justify-between md:px-6 md:py-6">
        <div className="flex min-w-0 items-start gap-4">
          {icon && <div className="shrink-0">{icon}</div>}
          <div className="min-w-0">
            <p className="eyebrow">{eyebrow}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-semibold tracking-tight md:text-3xl">
                {title}
              </h1>
              {project && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wide text-primary">
                  <span className="size-1.5 rounded-full bg-primary" />
                  {project} 项目
                </span>
              )}
            </div>
            {description && (
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                {description}
              </p>
            )}
          </div>
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 md:justify-end">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
