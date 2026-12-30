import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Wrench } from 'lucide-react';
import { NavLink, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  PoolSceneIllustration,
  RobotMark,
} from '@/components/branding/BrandArt';
import PageHeader from '@/components/PageHeader';
import { scopedStorage } from '@/lib/storage';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import ActiveRunsSection, {
  type EditRunPatch,
} from './sections/ActiveRunsSection';
import HistorySection from './sections/HistorySection';
import ImportExcelDialog from './sections/ImportExcelDialog';
import LegacyRunDialog from './sections/LegacyRunDialog';
import NewRunFormSection, {
  type NewRunFields,
} from './sections/NewRunFormSection';
import StatsSection from './sections/StatsSection';
import DueWatcher from './sections/DueWatcher';
import { useAppStore } from '@/store/AppStore';
import {
  MACHINE_STAGES,
  playBeep,
  type IRunRecord,
} from '@/lib/run-storage';

/** 已播过到点/完成提示音的任务 id 持久化 key（跨刷新/重进页面不重播） */
const NOTIFIED_KEY = '__poolbot_notified_runs';
/** 持久化条数上限，超出时丢弃最早的，防止无限膨胀 */
const NOTIFIED_MAX = 500;

function loadNotifiedIds(): string[] {
  try {
    const raw = scopedStorage.getItem(NOTIFIED_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr)
      ? arr.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

export default function TimerPage() {
  const {
    runs: records,
    machines,
    cleanModes,
    abortTags,
    saveAbortTags,
    dataLoading,
    currentProject,
    mode,
    userName,
    unsyncedActiveRuns,
    takeoverRun,
    migrateActiveRun,
    ensureMachineFree,
    addRuns,
    updateRun,
    removeRuns,
  } = useAppStore();
  const [soundOn, setSoundOn] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  // 看板下钻入口：支持 /?stage=DVT / ?fw=v7.2.3 直接带筛选进入记录页
  const [searchParams] = useSearchParams();
  /** 阶段分类筛选，all 表示全部（机型由所在项目隐含决定） */
  const [groupFilter, setGroupFilter] = useState(
    () => searchParams.get('stage') ?? 'all'
  );
  const [firmwareFilter, setFirmwareFilter] = useState(
    () => searchParams.get('fw') ?? 'all'
  );
  /** 已提醒过到点的记录 id：持久化到本机，同一任务只播一次，
   * 刷新/重进页面不重播（其他设备各自维护自己的已播集合） */
  const notifiedRef = useRef<Set<string>>(new Set(loadNotifiedIds()));

  const persistNotified = () => {
    try {
      const arr = [...notifiedRef.current];
      scopedStorage.setItem(
        NOTIFIED_KEY,
        JSON.stringify(arr.slice(-NOTIFIED_MAX))
      );
    } catch {
      // 存储失败不影响提醒本身
    }
  };

  /** 标记已播；返回是否为首次（true = 本次刚标记，需要播）。
   * useCallback 稳定引用：DueWatcher 的提醒 effect 依赖此回调 */
  const markNotified = useCallback((id: string) => {
    if (notifiedRef.current.has(id)) return false;
    notifiedRef.current.add(id);
    persistNotified();
    return true;
  }, []);

  /** 某条记录是否已播过到点提醒（DueWatcher 依赖） */
  const hasNotified = useCallback(
    (id: string) => notifiedRef.current.has(id),
    []
  );

  /** 清除已播标记（任务完结/删除后允许重置为进行中时再次提醒） */
  const clearNotified = (id: string) => {
    if (!notifiedRef.current.delete(id)) return;
    persistNotified();
  };

  // 每秒计时渲染已下放到各 Section 内部（useSecondPulse）：
  // 页面级 now 会让整棵树每秒 re-render，3000 条记录下是交互卡顿主因。
  // 到点提醒同样隔离到隐形组件 DueWatcher 内部。

  // 看板下钻进入时自动定位到跑机记录区：
  // 多次尝试 + 漂移修正，避免 StrictMode 双挂载取消定时器、
  // 以及数据/布局尚未稳定时单次滚动落在错误位置（如统计区）的问题。
  // 每次仅在目标偏离视口顶部超过 40px 时才滚动，稳定后不再干扰用户手动滚动。
  useEffect(() => {
    if (!searchParams.get('stage') && !searchParams.get('fw')) return;
    const scrollToHistory = () => {
      const node = document.getElementById('run-history');
      if (!node) return;
      const { top } = node.getBoundingClientRect();
      if (Math.abs(top) > 40) {
        node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    const timers = [150, 600, 1200, 2000].map((ms) =>
      setTimeout(scrollToHistory, ms)
    );
    return () => timers.forEach(clearTimeout);
  }, [searchParams]);

  // 看板下钻带参进入时同步筛选状态（组件已挂住、仅 URL 参数变化的场景下
  // useState 初始化不会重跑，这里先以 effect 兑底，保证筛选一定生效）
  useEffect(() => {
    const stage = searchParams.get('stage');
    if (stage) setGroupFilter(stage);
    const fw = searchParams.get('fw');
    if (fw) setFirmwareFilter(fw);
  }, [searchParams]);

  const activeRuns = useMemo(
    () => records.filter((r) => r.status === 'running' || r.status === 'paused'),
    [records]
  );

  /** 正在测试中的机器编号（去空格），用于发起跑机时防重复 */
  const activeMachineIds = useMemo(
    () => activeRuns.map((r) => r.machineId.trim()),
    [activeRuns]
  );

  /** 已结束的记录（完成/终止），跑机记录只收录已结束任务，进行中不展示 */
  const finishedRecords = useMemo(
    () => records.filter((r) => r.status === 'completed' || r.status === 'aborted'),
    [records]
  );

  /** 阶段分类选项（由已结束记录动态生成，按 T0→MP 阶段顺序排列） */
  const groupOptions = useMemo(() => {
    const stages = new Set<string>();
    for (const r of finishedRecords) {
      stages.add(r.stage || '未填写阶段');
    }
    const stageOrder = (s: string) => {
      const i = (MACHINE_STAGES as readonly string[]).indexOf(s);
      return i === -1 ? MACHINE_STAGES.length : i;
    };
    return [...stages]
      .sort((a, b) => stageOrder(a) - stageOrder(b))
      .map((s) => ({ value: s, label: s }));
  }, [finishedRecords]);

  /** 固件版本筛选项（由已结束记录动态生成） */
  const firmwareOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of finishedRecords) {
      set.add(r.firmwareVersion || '未填写');
    }
    return [...set].sort();
  }, [finishedRecords]);

  const filteredRuns = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const filtered = finishedRecords.filter((r) => {
      if (kw) {
        const hit =
          r.machineId.toLowerCase().includes(kw) ||
          (r.tester ?? '').toLowerCase().includes(kw) ||
          (r.remark ?? '').toLowerCase().includes(kw) ||
          (r.firmwareVersion ?? '').toLowerCase().includes(kw);
        if (!hit) return false;
      }
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (dateFilter) {
        const day = new Date(r.startedAt);
        const local = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
        if (local !== dateFilter) return false;
      }
      if (groupFilter !== 'all' && (r.stage || '未填写阶段') !== groupFilter) {
        return false;
      }
      if (firmwareFilter !== 'all' && (r.firmwareVersion || '未填写') !== firmwareFilter) {
        return false;
      }
      return true;
    });
    // 均为已结束记录，直接按开始时间倒序
    return [...filtered].sort((a, b) => b.startedAt - a.startedAt);
  }, [finishedRecords, keyword, statusFilter, dateFilter, groupFilter, firmwareFilter]);

  /** 结束/恢复前先结算未完成的暂停时长 */
  const settlePause = (run: IRunRecord, ts: number): IRunRecord => ({
    ...run,
    pausedDurationMs: run.pausedAt
      ? run.pausedDurationMs + (ts - run.pausedAt)
      : run.pausedDurationMs,
    pausedAt: undefined,
  });

  /** 发起提交中（防双击重复提交：云端校验有网络延迟） */
  const startingRef = useRef(false);

  const startRun = async (fields: NewRunFields) => {
    if (startingRef.current) return;
    startingRef.current = true;
    try {
      const machineId = fields.machineId.trim();
      // 防冲突：本机即时校验 + 云端实时拉取校验（其他设备刚发起的任务也能拦住）
      if (activeMachineIds.includes(machineId)) {
        toast.error('该机器有进行中的任务，请先结束或接手');
        return;
      }
      const owner = await ensureMachineFree(machineId);
      if (owner) {
        toast.error(`该机器有进行中的任务（操作人：${owner}），请先结束或接手`);
        return;
      }
      const record: IRunRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        machineId: fields.machineId,
        tester: fields.tester || undefined,
        plannedMinutes: fields.plannedMinutes,
        unlimited: fields.unlimited || undefined,
        startedAt: Date.now(),
        endedAt: null,
        pausedDurationMs: 0,
        firmwareVersion: fields.firmwareVersion || undefined,
        poolId: fields.poolId ?? undefined,
        poolName: fields.poolName || undefined,
        dustbinClean: fields.dustbinClean || undefined,
        dustbinType: fields.dustbinType || undefined,
        stage: fields.stage,
        cleanMode: fields.cleanMode,
        status: 'running',
        remark: fields.remark || undefined,
        // 云端模式：发起即上云，发起人信息由同步层打包（跨设备可见、可接手）
        initiator: mode === 'cloud' ? userName || undefined : undefined,
      };
      addRuns([record]);
    } finally {
      startingRef.current = false;
    }
  };

  const completeRun = (id: string) => {
    const run = records.find((r) => r.id === id);
    if (!run || run.status === 'completed' || run.status === 'aborted') return;
    // 完成提示音：任务尚未播过则此刻立即播放（不等任何轮询；
    // 到点时已播过则不重复——每任务全局只响一次）
    if (!notifiedRef.current.has(id) && soundOn) playBeep();
    updateRun(id, (r) => {
      const ts = Date.now();
      // 已到计划时长的任务，完成时间 = 计划时长耗尽的时刻，避免确认延迟拉长实际时长；
      // MAX 模式不限时长，按实际确认时间记录
      const plannedEndTs = r.unlimited
        ? Number.POSITIVE_INFINITY
        : r.startedAt + r.plannedMinutes * 60_000 + r.pausedDurationMs;
      return {
        ...settlePause(r, ts),
        status: 'completed',
        endedAt: ts >= plannedEndTs ? plannedEndTs : ts,
      };
    });
    clearNotified(id);
    toast.success(`机器 ${run.machineId} 跑机完成，已计入跑机记录`);
  };

  const abortRun = (id: string, reason: string) => {
    const run = records.find((r) => r.id === id);
    if (!run || run.status === 'completed' || run.status === 'aborted') return;
    // 终止原因必填（弹窗已强制，这里兜底拦截空值）
    if (!reason.trim()) {
      toast.error('请填写终止原因');
      return;
    }
    // 终止同样属于任务完结：未播过提示音则立即播放（提前终止/MAX 模式没有到点提醒）
    if (!notifiedRef.current.has(id) && soundOn) playBeep();
    updateRun(id, (r) => ({
      ...settlePause(r, Date.now()),
      status: 'aborted',
      endedAt: Date.now(),
      // 终止原因存独立字段，不再拼进备注
      abortReason: reason.trim(),
    }));
    clearNotified(id);
    toast.info(`机器 ${run.machineId} 已终止结束，实际时长已记录`);
  };

  /** 编辑进行中记录的信息，只改字段不影响计时基准 */
  const editRun = (id: string, patch: EditRunPatch) => {
    updateRun(id, (r) => ({
      ...r,
      cleanMode: patch.cleanMode,
      poolId: patch.poolId ?? undefined,
      poolName: patch.poolName || undefined,
      plannedMinutes: patch.plannedMinutes,
      dustbinClean: patch.dustbinClean || undefined,
      dustbinType: patch.dustbinType || undefined,
      remark: patch.remark || undefined,
    }));
    toast.success('跑机信息已更新，计时不受影响');
  };

  const deleteRun = (id: string) => {
    removeRuns([id]);
    clearNotified(id);
    toast.success('记录已删除');
  };

  /** 批量删除勾选的记录 */
  const deleteRuns = (ids: string[]) => {
    removeRuns(ids);
    ids.forEach((id) => clearNotified(id));
    toast.success(`已删除 ${ids.length} 条记录`);
  };

  /** 重新开始任务：keepRecord 为 true 时已完成的任务按完成结算计入记录，否则直接丢弃，随后以同样参数立即重跑 */
  const restartRun = (id: string, keepRecord: boolean) => {
    const run = records.find((r) => r.id === id);
    if (!run || run.status !== 'running') return;
    const ts = Date.now();
    const fresh: IRunRecord = {
      ...run,
      id: `${ts}-${Math.random().toString(36).slice(2, 8)}`,
      startedAt: ts,
      endedAt: null,
      pausedDurationMs: 0,
      pausedAt: undefined,
      status: 'running',
      // 新一轮跑机不应携带上一轮的终止原因
      abortReason: undefined,
    };
    if (!keepRecord) {
      removeRuns([id]);
      addRuns([fresh]);
    } else {
      updateRun(id, (r) => {
        const settled = settlePause(r, ts);
        const plannedEndTs = r.unlimited
          ? ts
          : Math.min(
              ts,
              r.startedAt + r.plannedMinutes * 60_000 + r.pausedDurationMs
            );
        return { ...settled, status: 'completed' as const, endedAt: plannedEndTs };
      });
      addRuns([fresh]);
    }
    notifiedRef.current.delete(id);
    persistNotified();
    toast.success(
      keepRecord
        ? `机器 ${run.machineId} 已计入跑机记录并重新开始计时`
        : `机器 ${run.machineId} 已重新开始计时（上次任务未计入记录）`
    );
  };

  /** 补充/修改记录备注 */
  const editRemark = (id: string, remark: string, abortReason?: string) => {
    updateRun(id, (r) => ({
      ...r,
      remark: remark || undefined,
      // 仅终止记录传 abortReason；已完成记录不改动终止原因字段
      ...(abortReason !== undefined
        ? { abortReason: abortReason || undefined }
        : {}),
    }));
    toast.success(
      abortReason !== undefined ? '备注与终止原因已保存' : '备注已保存'
    );
  };

  // xlsx 体积较大（首屏不需要），点击导出时才动态加载
  const [exporting, setExporting] = useState(false);
  /** 多维表格历史数据导入对话框（云端模式专用） */
  const [importOpen, setImportOpen] = useState(false);
  const handleExport = async () => {
    if (filteredRuns.length === 0) {
      toast.error('当前没有可导出的跑机记录');
      return;
    }
    if (exporting) return;
    setExporting(true);
    try {
      const { exportRunsToXlsx } = await import('@/lib/run-export');
      exportRunsToXlsx(filteredRuns, Date.now());
      toast.success(`已导出 ${filteredRuns.length} 条跑机记录`);
    } catch (error) {
      toast.error(`导出失败：${String(error)}`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-7xl space-y-7 px-4 py-6 md:px-6 md:py-8">
        <PageHeader
          eyebrow="Poolside Instrument · 跑机测试记录台"
          title="泳池跑机计时工具"
          project={currentProject}
          description="实时跟踪跑机剩余时间，记录留档并导出统计（项目内成员数据实时同步）"
          icon={<RobotMark className="size-12 shrink-0 md:size-14" />}
          illustration={
            <PoolSceneIllustration className="-scale-x-100 w-72" />
          }
          actions={
            <>
              <div className="flex items-center gap-2 rounded-md border border-border/70 bg-card/60 px-2.5 py-1.5">
                <Switch
                  id="sound-toggle"
                  checked={soundOn}
                  onCheckedChange={setSoundOn}
                />
                <Label
                  htmlFor="sound-toggle"
                  className="cursor-pointer text-xs text-muted-foreground"
                >
                  到点提示音
                </Label>
              </div>
              <Button variant="outline" size="sm" className="h-9" asChild>
                <NavLink to="/machines">
                  <Wrench className="size-4" /> 机器登记
                </NavLink>
              </Button>
              <Button variant="outline" size="sm" className="h-9" asChild>
                <NavLink to="/dashboard">
                  <BarChart3 className="size-4" /> 数据看板
                </NavLink>
              </Button>
            </>
          }
        />

        {dataLoading && (
          <p className="rounded-lg border border-border/60 bg-card/70 px-4 py-2.5 text-sm text-muted-foreground">
            正在加载项目数据，请稍候…
          </p>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="min-w-0 lg:col-span-2">
            <ActiveRunsSection
              runs={activeRuns}
              userName={userName}
              cloudMode={mode === 'cloud'}
              onTakeover={takeoverRun}
              onComplete={completeRun}
              onDelete={deleteRun}
              onAbort={abortRun}
              onRestart={restartRun}
              onEdit={editRun}
              cleanModes={cleanModes}
              abortTags={abortTags}
              onSaveAbortTags={saveAbortTags}
            />
          </div>
          <NewRunFormSection
            onStart={startRun}
            activeMachineIds={activeMachineIds}
            machines={machines}
            cleanModes={cleanModes}
          />
        </div>

        {/* 旧版本地未完结任务：引导转云端进行中或直接完结 */}
        {mode === 'cloud' && (
          <LegacyRunDialog
            runs={unsyncedActiveRuns}
            dataReady={!dataLoading}
            onMigrate={migrateActiveRun}
            onComplete={completeRun}
          />
        )}

        <StatsSection runs={finishedRecords} />

        <HistorySection
          runs={filteredRuns}
          totalCount={finishedRecords.length}
          keyword={keyword}
          onKeywordChange={setKeyword}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          dateFilter={dateFilter}
          onDateFilterChange={setDateFilter}
          groupOptions={groupOptions}
          groupFilter={groupFilter}
          onGroupFilterChange={setGroupFilter}
          firmwareOptions={firmwareOptions}
          firmwareFilter={firmwareFilter}
          onFirmwareFilterChange={setFirmwareFilter}
          onBatchDelete={deleteRuns}
          onEditRemark={editRemark}
          onDelete={deleteRun}
          onExport={handleExport}
          onImportExcel={mode === 'cloud' ? () => setImportOpen(true) : undefined}
        />

        {/* 多维表格历史数据 Excel 导入（离线模式隐藏入口） */}
        <ImportExcelDialog open={importOpen} onOpenChange={setImportOpen} />

        {/* 到点提醒（隐形组件，内部自持每秒脉冲，不驱动整树 re-render） */}
        <DueWatcher
          records={records}
          soundOn={soundOn}
          hasNotified={hasNotified}
          markNotified={markNotified}
          playBeep={playBeep}
        />
      </main>
    </div>
  );
}
