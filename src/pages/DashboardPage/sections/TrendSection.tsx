import { memo, useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import type {
  EChartsOption,
  TooltipComponentFormatterCallbackParams,
} from 'echarts';
import { format, isSameDay, subDays } from 'date-fns';
import { Activity } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CHART_COLORS } from '@/lib/chart-colors';
import type { IRunRecord } from '@/lib/run-storage';

interface TrendSectionProps {
  runs: IRunRecord[];
  now: number;
}

/** 近 14 天每日跑机次数趋势：青蓝渐变面积折线，无数据时展示友好空态 */
function TrendSection({ runs, now }: TrendSectionProps) {
  const { labels, counts, total } = useMemo(() => {
    const days = Array.from({ length: 14 }, (_, i) =>
      subDays(new Date(now), 13 - i)
    );
    const counts = days.map(
      (d) => runs.filter((r) => isSameDay(new Date(r.startedAt), d)).length
    );
    return {
      labels: days.map((d) => format(d, 'MM-dd')),
      counts,
      total: counts.reduce((sum, n) => sum + n, 0),
    };
  }, [runs, now]);

  const option = useMemo<EChartsOption>(
    () => ({
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'line' },
        confine: true,
        formatter: (params: TooltipComponentFormatterCallbackParams) => {
          const p = (
            Array.isArray(params) ? params[0] : params
          ) as { name: string; value: number };
          return `${p.name}<br/>跑机次数：<b>${p.value}</b> 次`;
        },
      },
      grid: { left: '3%', right: '4%', top: '14%', bottom: '6%', containLabel: true },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: labels,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: '#CBD5E1' } },
        axisLabel: { color: '#64748B' },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        splitLine: { lineStyle: { type: 'dashed', color: '#E2E8F0' } },
        axisLabel: { color: '#64748B' },
      },
      series: [
        {
          name: '跑机次数',
          type: 'line',
          smooth: true,
          symbol: 'circle',
          symbolSize: 7,
          data: counts,
          lineStyle: { width: 3, color: CHART_COLORS[0] },
          itemStyle: {
            color: CHART_COLORS[0],
            borderColor: '#fff',
            borderWidth: 2,
          },
          emphasis: { focus: 'series' },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(16,156,198,0.25)' },
                { offset: 1, color: 'rgba(16,156,198,0.02)' },
              ],
            },
          },
        },
      ],
    }),
    [labels, counts]
  );

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">近 14 天跑机趋势</CardTitle>
      </CardHeader>
      <CardContent>
        {total === 0 ? (
          <div className="flex h-[300px] flex-col items-center justify-center gap-2 py-0 text-center">
            <Activity className="size-8 text-muted-foreground/40" />
            <p className="text-sm font-medium">近 14 天暂无跑机记录</p>
            <p className="text-xs text-muted-foreground">
              发起跑机后，趋势会在这里实时更新
            </p>
          </div>
        ) : (
          <ReactECharts
            option={option}
            theme="ud"
            className="h-[300px] w-full"
          />
        )}
      </CardContent>
    </Card>
  );
}

export default memo(TrendSection);
