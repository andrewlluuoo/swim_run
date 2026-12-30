import { memo, useMemo } from 'react';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Ban } from 'lucide-react';
import AbortReasonBarList from '@/components/AbortReasonBarList';
import {
  buildAbortReasonItems,
  MAX_VERSIONS,
  TOP_N,
} from '@/lib/run-stats';
import type { IRunRecord } from '@/lib/run-storage';

interface AbortReasonSectionProps {
  runs: IRunRecord[];
}

/**
 * 终止原因分布（次数 / 占比）：
 * 终止原因按顿号/逗号/分号/空格拆分归一后统计，按出现次数降序；
 * 原因词多时取 Top N + 「其他」聚合（与固件视图同范式），列表区滚动。
 * 受机器阶段筛选联动，无终止记录时展示友好空态。
 */
function AbortReasonSection({ runs }: AbortReasonSectionProps) {
  const { items, reasonCount, abortedTotal } = useMemo(
    () => buildAbortReasonItems(runs),
    [runs]
  );

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">
          终止原因分布（次数 / 占比）
        </CardTitle>
        <CardDescription className="text-xs">
          原因按顿号/逗号/分号/空格拆分归一，按出现次数降序
          {abortedTotal === 0
            ? ''
            : reasonCount > MAX_VERSIONS
              ? `，共 ${reasonCount} 个原因，展示前 ${TOP_N} 名，其余聚合为「其他」`
              : `，共 ${abortedTotal.toLocaleString('zh-CN')} 条终止记录`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {abortedTotal === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
            <Ban className="size-8 text-muted-foreground/40" />
            <p className="font-medium">暂无终止记录</p>
            <p className="text-sm text-muted-foreground">
              当前筛选范围内没有手动中止的跑机记录
            </p>
          </div>
        ) : (
          <AbortReasonBarList items={items} maxHeight={360} />
        )}
      </CardContent>
    </Card>
  );
}

export default memo(AbortReasonSection);
