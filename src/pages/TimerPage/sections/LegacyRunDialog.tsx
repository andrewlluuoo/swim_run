import { useEffect, useState } from 'react';
import { CloudUpload, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { calcElapsedMs, type IRunRecord } from '@/lib/run-storage';
import { fmtDateTime, fmtDuration } from '@/lib/run-format';

interface LegacyRunDialogProps {
  /** 本机未上云的进行中任务（旧版本地任务或云端写入失败兜底） */
  runs: IRunRecord[];
  /** 项目数据已加载完成（避免首屏缓存阶段误弹） */
  dataReady: boolean;
  /** 转为云端进行中记录（跨设备可见、可接手） */
  onMigrate: (id: string) => void;
  /** 直接按完成结算计入跑机记录 */
  onComplete: (id: string) => void;
}

/** 旧版本地未完结任务迁移引导：
 * 上云改造前发起的任务只存在本机，首次打开时引导一键转为云端
 * 进行中记录（跨设备可见、可接手）或直接完结计入跑机记录。 */
export default function LegacyRunDialog({
  runs,
  dataReady,
  onMigrate,
  onComplete,
}: LegacyRunDialogProps) {
  /** 用户已主动关闭的任务 id（不再自动弹出，直到出现新的未同步任务） */
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  /** 操作处理中（防重复点击） */
  const [pendingId, setPendingId] = useState<string | null>(null);

  const visible = runs.filter((r) => !dismissedIds.has(r.id));
  const open = dataReady && visible.length > 0;
  const now = Date.now();

  // 云端同步失败产生新的未同步任务时重新弹出引导
  useEffect(() => {
    setDismissedIds((prev) => {
      const live = new Set(runs.map((r) => r.id));
      const next = new Set([...prev].filter((id) => live.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [runs]);

  const handleMigrate = (id: string) => {
    if (pendingId) return;
    setPendingId(id);
    onMigrate(id);
    // 写队列后台执行，稍后由同步结果决定弹窗去留
    setTimeout(() => setPendingId(null), 1500);
  };

  const handleComplete = (id: string) => {
    if (pendingId) return;
    setPendingId(id);
    onComplete(id);
    toast.info('已按完成结算计入跑机记录');
    setTimeout(() => setPendingId(null), 500);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setDismissedIds(new Set(runs.map((r) => r.id)));
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CloudUpload className="size-5 text-primary" />
            有 {visible.length} 个本机任务尚未上云
          </DialogTitle>
          <DialogDescription>
            以下任务为旧版本发起（或云端同步失败），仅存在本机浏览器中。
            可转为云端进行中任务（项目内全员可见、可接手），或直接完结计入跑机记录。
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-72 space-y-3 overflow-y-auto">
          {visible.map((run) => (
            <div
              key={run.id}
              className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold">{run.machineId}</span>
                  {run.stage && (
                    <Badge variant="outline" className="px-1.5 text-xs">
                      {run.stage}
                    </Badge>
                  )}
                  <Badge variant="secondary" className="px-1.5 text-xs">
                    {fmtDuration(calcElapsedMs(run, now))}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  开始 {fmtDateTime(run.startedAt)}
                  {run.tester ? ` · ${run.tester}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  size="sm"
                  className="h-8 px-3"
                  disabled={pendingId === run.id}
                  onClick={() => handleMigrate(run.id)}
                >
                  {pendingId === run.id ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <CloudUpload className="size-3.5" />
                  )}
                  转上云
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 px-3"
                  disabled={pendingId === run.id}
                  onClick={() => handleComplete(run.id)}
                >
                  直接完结
                </Button>
              </div>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDismissedIds(new Set(runs.map((r) => r.id)))}
          >
            稍后处理
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
