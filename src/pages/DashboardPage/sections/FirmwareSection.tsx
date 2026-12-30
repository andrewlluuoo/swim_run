import { memo, useMemo } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import MetricBarList, {
  type IMetricBarItem,
} from '@/components/MetricBarList';
import { buildFirmwareItems, MAX_VERSIONS, TOP_N } from '@/lib/run-stats';
import type { IRunRecord } from '@/lib/run-storage';

interface FirmwareSectionProps {
  runs: IRunRecord[];
  now: number;
  /** 点击某固件版本行下钻到跑机记录页（带固件筛选） */
  onDrill?: (firmware: string) => void;
}

/**
 * 各固件版本跑机统计（次数 / 清洁完成率）：
 * 按跑机次数降序的复合条形列表；版本多时取 Top 13 + 「其他」聚合，列表区滚动。
 * 点击行可下钻到跑机记录页并带上对应固件版本筛选（聚合行除外）。
 */
function FirmwareSection({ runs, onDrill }: FirmwareSectionProps) {
  const { items, versionCount } = useMemo(
    () => buildFirmwareItems(runs),
    [runs]
  );

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">
          各固件版本跑机统计（次数 / 清洁完成率）
        </CardTitle>
        <CardDescription className="text-xs">
          按跑机次数降序
          {versionCount > MAX_VERSIONS
            ? `，共 ${versionCount} 个版本，展示前 ${TOP_N} 名，其余聚合为「其他」`
            : ''}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <MetricBarList
          items={items}
          headerLabel="固件版本"
          labelClassName="w-28"
          maxHeight={440}
          onItemClick={
            onDrill ? (item: IMetricBarItem) => onDrill(item.label) : undefined
          }
        />
      </CardContent>
    </Card>
  );
}

export default memo(FirmwareSection);
