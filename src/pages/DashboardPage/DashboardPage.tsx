import { useEffect, useMemo, useState } from 'react';
import { ClipboardList, FileDown, Filter, Loader2, Timer, Undo2 } from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import PageHeader from '@/components/PageHeader';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import AbortReasonSection from './sections/AbortReasonSection';
import FirmwareSection from './sections/FirmwareSection';
import KpiSection from './sections/KpiSection';
import StageSection from './sections/StageSection';
import TrendSection from './sections/TrendSection';
import { buildReportData, generateReportPdf } from './export-report';
import { useAppStore } from '@/store/AppStore';

export default function DashboardPage() {
  const { runs, currentProject } = useAppStore();
  const navigate = useNavigate();
  const [now, setNow] = useState(() => Date.now());
  /** 机器阶段筛选值，all 为全部（唯一看板筛选，作用于全部视图与导出报告） */
  const [stageFilter, setStageFilter] = useState('all');
  /** PDF 报告生成中 */
  const [exporting, setExporting] = useState(false);

  // 进行中的记录时长随时间实时更新
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  /** 已结束的记录（已完成/手动中止）：看板/导出报告口径，进行中任务不统计 */
  const endedRuns = useMemo(
    () => runs.filter((r) => r.status === 'completed' || r.status === 'aborted'),
    [runs]
  );

  /** 机器阶段筛选项（由记录动态生成，未填写归入「未填写」） */
  const stageOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of endedRuns) set.add(r.stage || '未填写');
    return [...set].sort();
  }, [endedRuns]);

  /** 按机器阶段筛选后的记录（趋势 / 两统计 / KPI / 导出报告共用口径） */
  const filteredRuns = useMemo(
    () =>
      endedRuns.filter(
        (r) => stageFilter === 'all' || (r.stage || '未填写') === stageFilter
      ),
    [endedRuns, stageFilter]
  );

  /** 下钻：跳到跑机记录页并自动带上对应筛选 */
  const drillStage = (stage: string) => {
    navigate(`/?stage=${encodeURIComponent(stage)}`);
  };
  const drillFirmware = (firmware: string) => {
    navigate(`/?fw=${encodeURIComponent(firmware)}`);
  };

  /** 导出 PDF 汇报报告（基于当前阶段筛选范围，口径与看板一致） */
  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const data = buildReportData({
        runs: filteredRuns,
        now,
        projectName: currentProject ?? '未指定项目',
        filterSummary: [
          `机器阶段：${stageFilter === 'all' ? '全部' : stageFilter}`,
          `统计记录数：${filteredRuns.length.toLocaleString('zh-CN')} 条`,
        ],
      });
      await generateReportPdf(data);
      toast.success('PDF 报告已生成并下载');
    } catch {
      toast.error('报告生成失败，请重试');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-6xl space-y-7 px-4 py-6 md:px-6 md:py-8">
        <PageHeader
          eyebrow="Data Console · 跑机数据汇总"
          title="测试数据看板"
          project={currentProject}
          description="各机器阶段 / 固件版本的跑机汇总视图（项目内成员数据自动汇总）"
          actions={
            <Button variant="outline" asChild>
              <NavLink to="/">
                <Undo2 className="size-4" /> 返回计时页
              </NavLink>
            </Button>
          }
        />

        {endedRuns.length === 0 ? (
          <div className="relative overflow-hidden rounded-xl border border-dashed border-border bg-card/60">
            <div
              className="instrument-grid pointer-events-none absolute inset-0 opacity-50"
              aria-hidden
            />
            <div className="relative flex flex-col items-center justify-center gap-2 px-6 py-20 text-center">
              <ClipboardList className="size-10 text-muted-foreground/40" />
              <p className="font-display font-semibold">暂无跑机数据</p>
              <p className="text-sm text-muted-foreground">
                先在计时页发起跑机测试，数据会自动汇总到看板
              </p>
              <Button asChild className="mt-2">
                <NavLink to="/">
                  <Timer className="size-4" /> 去发起跑机
                </NavLink>
              </Button>
            </div>
          </div>
        ) : (
          <>
            {/* 近 14 天跑机趋势：置顶独占一整行，展示全量数据（不受阶段筛选影响） */}
            <TrendSection runs={filteredRuns} now={now} />

            {/* 数据筛选：机器阶段筛选 + 右侧导出报告入口 */}
            <Card>
              <CardContent className="flex flex-wrap items-center gap-3 py-4">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Filter className="size-4 text-muted-foreground" />
                  数据筛选
                </div>
                <Select value={stageFilter} onValueChange={setStageFilter}>
                  <SelectTrigger className="w-full sm:w-44">
                    <SelectValue placeholder="机器阶段" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">全部机器阶段</SelectItem>
                    {stageOptions.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="text-xs text-muted-foreground">
                  {filteredRuns.length} / {endedRuns.length} 条记录
                </span>
                <div className="ml-auto">
                  <Button
                    onClick={handleExport}
                    disabled={exporting || filteredRuns.length === 0}
                  >
                    {exporting ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <FileDown className="size-4" />
                    )}
                    {exporting ? '生成中…' : '导出报告'}
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* KPI 汇总（受机器阶段筛选联动） */}
            <KpiSection runs={filteredRuns} now={now} />

            {filteredRuns.length === 0 ? (
              <Card>
                <CardContent className="flex flex-col items-center justify-center gap-2 py-16 text-center">
                  <Filter className="size-8 text-muted-foreground/40" />
                  <p className="font-medium">没有符合筛选条件的数据</p>
                  <p className="text-sm text-muted-foreground">
                    调整机器阶段筛选条件后再试
                  </p>
                </CardContent>
              </Card>
            ) : (
              /* 阶段 / 固件统计左右并排，窄屏自动上下堆叠 */
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <StageSection
                  runs={filteredRuns}
                  now={now}
                  onDrill={drillStage}
                />
                <FirmwareSection
                  runs={filteredRuns}
                  now={now}
                  onDrill={drillFirmware}
                />
              </div>
            )}

            {/* 终止原因分布：阶段/固件统计下方独占一行，受机器阶段筛选联动 */}
            {filteredRuns.length > 0 && <AbortReasonSection runs={filteredRuns} />}
          </>
        )}
      </main>
    </div>
  );
}
