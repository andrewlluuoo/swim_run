import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { NavLink } from 'react-router-dom';
import {
  Archive,
  ChevronDown,
  Copy,
  IdCard,
  Pencil,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  Undo2,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { RobotEmpty } from '@/components/branding/BrandArt';
import PageHeader from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
import {
  DUSTBIN_TYPE_OPTIONS,
  MACHINE_STAGES,
  loadCollapsedGroups,
  saveCollapsedGroups,
} from '@/lib/run-storage';
import {
  groupMachinesByStage,
  isStageArchived,
  nonArchivedMachines,
  type IMachineGroup,
  type IMachineInfo,
} from '@/lib/machine-registry';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { lookupDeviceId } from '@/lib/api-client';
import { useAppStore } from '@/store/AppStore';

/** 读取图片文件并压缩到最长边 maxDim，返回 PNG data URL */
function compressImage(file: File, maxDim = 600): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片解析失败'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('无法处理图片'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/** 「自定义阶段」在阶段下拉中的特殊值 */
const CUSTOM_STAGE_VALUE = '__custom__';

export default function MachinePage() {
  const {
    machines,
    currentProject,
    dataLoading,
    phoneInfo,
    savePhoneInfo,
    addMachines,
    updateMachine,
    updateMachines,
    removeMachines,
  } = useAppStore();
  /** 手机信息表单草稿（与登录用户 phoneInfo 保持同步） */
  const [phoneDraft, setPhoneDraft] = useState({
    iosPhoneModel: '',
    iosShellVersion: '',
    androidPhoneModel: '',
    androidShellVersion: '',
  });

  useEffect(() => {
    setPhoneDraft({
      iosPhoneModel: phoneInfo.iosPhoneModel ?? '',
      iosShellVersion: phoneInfo.iosShellVersion ?? '',
      androidPhoneModel: phoneInfo.androidPhoneModel ?? '',
      androidShellVersion: phoneInfo.androidShellVersion ?? '',
    });
  }, [phoneInfo]);
  /** 正在编辑的机器 id，null 表示新增登记 */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [machineId, setMachineId] = useState('');
  const [sn, setSn] = useState('');
  const [stage, setStage] = useState<string>(MACHINE_STAGES[0]);
  /** 自定义阶段文本（stage 选中「自定义阶段」时生效） */
  const [customStage, setCustomStage] = useState('');
  const [tester, setTester] = useState('');
  /** 固件版本（发起跑机时自动预填） */
  const [firmwareVersion, setFirmwareVersion] = useState('');
  /** 插件版本（可选，登记机器时填写） */
  const [pluginVersion, setPluginVersion] = useState('');
  /** 尘盒类型（可选，发起跑机时自动预填） */
  const [dustbinType, setDustbinType] = useState<string>('未填写');
  /** 固件版本一键更新：最新版本号 */
  const [batchVersion, setBatchVersion] = useState('');
  /** 固件版本一键更新：选中的机器阶段，'all' 表示全部阶段 */
  const [batchStage, setBatchStage] = useState('all');
  /** 待删除确认的机器 */
  const [deletingMachine, setDeletingMachine] = useState<IMachineInfo | null>(
    null
  );
  /** 正在获取 DeviceID 的机器 id（更新按钮 loading 态） */
  const [updatingDeviceIdId, setUpdatingDeviceIdId] = useState<string | null>(
    null
  );
  /** 一键更新全部机器 DeviceID 的进行中状态 */
  const [batchUpdatingDeviceId, setBatchUpdatingDeviceId] = useState(false);
  /** 查看/上传二维码的机器 id（null 表示弹窗关闭） */
  const [qrDialogId, setQrDialogId] = useState<string | null>(null);
  /** 二维码上传中 */
  const [qrUploading, setQrUploading] = useState(false);
  /** 二维码文件选择 input */
  const qrFileRef = useRef<HTMLInputElement>(null);

  const resetForm = () => {
    setEditingId(null);
    setMachineId('');
    setSn('');
    setStage(MACHINE_STAGES[0]);
    setCustomStage('');
    setTester('');
    setFirmwareVersion('');
    setPluginVersion('');
    setDustbinType('未填写');
  };

  /** 保存个人手机信息（空字段不落库，便于后续一键清空） */
  const handleSavePhoneInfo = (e: FormEvent) => {
    e.preventDefault();
    savePhoneInfo({
      iosPhoneModel: phoneDraft.iosPhoneModel.trim() || undefined,
      iosShellVersion: phoneDraft.iosShellVersion.trim() || undefined,
      androidPhoneModel: phoneDraft.androidPhoneModel.trim() || undefined,
      androidShellVersion: phoneDraft.androidShellVersion.trim() || undefined,
    });
    toast.success('手机信息已保存');
  };

  const startEdit = (machine: IMachineInfo) => {
    setEditingId(machine.id);
    setMachineId(machine.machineId);
    setSn(machine.sn ?? '');
    const isCustomStage =
      !!machine.stage &&
      !(MACHINE_STAGES as readonly string[]).includes(machine.stage);
    setStage(
      isCustomStage ? CUSTOM_STAGE_VALUE : machine.stage || MACHINE_STAGES[0]
    );
    setCustomStage(isCustomStage ? (machine.stage ?? '') : '');
    setTester(machine.tester ?? '');
    setFirmwareVersion(machine.firmwareVersion ?? '');
    setPluginVersion(machine.pluginVersion ?? '');
    setDustbinType(machine.dustbinType ?? '未填写');
    // 平滑滚动到登记/编辑表单卡片，方便直接修改
    regFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const id = machineId.trim();
    if (!id) {
      toast.error('请填写机器编号');
      return;
    }
    // 机器 SN 必填
    const snValue = sn.trim();
    if (!snValue) {
      toast.error('请填写机器 SN');
      return;
    }
    // 自定义阶段：选中时要求输入名称，否则按所选阶段
    const finalStage =
      stage === CUSTOM_STAGE_VALUE ? customStage.trim() : stage;
    if (stage === CUSTOM_STAGE_VALUE && !finalStage) {
      toast.error('请输入自定义阶段名称');
      return;
    }
    // 查重仅按机器 SN：同一项目内不允许重复登记同一 SN（跨项目由服务端全局兜底）
    if (machines.some((m) => m.sn?.trim() === snValue && m.id !== editingId)) {
      toast.error(`SN ${snValue} 已登记，请检查输入的 SN`);
      return;
    }
    const common = {
      machineId: id,
      sn: snValue,
      stage: finalStage,
      tester: tester.trim(),
      firmwareVersion: firmwareVersion.trim() || undefined,
      pluginVersion: pluginVersion.trim() || undefined,
      dustbinType: dustbinType === '未填写' ? undefined : dustbinType,
    };
    if (editingId) {
      updateMachine(editingId, common);
      toast.success(`机器 ${id} 的登记信息已更新`);
    } else {
      addMachines([
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          createdAt: Date.now(),
          ...common,
        },
      ]);
      toast.success(`机器 ${id} 登记成功，发起跑机时选择即可自动填充`);
    }
    resetForm();
  };

  const confirmDelete = () => {
    if (!deletingMachine) return;
    removeMachines([deletingMachine.id]);
    if (editingId === deletingMachine.id) resetForm();
    toast.success(`机器 ${deletingMachine.machineId} 已删除登记`);
    setDeletingMachine(null);
  };

  /** 复制文本到剪贴板：优先 navigator.clipboard，非安全上下文（内网 http）回退 execCommand */
  const copyToClipboard = async (text: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return;
      }
    } catch {
      // 继续走 fallback
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  };

  /** 复制单台机器的登记信息（阶段/编号/手机型号/固件/插件/外壳版本/Devices ID） */
  const handleCopyMachine = async (m: IMachineInfo) => {
    const phoneModel = [phoneInfo.iosPhoneModel, phoneInfo.androidPhoneModel]
      .filter((v) => v?.trim())
      .join(' / ');
    const shellVersion = [phoneInfo.iosShellVersion, phoneInfo.androidShellVersion]
      .filter((v) => v?.trim())
      .join('/');
    const text = [
      `机器阶段：${m.stage || '未填写'}`,
      `机器编号：${m.machineId}`,
      `手机型号：${phoneModel || '未填写'}`,
      `固件版本：${m.firmwareVersion || '未填写'}`,
      `插件版本：${m.pluginVersion || '未填写'}`,
      `外壳版本：${shellVersion || '未填写'}`,
      `Devices ID:${m.deviceId || '未更新'}`,
    ].join('\n');
    try {
      await copyToClipboard(text);
      toast.success(`已复制机器 ${m.machineId} 的登记信息`);
    } catch {
      toast.error('复制失败，请手动复制');
    }
  };

  /** 按机器 SN 从外部平台获取 DeviceID，回填到机器登记信息 */
  const handleUpdateDeviceId = async (m: IMachineInfo) => {
    if (!m.sn?.trim()) {
      toast.error('该机器未登记 SN，请先编辑补充机器 SN');
      return;
    }
    setUpdatingDeviceIdId(m.id);
    try {
      const { deviceId, fwVersion, pluginVersion } = await lookupDeviceId(
        m.sn.trim()
      );
      if (!deviceId) {
        toast.error('未查询到该 SN 对应的 DeviceID，请确认 SN 是否正确');
        return;
      }
      const changes: Partial<IMachineInfo> = { deviceId };
      if (fwVersion) changes.firmwareVersion = fwVersion;
      if (pluginVersion) changes.pluginVersion = pluginVersion;
      updateMachine(m.id, changes);
      toast.success(`机器 ${m.machineId} 的 DeviceID / 插件版本已更新`);
    } catch (error) {
      toast.error(
        `DeviceID 更新失败：${error instanceof Error ? error.message : String(error)}`
      );
    } finally {
      setUpdatingDeviceIdId(null);
    }
  };

  /** 一键更新全部已登记机器的 DeviceID：逐台按 SN 查询，成功回填，失败汇总提示 */
  const handleBatchUpdateDeviceId = async () => {
    const targets = nonArchivedMachines(machines).filter((m) => m.sn?.trim());
    if (targets.length === 0) {
      toast.error('没有已登记机器 SN，无法更新 DeviceID');
      return;
    }
    setBatchUpdatingDeviceId(true);
    try {
      const patches: { id: string; changes: Partial<IMachineInfo> }[] = [];
      const failed: string[] = [];
      for (const m of targets) {
        try {
          const { deviceId, fwVersion, pluginVersion } = await lookupDeviceId(
            m.sn!.trim()
          );
          if (!deviceId) {
            failed.push(m.machineId);
            continue;
          }
          const changes: Partial<IMachineInfo> = { deviceId };
          if (fwVersion) changes.firmwareVersion = fwVersion;
          if (pluginVersion) changes.pluginVersion = pluginVersion;
          patches.push({ id: m.id, changes });
        } catch {
          failed.push(m.machineId);
        }
      }
      if (patches.length > 0) updateMachines(patches);
      if (failed.length === 0) {
        toast.success(`已更新全部 ${patches.length} 台机器的 DeviceID / 插件版本`);
      } else if (patches.length > 0) {
        toast.warning(
          `已更新 ${patches.length} 台，${failed.length} 台失败：${failed.join('、')}`
        );
      } else {
        toast.error(`全部更新失败，请确认机器 SN 是否正确`);
      }
    } finally {
      setBatchUpdatingDeviceId(false);
    }
  };

  /** 一键复制全部已登记机器的 DeviceID（仅 DeviceID 值，逗号分隔） */
  const handleBatchCopyDeviceId = async () => {
    const deviceIds = nonArchivedMachines(machines)
      .filter((m) => m.deviceId?.trim())
      .map((m) => m.deviceId!.trim());
    if (deviceIds.length === 0) {
      toast.error('暂无已更新的 DeviceID，请先更新');
      return;
    }
    try {
      await copyToClipboard(deviceIds.join(','));
      toast.success(`已复制 ${deviceIds.length} 台机器的 DeviceID`);
    } catch {
      toast.error('复制失败，请手动复制');
    }
  };

  /** 二维码弹窗对应的机器（实时取最新，上传后立即反映） */
  const qrMachine = useMemo(
    () => machines.find((m) => m.id === qrDialogId) ?? null,
    [machines, qrDialogId]
  );

  /** 上传机器二维码：读取 → 压缩 → 回填到机器登记 */
  const handleQrFile = async (machineId: string, file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件');
      return;
    }
    setQrUploading(true);
    try {
      const qrCode = await compressImage(file);
      updateMachine(machineId, { qrCode });
      toast.success('机器二维码已上传');
    } catch (error) {
      toast.error(
        `二维码上传失败：${error instanceof Error ? error.message : String(error)}`
      );
    } finally {
      setQrUploading(false);
    }
  };

  /** 文件选择回调（选中后清空 input 以便重复选择同一文件） */
  const onQrFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && qrDialogId) handleQrFile(qrDialogId, file);
    e.target.value = '';
  };

  /** 编辑表单卡片引用，点击编辑时滚动定位到该卡片 */
  const regFormRef = useRef<HTMLDivElement>(null);

  /** 固件筛选结果分页：每页 5 条 */
  const [batchPage, setBatchPage] = useState(1);
  const BATCH_PAGE_SIZE = 5;

  /** 已登记机器按机器阶段分组排列 */
  const machineGroups = useMemo(
    () => groupMachinesByStage(machines),
    [machines]
  );

  /** 已收起的分组 key（model::stage），持久化保存，返回后再进入仍记忆上次状态 */
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>(() =>
    loadCollapsedGroups()
  );
  const toggleGroup = (stage: string) => {
    const key = stage;
    setCollapsedGroups((prev) => {
      const next = prev.includes(key)
        ? prev.filter((k) => k !== key)
        : [...prev, key];
      saveCollapsedGroups(next);
      return next;
    });
  };

  /** 归档/取消归档整个阶段：该阶段下全部机器统一置灰，批量 DeviceID 与发起跑机不再包含 */
  const handleArchiveStage = (group: IMachineGroup) => {
    const archived = isStageArchived(group.items);
    updateMachines(
      group.items.map((m) => ({ id: m.id, changes: { archived: !archived } }))
    );
    toast.success(
      archived
        ? `已取消归档「${group.stage}」阶段（${group.items.length} 台机器）`
        : `已归档「${group.stage}」阶段（${group.items.length} 台机器）`
    );
  };

  /** 可选阶段：从已登记机器中提取，按 T0→MP 的固定顺序排列 */
  const stageOptions = useMemo(
    () =>
      [...new Set(machines.map((m) => m.stage).filter(Boolean))].sort(
        (a, b) =>
          MACHINE_STAGES.indexOf(a as (typeof MACHINE_STAGES)[number]) -
          MACHINE_STAGES.indexOf(b as (typeof MACHINE_STAGES)[number])
      ),
    [machines]
  );
  /** 当前生效的筛选阶段（不在选项中时自动回退到全部） */
  const effectiveBatchStage = stageOptions.includes(batchStage)
    ? batchStage
    : 'all';
  /** 筛选条件下的机器列表 */
  const batchMachines = useMemo(
    () =>
      machines.filter(
        (m) => effectiveBatchStage === 'all' || m.stage === effectiveBatchStage
      ),
    [machines, effectiveBatchStage]
  );

  /** 筛选结果分页：总页数、当前页（越界自动回退）、当前页数据 */
  const batchTotalPages = Math.max(
    1,
    Math.ceil(batchMachines.length / BATCH_PAGE_SIZE)
  );
  const batchCurrentPage = Math.min(batchPage, batchTotalPages);
  const pagedBatchMachines = batchMachines.slice(
    (batchCurrentPage - 1) * BATCH_PAGE_SIZE,
    batchCurrentPage * BATCH_PAGE_SIZE
  );
  /** 切换筛选条件时回到第一页 */
  const changeBatchFilter = (
    setter: (v: string) => void,
    value: string
  ) => {
    setter(value);
    setBatchPage(1);
  };

  /** 按阶段筛选一键更新固件版本 */
  const handleBatchUpdate = () => {
    const version = batchVersion.trim();
    if (!version) {
      toast.error('请填写最新固件版本号');
      return;
    }
    if (batchMachines.length === 0) {
      toast.error('当前筛选条件下没有可更新的机器');
      return;
    }
    const idSet = new Set(batchMachines.map((m) => m.id));
    updateMachines(
      machines
        .filter((m) => idSet.has(m.id))
        .map((m) => ({ id: m.id, changes: { firmwareVersion: version } }))
    );
    const scope =
      effectiveBatchStage === 'all'
        ? '全部机器'
        : `「${effectiveBatchStage}」阶段`;
    toast.success(`已更新${scope}共 ${batchMachines.length} 台机器的固件版本为 ${version}`);
    setBatchVersion('');
  };

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-6xl space-y-7 px-4 py-6 md:px-6 md:py-8">
        <PageHeader
          eyebrow="Fleet Registry · 机器名单"
          title="机器登记"
          project={currentProject}
          description="登记机器编号、阶段、清洁模式和所属测试人员，发起跑机时选择即可自动填充（项目内成员共享机器名单）"
          actions={
            <Button variant="outline" asChild>
              <NavLink to="/">
                <Undo2 className="size-4" /> 返回计时页
              </NavLink>
            </Button>
          }
        />

        {/* 手机信息（个人，仅本人可见，不随项目变化） */}
        <Card>
          <CardHeader>
            <CardTitle className="font-bold">手机信息</CardTitle>
            <CardDescription>
              登记当前使用的手机型号与外壳版本，仅本人可见，不随项目变化
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSavePhoneInfo} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="phone-ios-model">IOS 手机型号</Label>
                  <Input
                    id="phone-ios-model"
                    value={phoneDraft.iosPhoneModel}
                    onChange={(e) =>
                      setPhoneDraft((d) => ({ ...d, iosPhoneModel: e.target.value }))
                    }
                    placeholder="如 iPhone 15 Pro"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phone-ios-shell">IOS 外壳版本</Label>
                  <Input
                    id="phone-ios-shell"
                    value={phoneDraft.iosShellVersion}
                    onChange={(e) =>
                      setPhoneDraft((d) => ({ ...d, iosShellVersion: e.target.value }))
                    }
                    placeholder="如 1.2.3"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phone-android-model">Android 手机型号</Label>
                  <Input
                    id="phone-android-model"
                    value={phoneDraft.androidPhoneModel}
                    onChange={(e) =>
                      setPhoneDraft((d) => ({ ...d, androidPhoneModel: e.target.value }))
                    }
                    placeholder="如 小米 14"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phone-android-shell">Android 外壳版本</Label>
                  <Input
                    id="phone-android-shell"
                    value={phoneDraft.androidShellVersion}
                    onChange={(e) =>
                      setPhoneDraft((d) => ({ ...d, androidShellVersion: e.target.value }))
                    }
                    placeholder="如 1.2.3"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <Button type="submit">
                  <Smartphone className="size-4" /> 保存手机信息
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* 已登记机器列表（置顶展示） */}
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
            <div className="space-y-1.5">
              <CardTitle className="font-bold">已登记机器</CardTitle>
              <CardDescription>
                共 {machines.length} 台机器，编辑后立即生效，发起跑机时自动填充最新信息
              </CardDescription>
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={batchUpdatingDeviceId || machines.length === 0}
                onClick={handleBatchUpdateDeviceId}
              >
                {batchUpdatingDeviceId ? (
                  <RefreshCw className="size-4 animate-spin" />
                ) : (
                  <IdCard className="size-4" />
                )}
                一键更新 DeviceID
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={machines.length === 0}
                onClick={handleBatchCopyDeviceId}
              >
                <Copy className="size-4" /> 一键复制 DeviceID
              </Button>
            </div>
          </CardHeader>
          {dataLoading ? (
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              正在加载项目机器数据，请稍候…
            </CardContent>
          ) : machines.length === 0 ? (
            <CardContent className="flex flex-col items-center justify-center gap-2 py-14 text-center">
              <Wrench className="size-10 text-muted-foreground/40" />
              <p className="font-medium">暂未登记机器</p>
              <p className="text-sm text-muted-foreground">
                在下方表单登记机器，后续发起跑机即可免重复输入
              </p>
            </CardContent>
          ) : (
            <CardContent className="space-y-5">
              {machineGroups.map((g) => {
                const groupKey = g.stage;
                const collapsed = collapsedGroups.includes(groupKey);
                return (
                <div key={groupKey} className="space-y-2">
                  <div className="flex w-full items-center gap-2 rounded-md border-b pb-1.5">
                    <button
                      type="button"
                      aria-expanded={!collapsed}
                      onClick={() => toggleGroup(g.stage)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronDown
                        className={`size-4 shrink-0 text-muted-foreground transition-transform ${
                          collapsed ? '-rotate-90' : ''
                        }`}
                      />
                      <Badge
                        variant="outline"
                        className="shrink-0 px-1.5 text-xs"
                      >
                        {g.stage}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {g.items.length} 台
                        {collapsed ? '（已收起，点击展开）' : ''}
                      </span>
                    </button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 shrink-0"
                      onClick={() => handleArchiveStage(g)}
                    >
                      <Archive className="size-3.5" />{' '}
                      {isStageArchived(g.items) ? '取消归档' : '归档'}
                    </Button>
                  </div>
                  {!collapsed && (
                  <div className="flex flex-wrap gap-3">
                    {g.items.map((m) => (
                      <div
                        key={m.id}
                        className={`flex w-full flex-col gap-2 rounded-lg border p-3 transition-colors sm:w-[calc(50%-6px)] xl:w-[calc(25%-9px)] ${
                          m.archived
                            ? 'bg-muted/40 opacity-55 hover:bg-muted/40'
                            : 'bg-card hover:border-primary/40 hover:bg-accent/30'
                        }`}
                      >
                        <div className="flex min-w-0 items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() => setQrDialogId(m.id)}
                                  className="max-w-full truncate rounded-sm text-left text-sm font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {m.machineId}
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>点击查看机器二维码</TooltipContent>
                            </Tooltip>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              <Badge
                                variant="outline"
                                className="shrink-0 px-1.5 text-xs"
                              >
                                {m.stage}
                              </Badge>
                              {m.archived && (
                                <Badge
                                  variant="outline"
                                  className="shrink-0 px-1.5 text-xs text-muted-foreground"
                                >
                                  已归档
                                </Badge>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 gap-1">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-7"
                                  aria-label={`更新机器 ${m.machineId} 的 DeviceID`}
                                  disabled={updatingDeviceIdId === m.id}
                                  onClick={() => handleUpdateDeviceId(m)}
                                >
                                  {updatingDeviceIdId === m.id ? (
                                    <RefreshCw className="size-3.5 animate-spin" />
                                  ) : (
                                    <IdCard className="size-3.5" />
                                  )}
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>按 SN 更新 DeviceID</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-7"
                                  aria-label={`复制机器 ${m.machineId} 的登记信息`}
                                  onClick={() => handleCopyMachine(m)}
                                >
                                  <Copy className="size-3.5" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>建议先更新deviceid后再复制</TooltipContent>
                            </Tooltip>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-7"
                              aria-label={`编辑机器 ${m.machineId}`}
                              onClick={() => startEdit(m)}
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-7"
                              aria-label={`删除机器 ${m.machineId} 的登记`}
                              onClick={() => setDeletingMachine(m)}
                            >
                              <Trash2 className="size-3.5 text-destructive" />
                            </Button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                          <span className="whitespace-nowrap">
                            DeviceID {m.deviceId || '未更新'}
                          </span>
                          <span className="whitespace-nowrap">
                            固件 {m.firmwareVersion || '—'}
                          </span>
                          <span className="whitespace-nowrap">
                            {m.dustbinType || '—'}
                          </span>
                          {m.tester && (
                            <span className="truncate">{m.tester}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  )}
                </div>
                );
              })}
            </CardContent>
          )}
        </Card>

        {/* 登记新机器 + 固件版本一键更新：左右并排 */}
        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-2">
        {/* 登记表单 */}
        <Card ref={regFormRef} className="scroll-mt-6">
          <CardHeader>
            <CardTitle className="font-bold">
              {editingId ? '编辑机器信息' : '登记新机器'}
            </CardTitle>
            <CardDescription>
              带必填标记 <span className="text-destructive">*</span>{' '}
              的字段不可为空，登记后可随时编辑
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="reg-sn">
                    机器 SN <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="reg-sn"
                    value={sn}
                    onChange={(e) => setSn(e.target.value)}
                    placeholder="如 SN2024-0001"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-stage">
                    机器阶段 <span className="text-destructive">*</span>
                  </Label>
                  <Select value={stage} onValueChange={setStage}>
                    <SelectTrigger id="reg-stage" className="w-full">
                      <SelectValue placeholder="选择阶段" />
                    </SelectTrigger>
                    <SelectContent>
                      {MACHINE_STAGES.map((s) => (
                        <SelectItem key={s} value={s}>
                          {s}
                        </SelectItem>
                      ))}
                      <SelectItem value={CUSTOM_STAGE_VALUE}>
                        自定义阶段
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  {stage === CUSTOM_STAGE_VALUE && (
                    <Input
                      id="reg-custom-stage"
                      value={customStage}
                      onChange={(e) => setCustomStage(e.target.value)}
                      placeholder="请输入自定义阶段名称"
                    />
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-machineId">
                    机器编号 <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="reg-machineId"
                    value={machineId}
                    onChange={(e) => setMachineId(e.target.value)}
                    placeholder="如 PB-2024-001"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-firmware">固件版本</Label>
                  <Input
                    id="reg-firmware"
                    value={firmwareVersion}
                    onChange={(e) => setFirmwareVersion(e.target.value)}
                    placeholder="如 v1.2.3（选填）"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-pluginVersion">插件版本</Label>
                  <Input
                    id="reg-pluginVersion"
                    value={pluginVersion}
                    onChange={(e) => setPluginVersion(e.target.value)}
                    placeholder="如 v2.0.1"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-tester">机器所属测试人员</Label>
                  <Input
                    id="reg-tester"
                    value={tester}
                    onChange={(e) => setTester(e.target.value)}
                    placeholder="如 张三"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="reg-dustbinType">尘盒类型</Label>
                  <Select value={dustbinType} onValueChange={setDustbinType}>
                    <SelectTrigger id="reg-dustbinType" className="w-full">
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
              <div className="flex items-center gap-2">
                <Button type="submit">
                  <Wrench className="size-4" />
                  {editingId ? '保存修改' : '确定'}
                </Button>
                {editingId && (
                  <Button type="button" variant="outline" onClick={resetForm}>
                    取消编辑
                  </Button>
                )}
              </div>
            </form>
          </CardContent>
        </Card>

        {/* 固件版本一键更新 */}
        <Card>
          <CardHeader>
            <CardTitle className="font-bold">固件版本一键更新</CardTitle>
            <CardDescription>
              按机器阶段筛选，填写最新固件版本号后一键更新符合条件的全部机器
            </CardDescription>
          </CardHeader>
          {machines.length === 0 ? (
            <CardContent className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
              <RobotEmpty className="h-20 w-32" />
              暂无已登记机器，请先在左侧登记机器
            </CardContent>
          ) : (
            <CardContent className="flex flex-1 flex-col space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="batch-stage">机器阶段</Label>
                  <Select
                    value={effectiveBatchStage}
                    onValueChange={(v) => changeBatchFilter(setBatchStage, v)}
                  >
                    <SelectTrigger id="batch-stage" className="w-full">
                      <SelectValue placeholder="选择阶段" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">全部阶段</SelectItem>
                      {stageOptions.map((s) => (
                        <SelectItem key={s} value={s}>
                          {s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="batch-firmware">
                    最新固件版本号{' '}
                    <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="batch-firmware"
                    value={batchVersion}
                    onChange={(e) => setBatchVersion(e.target.value)}
                    placeholder="如 v1.2.4"
                  />
                </div>
              </div>
              <Button
                className="w-full"
                disabled={batchMachines.length === 0}
                onClick={handleBatchUpdate}
              >
                <RefreshCw className="size-4" /> 一键更新符合条件的机器（
                {batchMachines.length} 台）
              </Button>
              <div className="flex flex-1 flex-col rounded-lg border">
                <div className="border-b px-3 py-2 text-sm font-medium">
                  筛选结果：
                  {effectiveBatchStage === 'all'
                    ? '全部阶段'
                    : `「${effectiveBatchStage}」阶段`}
                  （{batchMachines.length} 台）
                </div>
                <div className="flex-1">
                  {pagedBatchMachines.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center gap-3 border-b px-3 py-2 text-sm last:border-b-0"
                    >
                      <span className="shrink-0 font-medium">{m.machineId}</span>
                      {m.stage && (
                        <Badge
                          variant="outline"
                          className="shrink-0 px-1.5 text-xs"
                        >
                          {m.stage}
                        </Badge>
                      )}
                      <span className="ml-auto text-xs text-muted-foreground">
                        当前固件：{m.firmwareVersion || '未填写'}
                      </span>
                    </div>
                  ))}
                </div>
                {batchTotalPages > 1 && (
                  <div className="flex items-center justify-between border-t px-3 py-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={batchCurrentPage <= 1}
                      onClick={() => setBatchPage((p) => Math.max(1, p - 1))}
                    >
                      上一页
                    </Button>
                    <span className="text-xs text-muted-foreground">
                      第 {batchCurrentPage} / {batchTotalPages} 页 · 每页{' '}
                      {BATCH_PAGE_SIZE} 条
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={batchCurrentPage >= batchTotalPages}
                      onClick={() =>
                        setBatchPage((p) => Math.min(batchTotalPages, p + 1))
                      }
                    >
                      下一页
                    </Button>
                  </div>
                )}
              </div>
            </CardContent>
          )}
        </Card>
        </div>

        {/* 机器二维码查看/上传 */}
        <Dialog
          open={qrDialogId != null}
          onOpenChange={(open) => {
            if (!open) setQrDialogId(null);
          }}
        >
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>机器二维码</DialogTitle>
              <DialogDescription>
                {qrMachine?.machineId ?? ''} · 扫码查看机器信息
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col items-center gap-3 py-2">
              {qrMachine?.qrCode ? (
                <>
                  <img
                    src={qrMachine.qrCode}
                    alt={`机器 ${qrMachine.machineId} 二维码`}
                    className="size-52 rounded-md border object-contain"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={qrUploading}
                    onClick={() => qrFileRef.current?.click()}
                  >
                    {qrUploading ? (
                      <RefreshCw className="size-4 animate-spin" />
                    ) : (
                      <Plus className="size-4" />
                    )}
                    更换二维码
                  </Button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={qrUploading}
                  onClick={() => qrFileRef.current?.click()}
                  className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-10 py-12 text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {qrUploading ? (
                    <RefreshCw className="size-8 animate-spin" />
                  ) : (
                    <Plus className="size-8" />
                  )}
                  <span className="text-sm">上传机器二维码</span>
                </button>
              )}
              <p className="text-sm text-muted-foreground">
                机器 SN：{qrMachine?.sn || '未填写'}
              </p>
            </div>
            <input
              ref={qrFileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={onQrFileChange}
            />
          </DialogContent>
        </Dialog>

        {/* 删除登记确认 */}
        <Dialog
          open={deletingMachine != null}
          onOpenChange={(open) => {
            if (!open) setDeletingMachine(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>删除机器登记</DialogTitle>
              <DialogDescription>
                确定删除机器「{deletingMachine?.machineId}」的登记信息吗？已产生的跑机记录不受影响，此操作不可撤销。
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDeletingMachine(null)}>
                取消
              </Button>
              <Button variant="destructive" onClick={confirmDelete}>
                删除
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}
