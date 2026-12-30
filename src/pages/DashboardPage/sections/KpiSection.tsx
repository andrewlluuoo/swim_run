import { memo, useMemo } from 'react';
import { Activity, Check, Clock, Timer } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { calcElapsedMs, type IRunRecord } from '@/lib/run-storage';
import { fmtHuman } from '@/lib/run-format';

interface KpiSectionProps {
  runs: IRunRecord[];
  now: number;
}

function KpiSection({ runs, now }: KpiSectionProps) {
  const stats = useMemo(() => {
    const totalMs = runs.reduce((sum, r) => sum + calcElapsedMs(r, now), 0);
    const completed = runs.filter((r) => r.status === 'completed').length;
    return {
      count: runs.length,
      totalMs,
      avgMs: runs.length > 0 ? totalMs / runs.length : 0,
      completionPct:
        runs.length > 0 ? Math.round((completed / runs.length) * 100) : 0,
    };
  }, [runs, now]);

  const items = [
    {
      icon: Timer,
      label: '累计跑机次数',
      value: `${stats.count.toLocaleString('zh-CN')} 次`,
    },
    {
      icon: Clock,
      label: '累计跑机总时长',
      value: fmtHuman(stats.totalMs),
    },
    {
      icon: Activity,
      label: '平均单次时长',
      value: fmtHuman(stats.avgMs),
    },
    {
      icon: Check,
      label: '完成率',
      value: `${stats.completionPct}%`,
      /** 完成率附进度条，一眼读出比例 */
      progress: stats.completionPct,
    },
  ];

  return (
    <section className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <Card
            key={item.label}
            className="group relative overflow-hidden border-border/70 shadow-sm transition-shadow hover:shadow-md"
          >
            <div
              className="pointer-events-none absolute -right-8 -top-10 size-24 rounded-full bg-primary/5 transition-transform duration-500 group-hover:scale-110"
              aria-hidden
            />
            <CardContent className="relative flex flex-col gap-3 p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium tracking-wide text-muted-foreground">
                  {item.label}
                </span>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Icon className="size-4" />
                </span>
              </div>
              <div className="font-mono text-2xl font-semibold tabular-nums tracking-tight md:text-[1.65rem]">
                {item.value}
              </div>
              {item.progress != null && (
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-primary/15"
                  role="progressbar"
                  aria-valuenow={item.progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[hsl(194_90%_56%)] to-[hsl(194_85%_40%)] transition-all duration-500"
                    style={{ width: `${Math.min(100, item.progress)}%` }}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
    </section>
  );
}

export default memo(KpiSection);
