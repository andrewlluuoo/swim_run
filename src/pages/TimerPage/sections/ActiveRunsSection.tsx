import { memo, useMemo, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { useSecondPulse } from '@/hooks/use-second-pulse';
import { Check, Hand, Pencil, Plus, RotateCcw, Square, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { RobotEmpty } from '@/components/branding/BrandArt';
import SectionHeading from '@/components/SectionHeading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import StatusBadge from '@/components/StatusBadge';
import {
  calcElapsedMs,
  calcRemainingMs,
  DUSTBIN_CLEAN_OPTIONS,
  DUSTBIN_TYPE_OPTIONS,
  POOL_COUNT,
  type IRunRecord,
} from '@/lib/run-storage';
import { fmtDateTime, fmtDuration } from '@/lib/run-format';
import { cn } from '@/lib/utils';

/** 泳池下拉的「自定义」选项值 */
const POOL_CUSTOM = '__custom_pool__';
/** 清洁模式下拉的「自定义」选项值 */
const MODE_CUSTOM = '__custom_mode__';

/** 编辑跑机记录时可修改的字段 */
export interface EditRunPatch {
  cleanMode: string;
  /** 预设泳池号，自定义泳池时为 null */
  poolId: number | null;
  /** 自定义泳池名称 */
  poolName: string;
  plannedMinutes: number;
  /** 尘盒清洗情况，空串表示未填写 */
  dustbinClean: string;
  /** 尘盒类型，空串表示未填写 */
  dustbinType: string;
  remark: string;
}

interface ActiveRunsSectionProps {
  runs: IRunRecord[];
  /** 当前用户姓名（云端进行中任务的操作权判断） */
  userName: string;
  /** 云端模式：跨设备任务可接手；本地模式全部可操作 */
  cloudMode: boolean;
  /** 接手他人发起的进行中任务 */
  onTakeover: (id: string) => void;
  onComplete: (id: string) => void;
  onDelete: (id: string) => void;
  /** 终止结束，携带终止原因（必填） */
  onAbort: (id: string, reason: string) => void;
  /** 编辑跑机信息（不影响计时） */
  onEdit: (id: string, patch: EditRunPatch) => void;
  /** 重新开始任务：keepRecord 为 true 时已完成的任务计入跑机记录，否则丢弃 */
  onRestart: (id: string, keepRecord: boolean) => void;
  /** 清洁模式选项（可增删，持久化） */
  cleanModes: string[];
  /** 终止原因快捷标签（项目级共享，成员均可维护） */
  abortTags: string[];
  /** 保存终止原因快捷标签（点选填入之外的新增/删除入口） */
  onSaveAbortTags: (tags: string[]) => void;
}

interface EditFormState {
  cleanModeValue: string;
  customCleanMode: string;
  poolValue: string;
  customPool: string;
  minutes: string;
  dustbinClean: string;
  dustbinType: string;
  remark: string;
}

function ActiveRunsSection({
  runs,
  userName,
  cloudMode,
  onTakeover,
  onComplete,
  onDelete,
  onAbort,
  onEdit,
  onRestart,
  cleanModes,
  abortTags,
  onSaveAbortTags,
}: ActiveRunsSectionProps) {
  const [editingRun, setEditingRun] = useState<IRunRecord | null>(null);
  const [editForm, setEditForm] = useState<EditFormState | null>(null);
  const [deletingRun, setDeletingRun] = useState<IRunRecord | null>(null);
  const [abortingRun, setAbortingRun] = useState<IRunRecord | null>(null);
  const [abortReason, setAbortReason] = useState('');
  /** 终止原因必填：空值提交时展示错误提示 */
  const [abortError, setAbortError] = useState(false);
  /** 快捷标签新增中（展示内联输入框） */
  const [addingTag, setAddingTag] = useState(false);
  /** 新标签输入值 */
  const [newTagText, setNewTagText] = useState('');
  const [completingRun, setCompletingRun] = useState<IRunRecord | null>(null);
  const [restartingRun, setRestartingRun] = useState<IRunRecord | null>(null);

  // 每秒脉冲自持（不从页面传入，避免页面级 now 驱动整树每秒 re-render）
  const now = useSecondPulse();

  /** 已到计划时长、等待手动确认完成的记录（置顶展示，不计入记录直到确认） */
  const timeUpRuns = useMemo(
    () =>
      runs.filter(
        (r) => r.status === 'running' && calcRemainingMs(r, now) <= 0
      ),
    [runs, now]
  );

  /** 尚在计时中的记录 */
  const ongoingRuns = useMemo(
    () =>
      runs.filter(
        (r) => !(r.status === 'running' && calcRemainingMs(r, now) <= 0)
      ),
    [runs, now]
  );

  /** 按机器阶段分组展示进行中的测试（机型由所在项目隐含决定） */
  const groups = useMemo(() => {
    const map = new Map<
      string,
      { stage: string; items: IRunRecord[] }
    >();
    for (const r of ongoingRuns) {
      const stage = r.stage || '未填写阶段';
      const g = map.get(stage) ?? { stage, items: [] };
      g.items.push(r);
      map.set(stage, g);
    }
    return [...map.values()];
  }, [ongoingRuns]);

  /** 待确认完成任务是否已到点（决定确认弹窗文案） */
  const completingTimeUp =
    completingRun != null &&
    completingRun.status === 'running' &&
    calcRemainingMs(completingRun, now) <= 0;

  const openEdit = (run: IRunRecord) => {
    const modePreset =
      run.cleanMode != null && cleanModes.includes(run.cleanMode);
    setEditingRun(run);
    setEditForm({
      cleanModeValue: modePreset ? (run.cleanMode as string) : MODE_CUSTOM,
      customCleanMode: modePreset ? '' : (run.cleanMode ?? ''),
      poolValue: run.poolName
        ? POOL_CUSTOM
        : run.poolId != null
          ? String(run.poolId)
          : '1',
      customPool: run.poolName ?? '',
      minutes: String(run.plannedMinutes),
      dustbinClean: run.dustbinClean ?? '未填写',
      dustbinType: run.dustbinType ?? '未填写',
      remark: run.remark ?? '',
    });
  };

  const submitEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingRun || !editForm) return;
    const f = editForm;
    const minutes = Number(f.minutes);
    // MAX 模式记录不限时长，计划时长不可编辑、跳过校验
    if (
      !editingRun.unlimited &&
      (!Number.isFinite(minutes) || minutes <= 0)
    ) {
      toast.error('计划时长需大于 0 分钟');
      return;
    }
    const poolIsCustom = f.poolValue === POOL_CUSTOM;
    const poolName = f.customPool.trim();
    if (poolIsCustom && !poolName) {
      toast.error('请填写自定义泳池名称');
      return;
    }
    const modeIsCustom = f.cleanModeValue === MODE_CUSTOM;
    const modeName = f.customCleanMode.trim();
    if (modeIsCustom && !modeName) {
      toast.error('请填写自定义清洁模式');
      return;
    }
    onEdit(editingRun.id, {
      cleanMode: modeIsCustom ? modeName : f.cleanModeValue,
      poolId: poolIsCustom ? null : Number(f.poolValue),
      poolName: poolIsCustom ? poolName : '',
      plannedMinutes: editingRun.unlimited
        ? editingRun.plannedMinutes
        : minutes,
      dustbinClean: f.dustbinClean === '未填写' ? '' : f.dustbinClean,
      dustbinType: f.dustbinType === '未填写' ? '' : f.dustbinType,
      remark: f.remark.trim(),
    });
    setEditingRun(null);
    setEditForm(null);
  };

  /** 点击快捷标签：追加到终止原因（已有内容时以顿号分隔，不覆盖已输入文字） */
  const applyAbortTag = (tag: string) => {
    const trimmed = abortReason.trim();
    setAbortReason(trimmed ? `${trimmed}、${tag}` : tag);
    setAbortError(false);
  };

  /** 取消添加标签：回到标签正常展示态，不产生新标签 */
  const cancelAddAbortTag = () => {
    setAddingTag(false);
    setNewTagText('');
  };

  /** 确认新增快捷标签（项目成员共享） */
  const confirmAddAbortTag = () => {
    const tag = newTagText.trim();
    if (!tag) {
      toast.error('标签内容不能为空');
      return;
    }
    if (abortTags.includes(tag)) {
      toast.error(`标签「${tag}」已存在`);
      return;
    }
    onSaveAbortTags([...abortTags, tag]);
    setNewTagText('');
    setAddingTag(false);
    toast.success(`已添加快捷标签「${tag}」`);
  };

  /** 删除快捷标签（项目成员均可维护，删完可不剩） */
  const removeAbortTag = (tag: string) => {
    onSaveAbortTags(abortTags.filter((t) => t !== tag));
    toast.success(`已删除快捷标签「${tag}」`);
  };

  const confirmAbort = () => {
    if (!abortingRun) return;
    // 终止原因必填：未填写时不允许提交，给出明确提示
    if (!abortReason.trim()) {
      setAbortError(true);
      toast.error('请填写终止原因');
      return;
    }
    onAbort(abortingRun.id, abortReason.trim());
    setAbortingRun(null);
    setAbortReason('');
    setAbortError(false);
    cancelAddAbortTag();
  };

  const setField = <K extends keyof EditFormState>(
    key: K,
    value: EditFormState[K]
  ) => {
    setEditForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  /** 单张进行中/待确认卡片，timeUp = 已到计划时长等待手动确认 */
  const renderCard = (run: IRunRecord, timeUp: boolean) => {
    const elapsed = calcElapsedMs(run, now);
    const plannedMs = run.plannedMinutes * 60_000;
    // 到点后冻结在计划时长，确认前的延迟不计入实际时长；MAX 模式不限时长
    const shownElapsed = run.unlimited
      ? elapsed
      : timeUp
        ? Math.min(elapsed, plannedMs)
        : elapsed;
    const remaining = calcRemainingMs(run, now);
    const progress = Math.min(100, (shownElapsed / plannedMs) * 100);
    // 云端进行中任务（有发起人信息）：仅当前持有人可操作，其余成员可接手；
    // 本机未上云任务（无发起人信息）：本设备持有，照常操作
    const isCloudRun = cloudMode && Boolean(run.initiator);
    const owner = run.holder || run.initiator || '';
    const canOperate = !isCloudRun || !owner || owner === userName;
    // 任务已被他人接手：本设备失去操作权，提示接手人
    const takenOverBy =
      isCloudRun && run.holder && run.holder !== userName ? run.holder : null;
    const canTakeover =
      isCloudRun && !canOperate && !takenOverBy && Boolean(userName);
    const isPaused = run.status === 'paused';

    /** 状态色：到点 → 成功绿，暂停 → 琥珀，运行中 → 泳池青蓝 */
    const accentBar = timeUp
      ? 'bg-[hsl(160_60%_45%)]'
      : isPaused
        ? 'bg-[hsl(36_80%_50%)]'
        : 'bg-primary';
    const numberColor = timeUp
      ? 'text-[hsl(160_60%_30%)]'
      : isPaused
        ? 'text-[hsl(36_80%_36%)]'
        : 'text-primary';
    const barGradient = timeUp
      ? 'from-[hsl(160_70%_55%)] to-[hsl(160_60%_40%)]'
      : isPaused
        ? 'from-[hsl(36_90%_62%)] to-[hsl(36_80%_46%)]'
        : 'from-[hsl(194_90%_56%)] to-[hsl(194_85%_40%)]';
    const trackClass = timeUp
      ? 'bg-[hsl(160_50%_88%)]'
      : isPaused
        ? 'bg-[hsl(36_80%_90%)]'
        : 'bg-primary/15';
    /** 大数字读数：MAX 显示已运行，到点冻结显示计划时长，其余显示剩余 */
    const bigLabel = run.unlimited
      ? 'MAX · 已运行'
      : timeUp
        ? '已到时 · 待确认'
        : isPaused
          ? '已暂停 · 剩余'
          : '剩余时间';
    const bigValue = run.unlimited
      ? fmtDuration(elapsed)
      : timeUp
        ? fmtDuration(plannedMs)
        : fmtDuration(Math.max(0, remaining));
    return (
      <motion.div
        key={run.id}
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      >
        <Card
          className={cn(
            'group relative overflow-hidden rounded-xl py-0 shadow-sm transition-shadow hover:shadow-md',
            timeUp
              ? 'border-[hsl(160_50%_78%)] bg-[hsl(160_55%_96%)]'
              : 'border-border/70 bg-card'
          )}
        >
          {/* 左侧状态竖条：运行青蓝 / 暂停琥珀 / 到点成功绿 */}
          <span
            aria-hidden
            className={cn('absolute inset-y-0 left-0 w-[3px]', accentBar)}
          />
          <CardContent className="p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="truncate font-display text-sm font-semibold tracking-tight">
                  {run.machineId}
                </span>
                {run.stage && (
                  <Badge variant="outline" className="shrink-0 px-1.5 text-xs">
                    {run.stage}
                  </Badge>
                )}
                {(run.poolId != null || run.poolName) && (
                  <Badge
                    variant="secondary"
                    className="shrink-0 px-1.5 text-xs"
                  >
                    {run.poolName || `${run.poolId} 号泳池`}
                  </Badge>
                )}
                {run.initiator && (
                  <Badge variant="outline" className="shrink-0 px-1.5 text-xs">
                    发起 {run.initiator}
                  </Badge>
                )}
                {cloudMode && !run.initiator && (
                  <Badge className="shrink-0 border-transparent bg-[hsl(36_80%_95%)] px-1.5 text-xs text-[hsl(36_80%_35%)]">
                    未上云
                  </Badge>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {canOperate && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={`编辑机器 ${run.machineId} 的信息`}
                    onClick={() => openEdit(run)}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                )}
                {takenOverBy ? (
                  <Badge className="shrink-0 border-transparent bg-[hsl(0_70%_96%)] px-1.5 text-xs text-[hsl(0_70%_40%)]">
                    已被 {takenOverBy} 接手
                  </Badge>
                ) : timeUp ? (
                  <Badge className="shrink-0 border-transparent bg-[hsl(160_55%_90%)] text-[hsl(160_60%_24%)]">
                    已完成（待确认）
                  </Badge>
                ) : (
                  <StatusBadge status={run.status} />
                )}
              </div>
            </div>
            <div className="space-y-3 px-4 py-4">
              <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                <div className="min-w-0">
                  <p className="eyebrow-muted flex items-center gap-1.5">
                    {!timeUp && !isPaused && (
                      <span className="relative flex size-1.5" aria-hidden>
                        <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary/70" />
                        <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
                      </span>
                    )}
                    {bigLabel}
                  </p>
                  <div
                    className={cn(
                      'mt-1 font-mono text-4xl leading-none font-semibold tracking-tight tabular-nums md:text-[2.75rem]',
                      numberColor
                    )}
                  >
                    {bigValue}
                  </div>
                </div>
                <div className="text-right">
                  <p className="eyebrow-muted">已运行</p>
                  <div className="mt-1 font-mono text-lg font-medium tabular-nums text-foreground/80">
                    {fmtDuration(shownElapsed)}
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {run.unlimited
                      ? '不限时长 · 运行至没电'
                      : `计划 ${run.plannedMinutes} 分钟`}
                    {run.tester ? ` · ${run.tester}` : ''}
                  </p>
                </div>
              </div>

              {run.unlimited ? (
                <div className="flex items-center gap-2 rounded-md border border-dashed border-[hsl(36_80%_75%)] bg-[hsl(36_80%_96%)] px-3 py-1.5 text-[11px] text-[hsl(36_80%_35%)]">
                  <span className="size-1.5 shrink-0 rounded-full bg-[hsl(36_80%_50%)]" />
                  MAX 模式：不设剩余时间，机器在水中运行至没电为止
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div
                    className={cn(
                      'relative h-2 overflow-hidden rounded-full',
                      trackClass
                    )}
                    role="progressbar"
                    aria-valuenow={Math.round(progress)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className={cn(
                        'relative h-full rounded-full bg-gradient-to-r transition-[width] duration-1000 ease-linear',
                        barGradient
                      )}
                      style={{ width: `${progress}%` }}
                    >
                      {!timeUp && !isPaused && (
                        <span className="water-sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/70 to-transparent" />
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
                    <span>{Math.round(progress)}% 已完成</span>
                    <span className="font-mono">
                      {fmtDuration(shownElapsed)} / {fmtDuration(plannedMs)}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                <span>开始 {fmtDateTime(run.startedAt)}</span>
                {run.firmwareVersion && (
                  <span>固件 {run.firmwareVersion}</span>
                )}
                {run.pluginVersion && <span>插件 {run.pluginVersion}</span>}
                {run.cleanMode && <span>{run.cleanMode}</span>}
                {run.dustbinType && <span>{run.dustbinType}</span>}
                {run.dustbinClean && <span>尘盒{run.dustbinClean}</span>}
              </div>

              {run.remark && (
                <div className="rounded-md border border-border/60 bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                  <span className="break-words">备注：{run.remark}</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/25 px-4 py-2.5">
              <span className="text-[11px] text-muted-foreground">
                {run.unlimited
                  ? 'MAX 模式 · 不限时长'
                  : timeUp
                    ? '点击「完成」确认后计入跑机记录'
                    : `完成度 ${Math.round(progress)}%`}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {canTakeover && (
                  <Button
                    size="sm"
                    className="h-8 px-3"
                    onClick={() => onTakeover(run.id)}
                  >
                    <Hand className="size-3.5" /> 接手
                  </Button>
                )}
                {canOperate ? (
                  <>
                    <Button
                      size="sm"
                      className="h-8 px-3"
                      onClick={() =>
                        // 已到时待确认的任务直接完成，无需二次确认弹窗
                        timeUp ? onComplete(run.id) : setCompletingRun(run)
                      }
                    >
                      <Check className="size-3.5" /> 完成
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 px-3"
                      onClick={() => setDeletingRun(run)}
                    >
                      <Trash2 className="size-3.5 text-destructive" /> 删除
                    </Button>
                    {/* 已到时待确认的任务无需终止结束，但可重新开始 */}
                    {!timeUp && (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="h-8 px-3"
                        onClick={() => setAbortingRun(run)}
                      >
                        <Square className="size-3.5" /> 终止结束
                      </Button>
                    )}
                    {timeUp && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 px-3"
                        onClick={() => setRestartingRun(run)}
                      >
                        <RotateCcw className="size-3.5" /> 重新开始
                      </Button>
                    )}
                  </>
                ) : (
                  !canTakeover && (
                    <span className="text-xs text-muted-foreground">
                      由 {owner || '其他成员'} 操作中
                    </span>
                  )
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    );
  };

  return (
    <section className="min-w-0 space-y-4">
      <SectionHeading
        eyebrow="Live Timer"
        title="进行中的测试"
        actions={
          runs.length > 0 ? (
            <Badge variant="secondary" className="gap-1.5">
              <span className="relative flex size-1.5" aria-hidden>
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary/60" />
                <span className="relative inline-flex size-1.5 rounded-full bg-primary" />
              </span>
              {runs.length} 台机器计时中
            </Badge>
          ) : undefined
        }
      />

      {runs.length === 0 ? (
        <div className="relative overflow-hidden rounded-xl border border-dashed border-border bg-card/60">
          <div
            className="instrument-grid pointer-events-none absolute inset-0 opacity-50"
            aria-hidden
          />
          <div className="relative flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
            <RobotEmpty className="h-28 w-40" />
            <div>
              <p className="font-display text-base font-semibold">
                计时台待命中
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                从右侧表单发起一次跑机测试，支持多台机器并行计时
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {/* 已到时任务置顶，等待手动确认完成 */}
          {timeUpRuns.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="relative flex size-1.5" aria-hidden>
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-[hsl(160_60%_45%/0.7)]" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-[hsl(160_60%_45%)]" />
                </span>
                <span className="text-sm font-semibold">
                  已到时 · 待确认完成
                </span>
                <Badge className="shrink-0 border-transparent bg-[hsl(160_55%_94%)] text-[hsl(160_55%_30%)]">
                  {timeUpRuns.length} 台机器
                </Badge>
                <span className="text-[11px] text-muted-foreground">
                  手动点击「完成」后计入跑机记录和数据统计
                </span>
                <div className="h-px flex-1 bg-gradient-to-r from-border to-transparent" />
              </div>
              {timeUpRuns.map((run) => renderCard(run, true))}
            </div>
          )}
          {groups.map((g) => (
            <div key={g.stage} className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="eyebrow-muted">STAGE</span>
                <Badge variant="outline" className="shrink-0">
                  {g.stage}
                </Badge>
                <span className="text-[11px] text-muted-foreground">
                  {g.items.length} 台机器
                </span>
                <div className="h-px flex-1 bg-gradient-to-r from-border to-transparent" />
              </div>
              {g.items.map((run) => renderCard(run, false))}
            </div>
          ))}
        </div>
      )}

      {/* 完成确认：进行中或到点任务均需手动确认后计入跑机记录 */}
      <Dialog
        open={completingRun != null}
        onOpenChange={(open) => {
          if (!open) setCompletingRun(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认完成</DialogTitle>
            <DialogDescription>
              {completingTimeUp
                ? `机器「${completingRun?.machineId}」已到计划时长，确认完成后将计入跑机记录和数据统计。`
                : `任务仍在进行中，确认完成后将计入跑机记录。`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCompletingRun(null)}>
              取消
            </Button>
            <Button
              onClick={() => {
                if (completingRun) onComplete(completingRun.id);
                setCompletingRun(null);
              }}
            >
              确认完成
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 重新开始确认：选择已完成的任务是否计入跑机记录，随后立即重跑 */}
      <Dialog
        open={restartingRun != null}
        onOpenChange={(open) => {
          if (!open) setRestartingRun(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>重新开始跑机</DialogTitle>
            <DialogDescription>
              机器「{restartingRun?.machineId}
              」已完成的任务是否计入跑机记录？重新开始后将以同样参数立即重新计时。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRestartingRun(null)}>
              取消
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                if (restartingRun) onRestart(restartingRun.id, false);
                setRestartingRun(null);
              }}
            >
              不计入，重新开始
            </Button>
            <Button
              onClick={() => {
                if (restartingRun) onRestart(restartingRun.id, true);
                setRestartingRun(null);
              }}
            >
              计入并重新开始
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 编辑跑机信息（计时不受影响） */}
      <Dialog
        open={editingRun != null}
        onOpenChange={(open) => {
          if (!open) {
            setEditingRun(null);
            setEditForm(null);
          }
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>编辑跑机信息</DialogTitle>
            <DialogDescription>
              保存后立即生效，计时正常运行不受影响
            </DialogDescription>
          </DialogHeader>
          {editForm && (
            <form onSubmit={submitEdit} className="space-y-4" noValidate>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 space-y-2">
                  <Label htmlFor="edit-cleanMode">清洁模式</Label>
                  <Select
                    value={editForm.cleanModeValue}
                    onValueChange={(v) => setField('cleanModeValue', v)}
                  >
                    <SelectTrigger id="edit-cleanMode" className="w-full">
                      <SelectValue placeholder="选择模式" />
                    </SelectTrigger>
                    <SelectContent>
                      {cleanModes.map((m) => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ))}
                      <SelectItem value={MODE_CUSTOM}>自定义</SelectItem>
                    </SelectContent>
                  </Select>
                  {editForm.cleanModeValue === MODE_CUSTOM && (
                    <Input
                      value={editForm.customCleanMode}
                      onChange={(e) => setField('customCleanMode', e.target.value)}
                      placeholder="填写自定义清洁模式"
                    />
                  )}
                </div>
                <div className="col-span-2 space-y-2">
                  <Label htmlFor="edit-pool">跑机泳池</Label>
                  <Select
                    value={editForm.poolValue}
                    onValueChange={(v) => setField('poolValue', v)}
                  >
                    <SelectTrigger id="edit-pool" className="w-full">
                      <SelectValue placeholder="选择泳池" />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from({ length: POOL_COUNT }, (_, i) => i + 1).map(
                        (n) => (
                          <SelectItem key={n} value={String(n)}>
                            {n} 号泳池
                          </SelectItem>
                        )
                      )}
                      <SelectItem value={POOL_CUSTOM}>自定义泳池</SelectItem>
                    </SelectContent>
                  </Select>
                  {editForm.poolValue === POOL_CUSTOM && (
                    <Input
                      value={editForm.customPool}
                      onChange={(e) => setField('customPool', e.target.value)}
                      placeholder="填写自定义泳池名称"
                    />
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-minutes">
                    计划跑机时长（分钟）{' '}
                    {!editingRun?.unlimited && (
                      <span className="text-destructive">*</span>
                    )}
                  </Label>
                  <Input
                    id="edit-minutes"
                    type="number"
                    min={1}
                    value={editForm.minutes}
                    disabled={editingRun?.unlimited}
                    onChange={(e) => setField('minutes', e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-dustbin">跑机前尘盒清洗</Label>
                  <Select
                    value={editForm.dustbinClean}
                    onValueChange={(v) => setField('dustbinClean', v)}
                  >
                    <SelectTrigger id="edit-dustbin" className="w-full">
                      <SelectValue placeholder="尘盒清洗情况" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="未填写">未填写</SelectItem>
                      {DUSTBIN_CLEAN_OPTIONS.map((o) => (
                        <SelectItem key={o} value={o}>
                          {o}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-2 space-y-2">
                  <Label htmlFor="edit-dustbinType">尘盒类型</Label>
                  <Select
                    value={editForm.dustbinType}
                    onValueChange={(v) => setField('dustbinType', v)}
                  >
                    <SelectTrigger id="edit-dustbinType" className="w-full">
                      <SelectValue placeholder="选择尘盒类型" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="未填写">未填写</SelectItem>
                      {DUSTBIN_TYPE_OPTIONS.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-2 space-y-2">
                  <Label htmlFor="edit-remark">备注</Label>
                  <Textarea
                    id="edit-remark"
                    value={editForm.remark}
                    onChange={(e) => setField('remark', e.target.value)}
                    placeholder="填写备注信息"
                    rows={2}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setEditingRun(null);
                    setEditForm(null);
                  }}
                >
                  取消
                </Button>
                <Button type="submit">保存</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* 删除确认：删除的任务不计入跑机记录和数据统计 */}
      <Dialog
        open={deletingRun != null}
        onOpenChange={(open) => {
          if (!open) setDeletingRun(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除跑机测试</DialogTitle>
            <DialogDescription>
              确定删除机器「{deletingRun?.machineId}」的测试吗？删除后{' '}
              <span className="font-medium text-foreground">
                不计入跑机记录和数据统计
              </span>
              ，此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingRun(null)}>
              取消
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deletingRun) onDelete(deletingRun.id);
                setDeletingRun(null);
              }}
            >
              删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 终止结束：终止原因必填 */}
      <Dialog
        open={abortingRun != null}
        onOpenChange={(open) => {
          if (!open) {
            setAbortingRun(null);
            setAbortReason('');
            setAbortError(false);
            // 关闭弹窗时退出添加标签态，避免下次打开残留输入态
            cancelAddAbortTag();
          }
        }}
      >
        <DialogContent
          // 添加标签态下 ESC 只取消添加，不关闭整个弹窗
          // （Radix 在 document 层监听 ESC，stopPropagation 拦不住，须 preventDefault）
          onEscapeKeyDown={(e) => {
            if (addingTag) e.preventDefault();
          }}
          // 添加标签时点击弹窗空白处取消添加（点输入框/按钮/标签区除外）
          onClick={(e) => {
            if (!addingTag) return;
            const target = e.target as HTMLElement;
            if (!target.closest('input, button, [data-tag-editor]')) {
              cancelAddAbortTag();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>终止结束跑机</DialogTitle>
            <DialogDescription>
              机器「{abortingRun?.machineId}」将提前结束并记录实际时长，请填写终止原因（必填）。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="abort-reason">终止原因（必填）</Label>
            <Textarea
              id="abort-reason"
              value={abortReason}
              onChange={(e) => {
                setAbortReason(e.target.value);
                if (e.target.value.trim()) setAbortError(false);
              }}
              placeholder="如：机器漏水 / 滤网堵塞 / 程序异常"
              rows={3}
              aria-required
              aria-invalid={abortError}
            />
            {abortError && (
              <p className="text-sm text-destructive">请填写终止原因</p>
            )}
            {/* 快捷标签：点击填入终止原因，可新增/删除（项目级共享，成员均可维护） */}
            <div className="space-y-1.5 pt-1">
              <p className="text-xs text-muted-foreground">
                快捷标签（点击填入，悬停可删除）
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {abortTags.map((tag) => (
                  <span key={tag} className="group/tag relative inline-flex">
                    <button
                      type="button"
                      onClick={() => applyAbortTag(tag)}
                      className="inline-flex items-center rounded-full border border-border bg-accent/50 px-3 py-1 text-xs text-accent-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {tag}
                    </button>
                    <button
                      type="button"
                      aria-label={`删除标签 ${tag}`}
                      onClick={() => removeAbortTag(tag)}
                      className="absolute -right-1.5 -top-1.5 hidden size-4 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-xs hover:text-destructive group-hover/tag:flex focus-visible:flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="size-2.5" />
                    </button>
                  </span>
                ))}
                {addingTag ? (
                  <span className="inline-flex items-center gap-1" data-tag-editor>
                    <Input
                      autoFocus
                      value={newTagText}
                      onChange={(e) => setNewTagText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') confirmAddAbortTag();
                        if (e.key === 'Escape') {
                          // DialogContent 的 onEscapeKeyDown 已 preventDefault 阻止关弹窗，
                          // 这里仅退出添加态
                          cancelAddAbortTag();
                        }
                      }}
                      placeholder="标签文字"
                      maxLength={20}
                      className="h-7 w-28 rounded-full px-3 text-xs"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="secondary"
                      className="size-6 rounded-full"
                      onClick={confirmAddAbortTag}
                      aria-label="确认添加标签"
                    >
                      <Check className="size-3" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-6 rounded-full"
                      onClick={cancelAddAbortTag}
                      aria-label="取消添加标签"
                    >
                      <X className="size-3" />
                    </Button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingTag(true)}
                    className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Plus className="size-3" /> 添加
                  </button>
                )}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setAbortingRun(null);
                setAbortReason('');
                setAbortError(false);
                cancelAddAbortTag();
              }}
            >
              取消
            </Button>
            <Button variant="destructive" onClick={confirmAbort}>
              确认终止
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export default memo(ActiveRunsSection);
