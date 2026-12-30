import { memo, useMemo, useState } from 'react';
import { Activity, Check, Clock, Filter, Timer } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import SectionHeading from '@/components/SectionHeading';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  calcElapsedMs,
  MACHINE_STAGES,
  type IRunRecord,
} from '@/lib/run-storage';
import { fmtHuman } from '@/lib/run-format';

interface StatsSectionProps {
  runs: IRunRecord[];
}

/** 阶段排序权重：T0→MP，未填写排最后 */
const stageOrder = (s: string) => {
  const i = (MACHINE_STAGES as readonly string[]).indexOf(s);
  return i === -1 ? MACHINE_STAGES.length : i;
};

function StatsSection({ runs }: StatsSectionProps) {
  /** 统计筛选条件：'all' 表示全部（机型由所在项目隐含决定，不再单独筛选） */
  const [stageFilter, setStageFilter] = useState('all');
  const [firmwareFilter, setFirmwareFilter] = useState('all');

  /** 可选筛选项（由全部记录动态生成，阶段按 T0→MP 排序） */
  const { stageOptions, firmwareOptions } = useMemo(() => {
    const stages = new Set<string>();
    const firmwares = new Set<string>();
    for (const r of runs) {
      stages.add(r.stage || '未填写阶段');
      firmwares.add(r.firmwareVersion || '未填写');
    }
    return {
      stageOptions: [...stages].sort((a, b) => stageOrder(a) - stageOrder(b)),
      firmwareOptions: [...firmwares].sort((a, b) => a.localeCompare(b, 'zh-CN')),
    };
  }, [runs]);

  /** 按筛选条件过滤后的记录 */
  const filteredRuns = useMemo(
    () =>
      runs.filter(
        (r) =>
          (stageFilter === 'all' || (r.stage || '未填写阶段') === stageFilter) &&
          (firmwareFilter === 'all' ||
            (r.firmwareVersion || '未填写') === firmwareFilter)
      ),
    [runs, stageFilter, firmwareFilter]
  );

  /** 汇总指标（基于筛选后的记录计算） */
  const overall = useMemo(() => {
    // 已结束记录的时长只依赖 endedAt，第三个参数（now）不会被使用，传 0 即可
    const totalMs = filteredRuns.reduce(
      (sum, r) => sum + calcElapsedMs(r, 0),
      0
    );
    const completed = filteredRuns.filter((r) => r.status === 'completed').length;
    return {
      count: filteredRuns.length,
      totalMs,
      avgMs: filteredRuns.length > 0 ? totalMs / filteredRuns.length : 0,
      completionPct:
        filteredRuns.length > 0
          ? Math.round((completed / filteredRuns.length) * 100)
          : 0,
    };
    // 已结束记录的时长基于 endedAt 计算，不依赖实时时间
  }, [filteredRuns]);

  const items = [
    { icon: Timer, label: '跑机次数', value: `${overall.count} 次` },
    { icon: Clock, label: '累计跑机时长', value: fmtHuman(overall.totalMs) },
    { icon: Activity, label: '平均单次时长', value: fmtHuman(overall.avgMs) },
    { icon: Check, label: '完成率', value: `${overall.completionPct}%` },
  ];

  const hasFilter = stageFilter !== 'all' || firmwareFilter !== 'all';

  return (
    <section className="space-y-4">
      <SectionHeading eyebrow="Summary" title="数据统计" />

      {/* 筛选条件：机器阶段 / 固件版本，默认展示全部 */}
      {runs.length > 0 && (
        <Card>
          <CardContent className="flex flex-col gap-3 py-4 md:flex-row md:items-center">
            <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Filter className="size-3.5" />
              按条件筛选统计
            </div>
            <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
              <Select value={stageFilter} onValueChange={setStageFilter}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="机器阶段" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部阶段</SelectItem>
                  {stageOptions.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={firmwareFilter} onValueChange={setFirmwareFilter}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="固件版本" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部固件版本</SelectItem>
                  {firmwareOptions.map((f) => (
                    <SelectItem key={f} value={f}>
                      {f}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {hasFilter && (
              <button
                type="button"
                onClick={() => {
                  setStageFilter('all');
                  setFirmwareFilter('all');
                }}
                className="shrink-0 rounded-md border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                重置筛选
              </button>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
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
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* 筛选后无匹配记录时的提示 */}
      {runs.length > 0 && filteredRuns.length === 0 && (
        <div className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          当前筛选条件下暂无跑机记录，请调整筛选条件
        </div>
      )}
    </section>
  );
}

export default memo(StatsSection);
