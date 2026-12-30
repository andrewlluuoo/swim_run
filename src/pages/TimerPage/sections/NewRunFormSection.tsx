import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { ClipboardList, Play, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DUSTBIN_CLEAN_OPTIONS,
  DUSTBIN_TYPE_OPTIONS,
  MACHINE_STAGES,
  POOL_COUNT,
} from '@/lib/run-storage';
import {
  groupMachinesByStage,
  nonArchivedMachines,
  type IMachineInfo,
} from '@/lib/machine-registry';
import { cn } from '@/lib/utils';

const QUICK_MINUTES = [30, 60, 120];

/** 泳池下拉的「自定义」选项值 */
const POOL_CUSTOM = '__custom_pool__';

export interface NewRunFields {
  machineId: string;
  tester: string;
  plannedMinutes: number;
  remark: string;
  firmwareVersion: string;
  /** 预设泳池号，自定义泳池时为 null */
  poolId: number | null;
  /** 自定义泳池名称 */
  poolName: string;
  /** 尘盒清洗情况：已清洗 / 未清洗 / 较干净未清洗，空串表示未填写 */
  dustbinClean: string;
  /** 尘盒类型：标准尘盒 / 加密尘盒，空串表示未填写 */
  dustbinType: string;
  stage: string;
  cleanMode: string;
  /** MAX 模式：不限时长，运行至没电为止 */
  unlimited: boolean;
}

interface NewRunFormSectionProps {
  onStart: (fields: NewRunFields) => void;
  /** 正在测试中（进行中/已暂停）的机器编号列表，用于防重复发起 */
  activeMachineIds: string[];
  /** 已登记机器列表（来自项目云端同步） */
  machines: IMachineInfo[];
  /** 当前项目配置的清洁模式选项（项目级配置，同项目所有机器一致） */
  cleanModes: string[];
}

/** 紧凑版字段标签 */
function FieldLabel({
  htmlFor,
  children,
}: {
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <Label htmlFor={htmlFor} className="text-xs">
      {children}
    </Label>
  );
}

export default function NewRunFormSection({
  onStart,
  activeMachineIds,
  machines,
  cleanModes,
}: NewRunFormSectionProps) {
  const [tester, setTester] = useState('');
  const [minutes, setMinutes] = useState('60');
  /** MAX 模式：不限时长，运行至没电，不显示剩余时间 */
  const [maxMode, setMaxMode] = useState(false);
  const [remark, setRemark] = useState('');
  const [firmwareVersion, setFirmwareVersion] = useState('');
  const [poolValue, setPoolValue] = useState<string>('1');
  const [customPool, setCustomPool] = useState('');
  const [dustbinClean, setDustbinClean] = useState<string>(
    '较干净未清洗'
  );
  const [dustbinType, setDustbinType] = useState<string>('标准尘盒');
  const [stage, setStage] = useState<string>(MACHINE_STAGES[0]);
  const [cleanModeValue, setCleanModeValue] = useState('');
  /** 当前选中的已登记机器 id，none 表示尚未选择 */
  const [machineValue, setMachineValue] = useState('none');

  /** 已登记机器（未归档）：归档机器不参与发起跑机 */
  const selectableMachines = useMemo(
    () => nonArchivedMachines(machines),
    [machines]
  );

  /** 选中的机器 */
  const selectedMachine = useMemo(
    () => selectableMachines.find((m) => m.id === machineValue),
    [selectableMachines, machineValue]
  );

  /** 已登记机器列表按阶段分组排列，便于快速定位机器（机型由所在项目隐含决定） */
  const machineGroups = useMemo(
    () => groupMachinesByStage(selectableMachines),
    [selectableMachines]
  );

  /** 清洁模式选项：项目级配置，同项目所有机器一致（在项目管理中维护） */
  const modeOptions = useMemo(() => cleanModes, [cleanModes]);

  /** 选择已登记机器后自动填充对应信息，字段仍可手动修改；若该机器正在测试中则提示 */
  const handleSelectMachine = (id: string) => {
    setMachineValue(id);
    const machine = selectableMachines.find((m) => m.id === id);
    if (!machine) return;
    if (activeMachineIds.includes(machine.machineId.trim())) {
      toast.info(`机器 ${machine.machineId} 正在测试中，无法重复发起跑机`);
    }
    if (machine.stage) setStage(machine.stage);
    if (machine.tester) setTester(machine.tester);
    if (machine.firmwareVersion) setFirmwareVersion(machine.firmwareVersion);
    if (machine.dustbinType) setDustbinType(machine.dustbinType);
    // 清洁模式为项目级配置：已选模式仍有效则保留，否则默认选项目配置的第一个
    setCleanModeValue((prev) =>
      modeOptions.includes(prev) ? prev : (modeOptions[0] ?? '')
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const plannedMinutes = Number(minutes);
    // 机器编号由所选已登记机器隐含决定，不再单独填写
    const machineId = selectedMachine?.machineId.trim() ?? '';
    if (!machineId) {
      toast.error('请先选择已登记机器');
      return;
    }
    if (activeMachineIds.includes(machineId)) {
      toast.error(`机器 ${machineId} 已在测试中，同一机器无法重复发起跑机`);
      return;
    }
    if (!firmwareVersion.trim()) {
      toast.error('请填写固件版本');
      return;
    }
    if (!maxMode &&
      (!Number.isFinite(plannedMinutes) || plannedMinutes <= 0)
    ) {
      toast.error('计划时长需大于 0 分钟');
      return;
    }
    const poolIsCustom = poolValue === POOL_CUSTOM;
    const poolName = customPool.trim();
    if (poolIsCustom && !poolName) {
      toast.error('请填写自定义泳池名称');
      return;
    }
    if (modeOptions.length > 0 && !cleanModeValue) {
      toast.error('请选择清洁模式');
      return;
    }
    onStart({
      machineId,
      tester: tester.trim(),
      plannedMinutes: maxMode ? 0 : plannedMinutes,
      remark: remark.trim(),
      firmwareVersion: firmwareVersion.trim(),
      poolId: poolIsCustom ? null : Number(poolValue),
      poolName: poolIsCustom ? poolName : '',
      dustbinClean: dustbinClean === '未填写' ? '' : dustbinClean,
      dustbinType: dustbinType === '未填写' ? '' : dustbinType,
      stage,
      cleanMode: cleanModeValue,
      unlimited: maxMode,
    });
    toast.success(
      maxMode
        ? `机器 ${machineId} 已开始跑机（MAX 模式，不限时长）`
        : `机器 ${machineId} 已开始跑机`
    );
    // 连续测试同一批机器时，版本 / 人员保留，减少重复输入
    setMachineValue('none');
    setCleanModeValue('');
    setMinutes('60');
    setMaxMode(false);
    setRemark('');
    setDustbinClean('较干净未清洗');
    setDustbinType('标准尘盒');
  };

  return (
    <section className="min-w-0">
      <Card className="border-border/70 shadow-sm">
        <CardHeader className="pb-3">
          <p className="eyebrow">New Run</p>
          <CardTitle className="mt-1 font-display text-lg font-semibold tracking-tight">
            发起跑机测试
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              带 <span className="text-destructive">*</span> 为必填
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {/* 上方分组：机器信息（选择登记机器自动填充） */}
            <div className="space-y-2.5 rounded-lg border border-border/70 bg-muted/35 px-3 py-3">
              <div className="flex items-center gap-2 text-xs font-medium">
                <span className="flex size-5 shrink-0 items-center justify-center rounded bg-primary/10 text-primary">
                  <Wrench className="size-3" />
                </span>
                机器信息
                <span className="text-[11px] font-normal text-muted-foreground">
                  选择已登记机器自动填充
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {selectableMachines.length > 0 ? (
                  <div className="col-span-2 space-y-1">
                    <FieldLabel htmlFor="machineSelect">选择已登记机器</FieldLabel>
                    <Select
                      value={machineValue}
                      onValueChange={handleSelectMachine}
                    >
                      <SelectTrigger
                        id="machineSelect"
                        className="h-8 w-full"
                      >
                        <SelectValue placeholder="选择机器后自动填充信息" />
                      </SelectTrigger>
                      <SelectContent>
                        {machineGroups.map((g) => (
                          <SelectGroup key={g.stage}>
                            <SelectLabel className="text-xs text-muted-foreground">
                              {g.stage}（{g.items.length} 台）
                            </SelectLabel>
                            {g.items.map((m) => {
                              const busy = activeMachineIds.includes(
                                m.machineId.trim()
                              );
                              return (
                                <SelectItem
                                  key={m.id}
                                  value={m.id}
                                  disabled={busy}
                                >
                                  <span className="flex items-center gap-1.5">
                                    {busy && (
                                      <span
                                        className="size-1.5 shrink-0 rounded-full bg-[hsl(350_65%_48%)]"
                                        aria-label="测试中"
                                      />
                                    )}
                                    {m.machineId}
                                    {busy && (
                                      <span className="text-xs text-muted-foreground">
                                        测试中
                                      </span>
                                    )}
                                  </span>
                                </SelectItem>
                              );
                            })}
                          </SelectGroup>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : (
                  <div className="col-span-2 flex items-center justify-between gap-2 rounded-md border border-dashed px-3 py-2">
                    <span className="text-xs text-muted-foreground">
                      暂无已登记机器，请先登记后再发起跑机
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 shrink-0"
                      asChild
                    >
                      <NavLink to="/machines">去登记</NavLink>
                    </Button>
                  </div>
                )}
                <div className="space-y-1">
                  <FieldLabel htmlFor="stage">
                    机器阶段 <span className="text-destructive">*</span>
                  </FieldLabel>
                  <Select value={stage} onValueChange={setStage}>
                    <SelectTrigger id="stage" className="h-8 w-full">
                      <SelectValue placeholder="选择阶段" />
                    </SelectTrigger>
                    <SelectContent>
                      {MACHINE_STAGES.map((s) => (
                        <SelectItem key={s} value={s}>
                          {s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <FieldLabel htmlFor="firmwareVersion">
                    固件版本 <span className="text-destructive">*</span>
                  </FieldLabel>
                  <Input
                    id="firmwareVersion"
                    className="h-8"
                    value={firmwareVersion}
                    onChange={(e) => setFirmwareVersion(e.target.value)}
                    placeholder="如 v1.2.3"
                  />
                </div>
                <div className="space-y-1">
                  <FieldLabel htmlFor="tester">测试人员</FieldLabel>
                  <Input
                    id="tester"
                    className="h-8"
                    value={tester}
                    onChange={(e) => setTester(e.target.value)}
                    placeholder="你的名字"
                  />
                </div>
                <div className="space-y-1">
                  <FieldLabel htmlFor="dustbinType">尘盒类型</FieldLabel>
                  <Select value={dustbinType} onValueChange={setDustbinType}>
                    <SelectTrigger id="dustbinType" className="h-8 w-full">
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
              </div>
            </div>

            {/* 下方分组：测试信息（每次跑机需要填写） */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-medium">
                <span className="flex size-5 shrink-0 items-center justify-center rounded bg-primary/10 text-primary">
                  <ClipboardList className="size-3" />
                </span>
                测试信息
                <span className="text-[11px] font-normal text-muted-foreground">
                  每次跑机需要填写
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="col-span-2 space-y-1">
                  <FieldLabel htmlFor="poolValue">跑机泳池</FieldLabel>
                  <Select value={poolValue} onValueChange={setPoolValue}>
                    <SelectTrigger id="poolValue" className="h-8 w-full">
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
                  {poolValue === POOL_CUSTOM && (
                    <Input
                      className="h-8"
                      value={customPool}
                      onChange={(e) => setCustomPool(e.target.value)}
                      placeholder="填写自定义泳池名称，如：室外大池 A"
                    />
                  )}
                </div>
                <div className="space-y-1">
                  <FieldLabel htmlFor="cleanModeValue">清洁模式</FieldLabel>
                  <Select
                    value={cleanModeValue}
                    onValueChange={setCleanModeValue}
                    disabled={modeOptions.length === 0}
                  >
                    <SelectTrigger id="cleanModeValue" className="h-8 w-full">
                      <SelectValue
                        placeholder={
                          selectedMachine
                            ? '该机器未登记清洁模式'
                            : '请先在上方选择机器'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {modeOptions.map((m) => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <FieldLabel htmlFor="dustbinClean">跑机前尘盒清洗</FieldLabel>
                  <Select value={dustbinClean} onValueChange={setDustbinClean}>
                    <SelectTrigger id="dustbinClean" className="h-8 w-full">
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
                <div className="col-span-2 space-y-1">
                  <FieldLabel htmlFor="minutes">
                    计划跑机时长（分钟）{' '}
                    <span className="text-destructive">*</span>
                  </FieldLabel>
                  <div className="flex items-center gap-2">
                    <Input
                      id="minutes"
                      type="number"
                      min={1}
                      className="h-8"
                      value={minutes}
                      disabled={maxMode}
                      onChange={(e) => {
                        setMinutes(e.target.value);
                        setMaxMode(false);
                      }}
                    />
                    {QUICK_MINUTES.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setMinutes(String(m));
                          setMaxMode(false);
                        }}
                        className={cn(
                          'shrink-0 rounded-md border px-2 py-1 text-xs transition-colors',
                          !maxMode && Number(minutes) === m
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground'
                        )}
                      >
                        {m}分
                      </button>
                    ))}
                    <button
                      type="button"
                      title="不限时长，在水中运行至没电为止"
                      onClick={() => setMaxMode(true)}
                      className={cn(
                        'shrink-0 rounded-md border px-2 py-1 text-xs font-semibold transition-colors',
                        maxMode
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground'
                      )}
                    >
                      MAX
                    </button>
                  </div>
                </div>
                <div className="col-span-2 space-y-1">
                  <FieldLabel htmlFor="remark">备注</FieldLabel>
                  <Input
                    id="remark"
                    className="h-8"
                    value={remark}
                    onChange={(e) => setRemark(e.target.value)}
                    placeholder="如：池底清扫 / 路径覆盖率测试"
                  />
                </div>
              </div>
            </div>
            <Button
              type="submit"
              className="h-11 w-full text-sm font-semibold shadow-sm"
            >
              <Play className="size-4" /> 开始跑机
            </Button>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
