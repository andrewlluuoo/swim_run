import { memo, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Pencil,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { RobotEmpty } from '@/components/branding/BrandArt';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import SectionHeading from '@/components/SectionHeading';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import StatusBadge from '@/components/StatusBadge';
import { calcElapsedMs, getAbortReason, type IRunRecord } from '@/lib/run-storage';
import { fmtDateTime, fmtDuration } from '@/lib/run-format';
import { cn } from '@/lib/utils';

interface HistorySectionProps {
  /** 已按筛选条件过滤并排序的记录 */
  runs: IRunRecord[];
  /** 全部记录总数（区分「无记录」与「筛选无结果」） */
  totalCount: number;
  keyword: string;
  onKeywordChange: (value: string) => void;
  statusFilter: string;
  onStatusFilterChange: (value: string) => void;
  dateFilter: string;
  onDateFilterChange: (value: string) => void;
  /** 阶段分类选项 */
  groupOptions: { value: string; label: string }[];
  /** 阶段筛选值，all 为全部 */
  groupFilter: string;
  onGroupFilterChange: (value: string) => void;
  /** 固件版本筛选项（由全部记录动态生成） */
  firmwareOptions: string[];
  /** 固件版本筛选值，all 为全部 */
  firmwareFilter: string;
  onFirmwareFilterChange: (value: string) => void;
  onDelete: (id: string) => void;
  /** 批量删除勾选的记录 */
  onBatchDelete: (ids: string[]) => void;
  /** 补充/修改记录备注；终止记录可同时修改终止原因（abortReason 仅终止状态传值） */
  onEditRemark: (id: string, remark: string, abortReason?: string) => void;
  /** 导出 Excel（按当前筛选条件导出） */
  onExport: () => void;
  /** 打开多维表格历史数据导入对话框（云端模式传入，离线模式隐藏入口） */
  onImportExcel?: () => void;
}

/** 勾选框 + 15 个数据列 + 操作列 */
const TABLE_COLS = 17;

/** 每页展示条数 */
const PAGE_SIZE = 10;

function HistorySection({  runs,
  totalCount,
  keyword,
  onKeywordChange,
  statusFilter,
  onStatusFilterChange,
  dateFilter,
  onDateFilterChange,
  groupOptions,
  groupFilter,
  onGroupFilterChange,
  firmwareOptions,
  firmwareFilter,
  onFirmwareFilterChange,
  onDelete,
  onBatchDelete,
  onEditRemark,
  onExport,
  onImportExcel,
}: HistorySectionProps) {
  /** 勾选的记录 id 集合（支持全选 + 一键删除） */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchOpen, setBatchOpen] = useState(false);
  const [remarkRun, setRemarkRun] = useState<IRunRecord | null>(null);
  const [remarkText, setRemarkText] = useState('');
  /** 终止记录的终止原因编辑值（仅终止状态可编辑） */
  const [reasonText, setReasonText] = useState('');
  /** 当前页码（1 起） */
  const [page, setPage] = useState(1);
  /** 页码跳转输入框内容 */
  const [jumpText, setJumpText] = useState('');

  // 筛选条件变化时回到第一页
  useEffect(() => {
    setPage(1);
  }, [keyword, statusFilter, dateFilter, groupFilter, firmwareFilter]);

  const totalPages = Math.max(1, Math.ceil(runs.length / PAGE_SIZE));
  // 删除等导致页码越界时自动回退到最后一页
  const currentPage = Math.min(page, totalPages);
  /** 当前页的记录 */
  const pagedRuns = useMemo(
    () =>
      runs.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [runs, currentPage]
  );

  const pageIds = useMemo(() => pagedRuns.map((r) => r.id), [pagedRuns]);
  const allSelected =
    pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const someSelected = pageIds.some((id) => selected.has(id));

  const toggleAll = (checked: boolean | 'indeterminate') => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked === true) {
        pageIds.forEach((id) => next.add(id));
      } else {
        pageIds.forEach((id) => next.delete(id));
      }
      return next;
    });
  };

  const toggleOne = (id: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const confirmBatchDelete = () => {
    if (selected.size === 0) return;
    onBatchDelete([...selected]);
    setSelected(new Set());
    setBatchOpen(false);
  };

  const openRemark = (run: IRunRecord) => {
    setRemarkRun(run);
    setRemarkText(run.remark ?? '');
    setReasonText(getAbortReason(run));
  };

  const saveRemark = () => {
    if (!remarkRun) return;
    onEditRemark(
      remarkRun.id,
      remarkText.trim(),
      remarkRun.status === 'aborted' ? reasonText.trim() : undefined
    );
    setRemarkRun(null);
    setRemarkText('');
    setReasonText('');
  };

  /** 跳转到指定页 */
  const jumpToPage = () => {
    const n = Number(jumpText);
    if (!Number.isInteger(n) || n < 1 || n > totalPages) {
      toast.error(`请输入 1 ~ ${totalPages} 之间的页码`);
      return;
    }
    setPage(n);
    setJumpText('');
  };

  return (
    <section id="run-history" className="scroll-mt-4 space-y-4">
      <SectionHeading
        eyebrow="Archive"
        title="跑机记录"
        description="仅收录已结束任务，按开始时间倒序"
        actions={
          <>
            {/* 多维表格历史数据导入（云端模式显示） */}
            {onImportExcel && (
              <Button variant="secondary" onClick={onImportExcel}>
                <Upload className="size-4" /> 导入 Excel
              </Button>
            )}
            {/* 按当前筛选条件导出 Excel，无筛选时导出全部 */}
            <Button variant="secondary" onClick={onExport}>
              <Download className="size-4" /> 导出 Excel
            </Button>
          </>
        }
      />
      <Card className="border-border/70 shadow-sm">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              历史记录（仅收录已结束任务，按开始时间倒序）
            </CardTitle>
            <div className="flex items-center gap-2">
              {selected.size > 0 && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setBatchOpen(true)}
                >
                  <Trash2 className="size-4" /> 删除所选（{selected.size}）
                </Button>
              )}
              <Badge variant="secondary">{totalCount} 条</Badge>
            </div>
          </div>
          <div className="flex flex-col gap-3 pt-2 md:flex-row md:items-center md:flex-wrap">
            <div className="relative w-full md:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={keyword}
                onChange={(e) => onKeywordChange(e.target.value)}
                placeholder="搜索机器编号 / 人员"
                className="pl-9"
              />
            </div>
              <Select value={groupFilter} onValueChange={onGroupFilterChange}>
              <SelectTrigger className="w-full md:w-48">
                <SelectValue placeholder="阶段" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部阶段</SelectItem>
                {groupOptions.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={firmwareFilter} onValueChange={onFirmwareFilterChange}>
              <SelectTrigger className="w-full md:w-40">
                <SelectValue placeholder="固件版本" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部固件版本</SelectItem>
                {firmwareOptions.map((fw) => (
                  <SelectItem key={fw} value={fw}>
                    {fw}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={onStatusFilterChange}>
              <SelectTrigger className="w-full md:w-36">
                <SelectValue placeholder="状态" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部状态</SelectItem>
                <SelectItem value="completed">已完成</SelectItem>
                <SelectItem value="aborted">终止</SelectItem>
              </SelectContent>
            </Select>
            <div className="relative w-full md:w-44">
              <Input
                type="date"
                value={dateFilter}
                onChange={(e) => onDateFilterChange(e.target.value)}
                aria-label="按开始日期筛选"
              />
              {dateFilter && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="!absolute right-1 top-1/2 z-20 h-7 w-7 -translate-y-1/2"
                  onClick={() => onDateFilterChange('')}
                  aria-label="清除日期筛选"
                >
                  <X className="size-4" />
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="w-full overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/40 [&_th]:text-[11px] [&_th]:font-medium [&_th]:tracking-wide [&_th]:text-muted-foreground">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="全选本页"
                      checked={
                        allSelected
                          ? true
                          : someSelected
                            ? 'indeterminate'
                            : false
                      }
                      onCheckedChange={toggleAll}
                      disabled={pagedRuns.length === 0}
                    />
                  </TableHead>
                  <TableHead className="whitespace-nowrap">机器阶段</TableHead>
                  <TableHead className="whitespace-nowrap">机器编号</TableHead>
                  <TableHead className="whitespace-nowrap">固件版本</TableHead>
                  <TableHead className="whitespace-nowrap">备注</TableHead>
                  <TableHead className="whitespace-nowrap">状态</TableHead>
                  <TableHead className="whitespace-nowrap">终止原因</TableHead>
                  <TableHead className="whitespace-nowrap">清洁模式</TableHead>
                  <TableHead className="whitespace-nowrap">泳池</TableHead>
                  <TableHead className="whitespace-nowrap">尘盒类型</TableHead>
                  <TableHead className="whitespace-nowrap">清洗</TableHead>
                  <TableHead className="whitespace-nowrap">开始时间</TableHead>
                  <TableHead className="whitespace-nowrap">结束时间</TableHead>
                  <TableHead className="whitespace-nowrap text-right">
                    计划时长(分)
                  </TableHead>
                  <TableHead className="whitespace-nowrap text-right">
                    实际时长
                  </TableHead>
                  <TableHead className="whitespace-nowrap">测试人员</TableHead>
                  <TableHead className="whitespace-nowrap text-right">
                    操作
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedRuns.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={TABLE_COLS} className="py-12">
                      <div className="flex flex-col items-center gap-2 text-center">
                        {totalCount === 0 ? (
                          <RobotEmpty className="h-20 w-32" />
                        ) : (
                          <ClipboardList className="size-8 text-muted-foreground/40" />
                        )}
                        <p className="text-sm font-medium">
                          {totalCount === 0
                            ? '暂无跑机记录，先发起新测试'
                            : '没有符合筛选条件的记录'}
                        </p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  pagedRuns.map((run) => (
                    <TableRow
                      key={run.id}
                      className={cn(
                        'transition-colors hover:bg-accent/40',
                        selected.has(run.id) && 'bg-accent/60'
                      )}
                    >
                          <TableCell>
                            <Checkbox
                              aria-label={`勾选机器 ${run.machineId} 的记录`}
                              checked={selected.has(run.id)}
                              onCheckedChange={(c) =>
                                toggleOne(run.id, c === true)
                              }
                            />
                          </TableCell>
                          {/* 机器阶段 */}
                          <TableCell>
                            <span className="block max-w-[80px] truncate text-muted-foreground">
                              {run.stage || '—'}
                            </span>
                          </TableCell>
                          {/* 机器编号 */}
                          <TableCell className="font-medium">
                            <span className="block max-w-[140px] truncate">
                              {run.machineId}
                            </span>
                          </TableCell>
                          {/* 固件版本 */}
                          <TableCell>
                            <span className="block max-w-[100px] truncate text-muted-foreground">
                              {run.firmwareVersion || '—'}
                            </span>
                          </TableCell>
                          {/* 备注 */}
                          <TableCell>
                            <span className="block max-w-[160px] truncate text-muted-foreground">
                              {run.remark || '—'}
                            </span>
                          </TableCell>
                          {/* 状态 */}
                          <TableCell>
                            <StatusBadge status={run.status} />
                          </TableCell>
                          {/* 终止原因：手动中止展示原因，正常完成留空（不显示占位符） */}
                          <TableCell>
                            <span className="block max-w-[140px] truncate text-muted-foreground">
                              {getAbortReason(run)}
                            </span>
                          </TableCell>
                          {/* 清洁模式 */}
                          <TableCell>
                            <span className="block max-w-[100px] truncate text-muted-foreground">
                              {run.cleanMode || '—'}
                            </span>
                          </TableCell>
                          {/* 泳池 */}
                          <TableCell className="whitespace-nowrap tabular-nums">
                            <span className="block max-w-[120px] truncate">
                              {run.poolName ||
                                (run.poolId != null ? `${run.poolId} 号` : '—')}
                            </span>
                          </TableCell>
                          {/* 尘盒类型：本次跑机实际使用的尘盒类型 */}
                          <TableCell>
                            <span className="block max-w-[100px] truncate text-muted-foreground">
                              {run.dustbinType || '—'}
                            </span>
                          </TableCell>
                          {/* 清洗：跑机前尘盒清洗情况 */}
                          <TableCell
                            className={cn(
                              'whitespace-nowrap',
                              run.dustbinClean === '未清洗'
                                ? 'text-warning'
                                : 'text-muted-foreground'
                            )}
                          >
                            {run.dustbinClean || '—'}
                          </TableCell>
                          {/* 开始时间 */}
                          <TableCell className="whitespace-nowrap tabular-nums">
                            {fmtDateTime(run.startedAt)}
                          </TableCell>
                          {/* 结束时间 */}
                          <TableCell className="whitespace-nowrap tabular-nums">
                            {fmtDateTime(run.endedAt)}
                          </TableCell>
                          {/* 计划时长（分钟，MAX 模式不限时长） */}
                          <TableCell className="text-right tabular-nums">
                            {run.unlimited ? (
                              <span className="font-semibold text-[hsl(36_80%_35%)]">
                                MAX
                              </span>
                            ) : (
                              run.plannedMinutes
                            )}
                          </TableCell>
                          {/* 实际时长（已结束记录只依赖 endedAt，now 传 0 即可） */}
                          <TableCell className="text-right tabular-nums">
                            {fmtDuration(calcElapsedMs(run, 0))}
                          </TableCell>
                          {/* 测试人员 */}
                          <TableCell>
                            <span className="block max-w-[100px] truncate text-muted-foreground">
                              {run.tester || '—'}
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-8"
                                aria-label={`编辑机器 ${run.machineId} 的记录`}
                                onClick={() => openRemark(run)}
                              >
                                <Pencil className="size-4" />
                              </Button>
                              <Dialog>
                                <DialogTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-8"
                                    aria-label={`删除机器 ${run.machineId} 的记录`}
                                  >
                                    <Trash2 className="size-4 text-destructive" />
                                  </Button>
                                </DialogTrigger>
                                <DialogContent>
                                  <DialogHeader>
                                    <DialogTitle>删除跑机记录</DialogTitle>
                                    <DialogDescription>
                                      确定删除机器「{run.machineId}」
                                      {fmtDateTime(run.startedAt)}
                                      开始的跑机记录吗？此操作不可撤销。
                                    </DialogDescription>
                                  </DialogHeader>
                                  <DialogFooter>
                                    <DialogClose asChild>
                                      <Button variant="outline">取消</Button>
                                    </DialogClose>
                                    <DialogClose asChild>
                                      <Button
                                        variant="destructive"
                                        onClick={() => onDelete(run.id)}
                                      >
                                        删除
                                      </Button>
                                    </DialogClose>
                                  </DialogFooter>
                                </DialogContent>
                              </Dialog>
                            </div>
                          </TableCell>
                        </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          {/* 分页：每页 10 条，支持上一页/下一页/页码跳转 */}
          {runs.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
              <span className="text-xs text-muted-foreground">
                共 {runs.length} 条 · 每页 {PAGE_SIZE} 条 · 第{' '}
                {currentPage} / {totalPages} 页
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  <ChevronLeft className="size-4" /> 上一页
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage(currentPage + 1)}
                >
                  下一页 <ChevronRight className="size-4" />
                </Button>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    min={1}
                    max={totalPages}
                    value={jumpText}
                    onChange={(e) => setJumpText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        jumpToPage();
                      }
                    }}
                    aria-label="跳转页码"
                    className="h-8 w-16 text-center"
                    placeholder="页码"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    className="h-8"
                    onClick={jumpToPage}
                  >
                    跳转
                  </Button>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 批量删除确认 */}
      <Dialog
        open={batchOpen}
        onOpenChange={(open) => {
          if (!open) setBatchOpen(false);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>批量删除跑机记录</DialogTitle>
            <DialogDescription>
              确定删除已勾选的 {selected.size}{' '}
              条跑机记录吗？删除后不计入数据统计，此操作不可撤销。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBatchOpen(false)}>
              取消
            </Button>
            <Button variant="destructive" onClick={confirmBatchDelete}>
              删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 补充/修改备注（终止记录可同时修改终止原因） */}
      <Dialog
        open={remarkRun != null}
        onOpenChange={(open) => {
          if (!open) {
            setRemarkRun(null);
            setRemarkText('');
            setReasonText('');
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑跑机记录</DialogTitle>
            <DialogDescription>
              机器「{remarkRun?.machineId}」
              {remarkRun ? fmtDateTime(remarkRun.startedAt) : ''} 开始的跑机记录
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="history-remark">备注内容</Label>
            <Textarea
              id="history-remark"
              value={remarkText}
              onChange={(e) => setRemarkText(e.target.value)}
              placeholder="填写备注信息，保存后覆盖原备注"
              rows={3}
            />
          </div>
          {/* 仅终止状态可编辑终止原因；已完成记录不展示该字段 */}
          {remarkRun?.status === 'aborted' && (
            <div className="space-y-2">
              <Label htmlFor="history-reason">终止原因（必填）</Label>
              <Textarea
                id="history-reason"
                value={reasonText}
                onChange={(e) => setReasonText(e.target.value)}
                placeholder="填写终止原因，保存后覆盖原终止原因"
                rows={2}
              />
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setRemarkRun(null);
                setRemarkText('');
                setReasonText('');
              }}
            >
              取消
            </Button>
            <Button
              onClick={() => {
                if (!remarkText.trim()) {
                  toast.error('请填写备注内容');
                  return;
                }
                if (remarkRun?.status === 'aborted' && !reasonText.trim()) {
                  toast.error('请填写终止原因');
                  return;
                }
                saveRemark();
              }}
            >
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export default memo(HistorySection);
