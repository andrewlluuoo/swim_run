import { useEffect } from 'react';
import { toast } from 'sonner';
import { calcRemainingMs } from '@/lib/run-storage';
import { useSecondPulse } from '@/hooks/use-second-pulse';
import type { IRunRecord } from '@/lib/run-storage';

interface DueWatcherProps {
  /** 全量跑机记录（进行中 + 已结束） */
  records: IRunRecord[];
  /** 提示音开关 */
  soundOn: boolean;
  /** 某条记录是否已播过到点提醒 */
  hasNotified: (id: string) => boolean;
  /** 标记已播（返回是否首次标记），首次时才播提示音/弹 toast */
  markNotified: (id: string) => boolean;
  /** 到点提示音（首次到点播一次） */
  playBeep: () => void;
}

/**
 * 到点提醒隐形组件：渲染为 null，仅负责「剩余时间归零」的检测与提醒。
 * 内部自持每秒脉冲（useSecondPulse），避免把 now 提升到页面级
 * 导致整棵组件树每秒 re-render（3000 条记录下每秒全量 reconcile
 * 是轮询期交互卡顿的主要来源之一）。
 *
 * 到点不自动完成：置顶展示 + 蜂鸣提醒，等待手动点「完成」确认后
 * 才计入跑机记录和数据统计。
 */
export default function DueWatcher({ records, soundOn, hasNotified, markNotified, playBeep: beep }: DueWatcherProps) {
  const now = useSecondPulse();

  useEffect(() => {
    for (const r of records) {
      if (r.status === 'running' && calcRemainingMs(r, now) <= 0 && !hasNotified(r.id)) {
        const firstTime = markNotified(r.id);
        if (firstTime && soundOn) beep();
        if (firstTime) {
          toast.info(
            `机器 ${r.machineId} 已到计划时长，请点击「完成」确认并计入跑机记录`
          );
        }
      }
    }
  }, [now, records, soundOn, hasNotified, markNotified, beep]);

  return null;
}
