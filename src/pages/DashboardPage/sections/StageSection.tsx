import { memo, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import MetricBarList, {
  type IMetricBarItem,
} from '@/components/MetricBarList';
import { buildStageItems } from '@/lib/run-stats';
import type { IRunRecord } from '@/lib/run-storage';

interface StageSectionProps {
  runs: IRunRecord[];
  now: number;
  /** 点击某阶段行下钻到跑机记录页（带阶段筛选）；入参为记录页筛选值 */
  onDrill?: (stage: string) => void;
}

/**
 * 各机器阶段跑机统计（次数 / 清洁完成率）：
 * 按阶段成熟度 T0 → MP 排列的复合条形列表，阶段配色全局统一（青蓝渐进色阶）。
 * 点击行可下钻到跑机记录页并带上对应阶段筛选。
 */
function StageSection({ runs, onDrill }: StageSectionProps) {
  const items = useMemo<IMetricBarItem[]>(() => buildStageItems(runs), [runs]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">
          各机器阶段跑机统计（次数 / 清洁完成率）
        </CardTitle>
      </CardHeader>
      <CardContent>
        <MetricBarList
          items={items}
          headerLabel="机器阶段"
          onItemClick={
            onDrill
              ? (item) => {
                  // 看板「未填写」在记录页筛选中对应「未填写阶段」
                  onDrill(item.label === '未填写' ? '未填写阶段' : item.label);
                }
              : undefined
          }
        />
      </CardContent>
    </Card>
  );
}

export default memo(StageSection);
