import AbortReasonBarList, {
  type IAbortReasonItem,
} from '@/components/AbortReasonBarList';
import MetricBarList, {
  type IMetricBarItem,
} from '@/components/MetricBarList';

/** 报告 KPI 项 */
export interface IReportKpi {
  label: string;
  value: string;
}

/** 终止记录清单行 */
export interface IReportAbortedRun {
  id: string;
  machineId: string;
  stage: string;
  firmware: string;
  startedAt: string;
  duration: string;
  reason: string;
}

/** PDF 报告数据（由看板当前筛选范围计算得出） */
export interface IReportData {
  projectName: string;
  generatedAt: string;
  /** 筛选范围说明（阶段 / 固件 / 时间范围 / 记录数） */
  filterSummary: string[];
  kpis: IReportKpi[];
  stageItems: IMetricBarItem[];
  firmwareItems: IMetricBarItem[];
  /** 终止原因分布（拆词归一后统计，与看板同口径） */
  abortReasonItems: IAbortReasonItem[];
  abortedRuns: IReportAbortedRun[];
  /** 终止清单截断提示（超出上限时的说明），空串表示未截断 */
  abortedNote: string;
}

/** 报告小节标题：主色竖条 + 编号 */
function SectionTitle({ children }: { children: string }) {
  return (
    <h2 className="mb-3 mt-8 flex items-center gap-2 text-base font-semibold text-foreground">
      <span className="h-4 w-1 rounded-sm bg-primary" />
      {children}
    </h2>
  );
}

/**
 * PDF 汇报报告文档（A4 宽 794px，供 html2canvas 截图导出）：
 * 标题 / 筛选范围 / KPI 汇总 / 阶段与固件统计图表（与看板一致）/ 终止记录清单。
 */
export default function ReportDocument({ data }: { data: IReportData }) {
  return (
    <div className="w-[794px] bg-white px-10 py-10 font-sans text-foreground">
      {/* 报告头 */}
      <header className="mb-6 flex items-start justify-between border-b-2 border-primary pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            泳池机器人跑机测试报告
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {data.projectName} 项目 · 生成于 {data.generatedAt}
          </p>
        </div>
        <div className="pt-1 text-right text-xs text-muted-foreground">
          泳池机器人跑机
          <br />
          计时记录工具
        </div>
      </header>

      {/* 筛选范围 */}
      <section>
        <SectionTitle>筛选范围</SectionTitle>
        <div className="rounded-md border border-border bg-muted/40 px-4 py-3 text-sm leading-7">
          {data.filterSummary.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      </section>

      {/* KPI 汇总 */}
      <section>
        <SectionTitle>KPI 汇总</SectionTitle>
        <div className="grid grid-cols-5 gap-3">
          {data.kpis.map((kpi) => (
            <div key={kpi.label} className="rounded-md border p-3">
              <div className="text-xs text-muted-foreground">{kpi.label}</div>
              <div className="mt-1 text-lg font-bold tabular-nums">
                {kpi.value}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 各机器阶段统计 */}
      <section>
        <SectionTitle>一、各机器阶段统计（次数 / 清洁完成率）</SectionTitle>
        <MetricBarList items={data.stageItems} headerLabel="机器阶段" />
      </section>

      {/* 各固件版本统计 */}
      <section>
        <SectionTitle>二、各固件版本统计（次数 / 清洁完成率）</SectionTitle>
        <MetricBarList
          items={data.firmwareItems}
          headerLabel="固件版本"
          labelClassName="w-28"
        />
      </section>

      {/* 终止原因分布 */}
      <section>
        <SectionTitle>三、终止原因分布（次数 / 占比）</SectionTitle>
        {data.abortReasonItems.length === 0 ? (
          <p className="rounded-md border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            筛选范围内无终止记录
          </p>
        ) : (
          <AbortReasonBarList items={data.abortReasonItems} maxHeight={360} />
        )}
      </section>

      {/* 终止记录清单 */}
      <section>
        <SectionTitle>四、终止记录清单</SectionTitle>
        {data.abortedRuns.length === 0 ? (
          <p className="rounded-md border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            筛选范围内无终止记录
          </p>
        ) : (
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-left text-muted-foreground">
                <th className="px-2 py-2 font-medium">序号</th>
                <th className="px-2 py-2 font-medium">机器编号</th>
                <th className="px-2 py-2 font-medium">阶段</th>
                <th className="px-2 py-2 font-medium">固件版本</th>
                <th className="px-2 py-2 font-medium">开始时间</th>
                <th className="px-2 py-2 font-medium">时长</th>
                <th className="px-2 py-2 font-medium">终止原因</th>
              </tr>
            </thead>
            <tbody>
              {data.abortedRuns.map((run, i) => (
                <tr key={run.id} className="border-b border-border/60">
                  <td className="px-2 py-1.5 tabular-nums">{i + 1}</td>
                  <td className="px-2 py-1.5 font-medium">{run.machineId}</td>
                  <td className="px-2 py-1.5">{run.stage}</td>
                  <td className="px-2 py-1.5">{run.firmware}</td>
                  <td className="px-2 py-1.5 tabular-nums">{run.startedAt}</td>
                  <td className="px-2 py-1.5 tabular-nums">{run.duration}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">
                    {run.reason}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data.abortedNote && (
          <p className="mt-2 text-xs text-muted-foreground">
            {data.abortedNote}
          </p>
        )}
      </section>

      <footer className="mt-10 border-t border-border pt-3 text-xs text-muted-foreground">
        本报告由泳池机器人跑机计时记录工具基于数据看板当前筛选范围自动生成
      </footer>
    </div>
  );
}
