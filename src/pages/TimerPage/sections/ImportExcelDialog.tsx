import { useEffect, useRef, useState } from 'react';
import { FileSpreadsheet, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useAppStore } from '@/store/AppStore';
import * as api from '@/lib/api-client';
import {
  parseRunRows,
  readImportFile,
  type IImportSummary,
} from '@/lib/bitable-import';
import { isToolAdmin } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { fmtDateTime } from '@/lib/run-format';

/**
 * 多维表格历史数据 Excel 导入对话框：
 * 选择 xlsx/csv → 解析预览（按项目分组条数/跳过与失败明细）→ 确认导入。
 * 按「项目」列路由到对应项目（不存在时仅工具管理员可自动创建）；
 * 服务端按记录 id upsert，重复导入幂等去重。
 */
export default function ImportExcelDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { mode, projects, archivedProjects, me, refresh } = useAppStore();
  const toolAdmin = isToolAdmin(me);
  const fileRef = useRef<HTMLInputElement>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  /** 解析预览（null = 未选择文件） */
  const [summary, setSummary] = useState<IImportSummary | null>(null);
  /** 是否导入未完结记录（进行中/已暂停，按「终止」入库） */
  const [importUnfinished, setImportUnfinished] = useState(false);
  const [fileName, setFileName] = useState('');
  /** 已选文件（切未完结开关时重新解析用） */
  const [file, setFile] = useState<File | null>(null);

  useEffect(() => {
    if (!open) {
      setSummary(null);
      setFileName('');
      setFile(null);
      setImportUnfinished(false);
      setParsing(false);
      setImporting(false);
    }
  }, [open]);

  /** 解析所选文件并刷新预览 */
  const parseFile = async (target: File, unfinished: boolean) => {
    if (parsing) return;
    setParsing(true);
    setFileName(target.name);
    try {
      const rows = await readImportFile(target);
      if (rows.length === 0) {
        toast.error('文件中没有数据行');
        setSummary(null);
        return;
      }
      setSummary(parseRunRows(rows, { importUnfinished: unfinished }));
    } catch (error) {
      toast.error(`文件解析失败：${error instanceof Error ? error.message : String(error)}`);
      setSummary(null);
    } finally {
      setParsing(false);
    }
  };

  /** 未完结开关变化且已选文件：按当前文件重新预览 */
  const handleToggleUnfinished = (checked: boolean) => {
    setImportUnfinished(checked);
    if (file) void parseFile(file, checked);
  };

  /** 确认导入：按项目路由（缺项目仅工具管理员可建），逐项目 upsert */
  const doImport = async () => {
    if (!summary || importing) return;
    const importable = summary.byProject.filter((g) => g.runs.length > 0);
    if (importable.length === 0) return;
    setImporting(true);
    const allProjects = [...projects, ...archivedProjects];
    const okParts: string[] = [];
    const failParts: string[] = [];
    try {
      for (const group of importable) {
        try {
          let target = allProjects.find((p) => p.name === group.project);
          if (!target) {
            if (!toolAdmin || !me) {
              failParts.push(`${group.project}（项目不存在，需工具管理员创建）`);
              continue;
            }
            target = await api.createProject({
              name: group.project,
              adminIds: [me.id],
            });
          }
          await api.upsertRuns(target.id, group.runs);
          okParts.push(`${group.project} ${group.runs.length} 条`);
        } catch (error) {
          failParts.push(
            `${group.project}（${error instanceof Error ? error.message : String(error)}）`
          );
        }
      }
    } finally {
      setImporting(false);
    }
    if (okParts.length > 0) {
      await refresh();
      toast.success(`导入完成：${okParts.join('、')}`);
    }
    if (failParts.length > 0) {
      toast.error(`部分数据导入失败：${failParts.join('；')}`, { duration: 8000 });
    }
    if (okParts.length > 0) onOpenChange(false);
  };

  const totalToImport =
    summary?.byProject.reduce((sum, g) => sum + g.runs.length, 0) ?? 0;
  /** 样例记录（预览前 3 条） */
  const samples = summary?.byProject.flatMap((g) => g.runs).slice(0, 3) ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5">
            <FileSpreadsheet className="size-4 text-primary" /> 导入历史数据（Excel）
          </DialogTitle>
          <DialogDescription>
            支持飞书多维表格导出的 xlsx/csv，列：项目、机器编号、机器阶段、固件版本、开始时间、结束时间、计时秒数、状态、测试结果、操作人、备注。
            按「项目」列导入对应项目（不存在时{toolAdmin ? '自动创建' : '需联系工具管理员先创建'}）；重复导入按记录 id 去重覆盖
          </DialogDescription>
        </DialogHeader>

        {mode !== 'cloud' ? (
          <p className="rounded-md border border-border/60 bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
            当前处于离线模式（服务器不可达），暂不能导入。请先恢复服务器连接后再试
          </p>
        ) : (
          <div className="space-y-4">
            {/* 文件选择 */}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                className="gap-1.5"
                onClick={() => fileRef.current?.click()}
                disabled={parsing || importing}
              >
                <Upload className="size-4" />
                {parsing ? '解析中…' : summary ? '重新选择文件' : '选择文件（xlsx / csv）'}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const selected = e.target.files?.[0];
                  e.target.value = '';
                  if (selected) {
                    setFile(selected);
                    void parseFile(selected, importUnfinished);
                  }
                }}
              />
              {fileName && !parsing && (
                <span className="text-sm text-muted-foreground">{fileName}</span>
              )}
            </div>

            {/* 解析预览 */}
            {summary && (
              <div className="space-y-3 rounded-md border border-border/60 bg-muted/20 p-4 text-sm">
                <div className="flex flex-wrap gap-x-6 gap-y-1">
                  <span>共解析 <b>{summary.totalRows}</b> 行</span>
                  <span>可导入 <b className="text-primary">{totalToImport}</b> 条</span>
                  {summary.skippedUnfinished > 0 && (
                    <span>跳过未完结 <b>{summary.skippedUnfinished}</b> 条</span>
                  )}
                  {summary.invalidRows.length > 0 && (
                    <span className="text-destructive">
                      无法解析 <b>{summary.invalidRows.length}</b> 行
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
                  {summary.byProject.map((g) => (
                    <span key={g.project}>
                      {g.project}：{g.runs.length} 条
                    </span>
                  ))}
                </div>
                {summary.invalidRows.length > 0 && (
                  <div className="text-xs text-muted-foreground">
                    无法解析的行（Excel 行号）：
                    {summary.invalidRows
                      .slice(0, 5)
                      .map((r) => `第 ${r.index} 行（${r.reason}）`)
                      .join('、')}
                    {summary.invalidRows.length > 5 ? ' 等' : ''}
                  </div>
                )}
                {samples.length > 0 && (
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p>样例（前 3 条）：</p>
                    {samples.map((r) => (
                      <p key={r.id} className="truncate">
                        {r.machineId} · {fmtDateTime(r.startedAt)} · {r.stage ?? '-'} ·{' '}
                        {r.tester ?? '-'} · {r.status === 'completed' ? '已完成' : '终止'}
                      </p>
                    ))}
                  </div>
                )}
                <label className="flex cursor-pointer items-start gap-2 pt-1">
                  <Checkbox
                    checked={importUnfinished}
                    onCheckedChange={(c) => void handleToggleUnfinished(c === true)}
                    className="mt-0.5"
                  />
                  <span className="text-xs">
                    导入未完结记录（进行中/已暂停，按「终止」入库，结束时间取表格记录或按计时秒数补算）
                  </span>
                </label>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={importing}>
            取消
          </Button>
          <Button
            onClick={() => void doImport()}
            disabled={mode !== 'cloud' || totalToImport === 0 || parsing || importing}
          >
            {importing ? '导入中…' : `开始导入${totalToImport > 0 ? `（${totalToImport} 条）` : ''}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
