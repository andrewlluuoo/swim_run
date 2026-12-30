import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { toast } from 'sonner';
import {
  Archive,
  ArchiveRestore,
  Check,
  DatabaseBackup,
  Download,
  FolderPlus,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { IAdminExport, IUserDTO } from '@shared/api-types';
import { useAppStore } from '@/store/AppStore';
import * as api from '@/lib/api-client';
import type { IProjectConfig } from '@/lib/api-client';
import { DEFAULT_ABORT_TAGS, DEFAULT_CLEAN_MODES } from '@/lib/run-storage';
import { isProjectAdmin, isToolAdmin } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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

/** 解析清洁模式输入：逗号、中文逗号、顿号、换行分隔 */
function parseListInput(raw: string): string[] {
  return [...new Set(
    raw
      .split(/[,，、\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
  )];
}

/** 删除项目二次确认需输入的文字 */
const CONFIRM_DELETE_TEXT = '我确认删除项目';
/** 归档项目二次确认需输入的文字 */
const CONFIRM_ARCHIVE_TEXT = '我确认归档项目';
/** 恢复备份二次确认需输入的文字 */
const CONFIRM_RESTORE_TEXT = '我确认恢复备份';

/** 待执行的归档/删除操作（stage 1 = 常规确认弹窗，stage 2 = 输入文字确认弹窗） */
interface IPendingAction {
  type: 'archive' | 'delete';
  project: IProjectConfig;
  stage: 1 | 2;
}

/**
 * 项目管理：查看项目成员名单与清洁模式（所有人可看）；
 * 新建项目仅工具管理员可见；成员名单与清洁模式的编辑仅工具管理员/项目管理员可见；
 * 管理员编辑、归档、删除仅工具管理员可见，归档/删除均需两段确认（含手动输入文字）。
 * 成员/管理员从注册用户列表多选（替代旧版手输姓名），恢复备份入口仅工具管理员可见。
 */
export default function ProjectManagerDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const {
    projects,
    archivedProjects,
    me,
    saveProjectConfig,
    cleanModes,
    currentProject,
    archiveProject,
    deleteProject,
    restoreProject,
  } = useAppStore();
  /** 是否为工具管理员（唯一可新建项目/改管理员/归档/删除/备份恢复的人） */
  const toolAdmin = isToolAdmin(me);
  const [newProjectName, setNewProjectName] = useState('');
  /** 新建项目时必选的项目管理员（注册用户） */
  const [newProjectAdminId, setNewProjectAdminId] = useState<number | null>(null);
  /** 正在编辑的项目名，null 表示无 */
  const [editingProject, setEditingProject] = useState<string | null>(null);
  const [modesDraft, setModesDraft] = useState('');
  /** 成员名单编辑草稿（用户 id 集） */
  const [memberIdsDraft, setMemberIdsDraft] = useState<Set<number>>(new Set());
  /** 项目管理员编辑草稿（用户 id 集） */
  const [adminIdsDraft, setAdminIdsDraft] = useState<Set<number>>(new Set());
  /** 待执行的归档/删除操作（两段确认状态机） */
  const [pending, setPending] = useState<IPendingAction | null>(null);
  /** 二次确认输入的文字 */
  const [confirmText, setConfirmText] = useState('');

  /** 注册用户列表（成员/管理员多选、新建项目管理员下拉） */
  const [users, setUsers] = useState<IUserDTO[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);

  /** 备份导出/恢复 */
  const backupFileRef = useRef<HTMLInputElement>(null);
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  /** 待确认恢复的备份（文件名 + 解析后的全库 JSON） */
  const [restoreBackup, setRestoreBackup] = useState<{
    fileName: string;
    data: IAdminExport;
  } | null>(null);
  const [restoreText, setRestoreText] = useState('');

  useEffect(() => {
    if (!open) {
      setNewProjectName('');
      setNewProjectAdminId(null);
      setEditingProject(null);
      setPending(null);
      setConfirmText('');
      setRestoreBackup(null);
      setRestoreText('');
      return;
    }
    let alive = true;
    setUsersLoading(true);
    api
      .fetchUsers()
      .then((list) => {
        if (alive) setUsers(list);
      })
      .catch(() => {
        if (alive) toast.error('用户列表加载失败，名单编辑暂不可用');
      })
      .finally(() => {
        if (alive) setUsersLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  /** 勾选切换（id 集草稿） */
  const toggleId = (
    setter: Dispatch<SetStateAction<Set<number>>>,
    id: number,
    checked: boolean
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  /** id → 姓名（用户列表缺失时兜底展示） */
  const nameOfId = (id: number) =>
    users.find((u) => u.id === id)?.displayName ?? `用户#${id}`;

  const startEdit = (
    project: IProjectConfig,
    field: 'members' | 'modes' | 'admins'
  ) => {
    setEditingProject(`${project.name}::${field}`);
    setMemberIdsDraft(new Set(project.memberIds));
    setAdminIdsDraft(new Set(project.adminIds));
    setModesDraft(project.cleanModes.join('、'));
  };

  const handleAddProject = () => {
    const name = newProjectName.trim();
    if (!name || newProjectAdminId == null) return;
    if (projects.some((p) => p.name === name)) return;
    const adminUser = users.find((u) => u.id === newProjectAdminId);
    if (!adminUser) return;
    saveProjectConfig({
      name,
      // 项目管理员自动进入成员名单，其他成员由管理员后续拉入
      members: [adminUser.displayName],
      memberIds: [adminUser.id],
      admins: [adminUser.displayName],
      adminIds: [adminUser.id],
      cleanModes: [...DEFAULT_CLEAN_MODES],
      abortTags: [...DEFAULT_ABORT_TAGS],
      id: 0,
      status: '启用',
    });
    setNewProjectName('');
    setNewProjectAdminId(null);
  };

  /** 保存成员名单/清洁模式/管理员编辑（管理员名单仅工具管理员可改） */
  const saveEditing = () => {
    if (!editingProject) return;
    const [name, field] = editingProject.split('::');
    const project = projects.find((p) => p.name === name);
    if (!project) return;
    if (users.length === 0) {
      toast.error('用户列表未加载，暂不能保存名单');
      return;
    }
    let members = project.members;
    let memberIds = project.memberIds;
    let admins = project.admins;
    let adminIds = project.adminIds;
    /** 成员名单被拦截保留管理员时，只展示拦截提示，不再叠加保存成功提示，避免互相遮挡 */
    let silentSuccess = false;
    if (field === 'members') {
      const next = new Set(memberIdsDraft);
      // 项目管理员必须留在成员名单内；尝试移除时给出明确原因提示
      const removedAdmins = project.adminIds.filter((id) => !next.has(id));
      if (removedAdmins.length > 0) {
        silentSuccess = true;
        toast.warning(
          `「${removedAdmins.map(nameOfId).join('、')}」是项目管理员，不能从成员名单中删除，请先在管理员设置中移除其管理员身份`,
          { duration: 7000 }
        );
      }
      project.adminIds.forEach((id) => next.add(id));
      memberIds = [...next];
      members = memberIds.map(nameOfId);
    } else if (field === 'modes') {
      // 清洁模式编辑
    } else if (field === 'admins') {
      // 仅工具管理员可改管理员名单；设置的管理员若不在成员名单则自动加入
      if (!toolAdmin) {
        toast.error('仅工具管理员可以修改项目管理员');
        return;
      }
      adminIds = [...adminIdsDraft];
      if (adminIds.length === 0) {
        toast.error('至少需要保留一名项目管理员');
        return;
      }
      admins = adminIds.map(nameOfId);
      memberIds = [...new Set([...project.memberIds, ...adminIds])];
      members = memberIds.map(nameOfId);
    }
    const modes = field === 'modes' ? parseListInput(modesDraft) : project.cleanModes;
    saveProjectConfig(
      { ...project, members, memberIds, admins, adminIds, cleanModes: modes },
      { silentSuccess }
    );
    setEditingProject(null);
  };

  /** 第一段确认：进入第二段（输入文字）确认 */
  const proceedToTypedConfirm = () => {
    if (!pending) return;
    setPending({ ...pending, stage: 2 });
    setConfirmText('');
  };

  /** 第二段确认通过后执行归档/删除 */
  const executePending = () => {
    if (!pending) return;
    if (pending.type === 'delete') {
      deleteProject(pending.project.id);
    } else {
      archiveProject(pending.project.id);
    }
    setPending(null);
    setConfirmText('');
  };

  const cancelPending = () => {
    setPending(null);
    setConfirmText('');
  };

  /* ------------------------------ 备份导出/恢复 ------------------------------ */

  const handleExportBackup = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const blob = await api.adminExportBackup();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `poolbot-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('备份文件已开始下载');
    } catch (error) {
      toast.error(
        `备份导出失败：${error instanceof Error ? error.message : String(error)}`
      );
    } finally {
      setExporting(false);
    }
  };

  /** 读取备份文件并进入输入文字确认 */
  const handleBackupFileSelected = async (
    file: File | null | undefined
  ) => {
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text) as IAdminExport;
      const tables: (keyof IAdminExport)[] = [
        'users',
        'projects',
        'project_members',
        'machines',
        'runs',
      ];
      if (!tables.every((t) => Array.isArray(data[t]))) {
        toast.error('备份文件格式不正确（缺少数据表）');
        return;
      }
      setRestoreBackup({ fileName: file.name, data });
      setRestoreText('');
    } catch {
      toast.error('备份文件解析失败，请确认是「下载数据备份」导出的 JSON 文件');
    }
  };

  /** 整库替换：成功后刷新页面重新加载登录态与项目数据 */
  const executeRestore = async () => {
    if (!restoreBackup || restoreText !== CONFIRM_RESTORE_TEXT) return;
    setRestoring(true);
    try {
      await api.adminImportBackup(restoreBackup.data);
      toast.success('备份恢复完成，页面即将刷新');
      setTimeout(() => window.location.reload(), 1200);
    } catch (error) {
      toast.error(
        `恢复失败：${error instanceof Error ? error.message : String(error)}`
      );
      setRestoring(false);
    }
  };

  const pendingConfirmText =
    pending?.type === 'delete' ? CONFIRM_DELETE_TEXT : CONFIRM_ARCHIVE_TEXT;

  /** 用户多选清单（成员/管理员编辑共用） */
  const renderUserCheckList = (
    project: IProjectConfig,
    draft: Set<number>,
    setter: Dispatch<SetStateAction<Set<number>>>,
    lockAdmins: boolean
  ) => (
    <div className="max-h-48 space-y-0.5 overflow-y-auto rounded-md border border-border/60 bg-muted/20 p-2">
      {users.map((u) => {
        const isAdmin = project.adminIds.includes(u.id);
        return (
          <label
            key={u.id}
            className="flex cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 text-sm hover:bg-accent"
          >
            <Checkbox
              checked={draft.has(u.id)}
              disabled={lockAdmins && isAdmin}
              onCheckedChange={(c) => toggleId(setter, u.id, c === true)}
            />
            <span className="min-w-0 flex-1 truncate">{u.displayName}</span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {u.username}
              {u.role === 'admin' ? ' · 工具管理员' : ''}
              {isAdmin ? ' · 项目管理员' : ''}
            </span>
          </label>
        );
      })}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>项目管理</DialogTitle>
          <DialogDescription>
            成员名单与清洁模式由项目管理员维护，普通成员仅可查看；新建项目、管理员设置、归档与删除仅工具管理员可操作
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* 新增项目：仅工具管理员可见，且必须从注册用户中选择一名项目管理员 */}
          {toolAdmin && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-1.5 text-sm font-bold">
                  <FolderPlus className="size-4 text-primary" /> 新增项目
                </CardTitle>
                <CardDescription>
                  新项目必须指定一名项目管理员（负责维护成员名单与清洁模式），管理员将自动进入成员名单
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="项目名称，如 A2"
                  className="sm:max-w-[180px]"
                />
                <Select
                  value={newProjectAdminId != null ? String(newProjectAdminId) : ''}
                  onValueChange={(v) => setNewProjectAdminId(v ? Number(v) : null)}
                >
                  <SelectTrigger className="flex-1">
                    <SelectValue
                      placeholder={
                        usersLoading ? '用户加载中…' : '选择项目管理员（必选）'
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {users.map((u) => (
                      <SelectItem key={u.id} value={String(u.id)}>
                        {u.displayName}（{u.username}）
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={handleAddProject}
                  disabled={!newProjectName.trim() || newProjectAdminId == null}
                >
                  <Plus className="size-4" /> 创建项目
                </Button>
              </CardContent>
            </Card>
          )}

          {/* 数据备份与恢复：仅工具管理员可见 */}
          {toolAdmin && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-1.5 text-sm font-bold">
                  <DatabaseBackup className="size-4 text-primary" /> 数据备份与恢复
                </CardTitle>
                <CardDescription>
                  备份为全库 JSON（含用户、项目、跑机记录与机器登记）。恢复将整库替换当前全部数据，操作不可撤销
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={handleExportBackup}
                  disabled={exporting}
                >
                  <Download className="size-3.5" />
                  {exporting ? '导出中…' : '下载数据备份'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => backupFileRef.current?.click()}
                >
                  <Upload className="size-3.5" /> 恢复数据备份…
                </Button>
                <input
                  ref={backupFileRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    void handleBackupFileSelected(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </CardContent>
            </Card>
          )}

          {/* 项目列表 */}
          <div className="space-y-3">
            {projects.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                暂无启用中的项目{toolAdmin ? '，可在上方新建项目' : '，请联系工具管理员创建或恢复'}
              </p>
            ) : (
              projects.map((project) => {
                const isCurrent = project.name === currentProject;
                /** 当前用户是否可编辑本项目（工具管理员/项目管理员） */
                const canManage = isProjectAdmin(me, project);
                const editingMembers =
                  editingProject === `${project.name}::members`;
                const editingModes = editingProject === `${project.name}::modes`;
                const editingAdmins =
                  editingProject === `${project.name}::admins`;
                return (
                  <Card key={project.name} className={isCurrent ? 'border-primary/40' : undefined}>
                    <CardHeader className="pb-2">
                      <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-bold">
                        {project.name} 项目
                        {isCurrent && (
                          <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                            当前项目
                          </span>
                        )}
                        {/* 归档/删除：仅工具管理员可见，两段确认 */}
                        {toolAdmin && (
                          <span className="ml-auto flex gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                              onClick={() =>
                                setPending({ type: 'archive', project, stage: 1 })
                              }
                            >
                              <Archive className="size-3" /> 归档
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 gap-1 px-2 text-xs text-destructive"
                              onClick={() =>
                                setPending({ type: 'delete', project, stage: 1 })
                              }
                            >
                              <Trash2 className="size-3" /> 删除
                            </Button>
                          </span>
                        )}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {/* 项目管理员：编辑入口仅工具管理员可见 */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <Label className="flex items-center gap-1 text-xs text-muted-foreground">
                            <ShieldCheck className="size-3.5" />
                            项目管理员（{project.admins.length} 人）
                          </Label>
                          {toolAdmin && (
                            editingAdmins ? (
                              <div className="flex gap-1.5">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2"
                                  onClick={() => setEditingProject(null)}
                                >
                                  <X className="size-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  className="h-7 gap-1 px-2.5"
                                  onClick={saveEditing}
                                >
                                  <Check className="size-3.5" /> 保存
                                </Button>
                              </div>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 gap-1 px-2 text-xs"
                                onClick={() => startEdit(project, 'admins')}
                                disabled={usersLoading}
                              >
                                <Pencil className="size-3" /> 编辑
                              </Button>
                            )
                          )}
                        </div>
                        {editingAdmins ? (
                          renderUserCheckList(project, adminIdsDraft, setAdminIdsDraft, false)
                        ) : (
                          <p className="rounded-md border border-border/60 bg-muted/30 px-3 py-2 text-sm">
                            {project.admins.length > 0
                              ? project.admins.join('、')
                              : '未设置'}
                          </p>
                        )}
                        {!toolAdmin && !canManage && (
                          <p className="text-[11px] text-muted-foreground">
                            您为普通成员，仅可查看
                          </p>
                        )}
                      </div>

                      {/* 成员名单 */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <Label className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Users className="size-3.5" />
                            成员名单（{project.members.length} 人）
                          </Label>
                          {canManage && (
                            editingMembers ? (
                              <div className="flex gap-1.5">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2"
                                  onClick={() => setEditingProject(null)}
                                >
                                  <X className="size-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  className="h-7 gap-1 px-2.5"
                                  onClick={saveEditing}
                                >
                                  <Check className="size-3.5" /> 保存
                                </Button>
                              </div>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 gap-1 px-2 text-xs"
                                onClick={() => startEdit(project, 'members')}
                                disabled={usersLoading}
                              >
                                <Pencil className="size-3" /> 编辑
                              </Button>
                            )
                          )}
                        </div>
                        {editingMembers ? (
                          renderUserCheckList(project, memberIdsDraft, setMemberIdsDraft, true)
                        ) : (
                          <p className="rounded-md border border-border/60 bg-muted/30 px-3 py-2 text-sm">
                            {project.members.length > 0
                              ? project.members.join('、')
                              : '暂无成员'}
                          </p>
                        )}
                      </div>

                      {/* 清洁模式选项 */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs text-muted-foreground">
                            清洁模式选项（{project.cleanModes.length} 个）
                          </Label>
                          {canManage && (
                            editingModes ? (
                              <div className="flex gap-1.5">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2"
                                  onClick={() => setEditingProject(null)}
                                >
                                  <X className="size-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  className="h-7 gap-1 px-2.5"
                                  onClick={saveEditing}
                                >
                                  <Check className="size-3.5" /> 保存
                                </Button>
                              </div>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 gap-1 px-2 text-xs"
                                onClick={() => startEdit(project, 'modes')}
                              >
                                <Pencil className="size-3" /> 编辑
                              </Button>
                            )
                          )}
                        </div>
                        {editingModes ? (
                          <Textarea
                            value={modesDraft}
                            onChange={(e) => setModesDraft(e.target.value)}
                            placeholder="模式之间用顿号、逗号或换行分隔"
                            className="min-h-16 text-sm"
                          />
                        ) : (
                          <p className="rounded-md border border-border/60 bg-muted/30 px-3 py-2 text-sm">
                            {project.cleanModes.join('、')}
                          </p>
                        )}
                        {isCurrent && !editingModes && (
                          <p className="text-[11px] text-muted-foreground">
                            当前项目发起跑机时的清洁模式即使用以上选项（本地旧选项：
                            {cleanModes.join('、')}）
                          </p>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>

          {/* 归档区：所有人可查看，恢复仅工具管理员可操作 */}
          {archivedProjects.length > 0 && (
            <Card className="border-dashed">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-1.5 text-sm font-bold">
                  <Archive className="size-4 text-muted-foreground" /> 已归档项目
                </CardTitle>
                <CardDescription>
                  归档项目数据保留可查，不进入项目下拉与使用流程
                  {toolAdmin ? '，可随时恢复启用' : '，恢复需联系工具管理员'}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {archivedProjects.map((project) => (
                  <div
                    key={project.name}
                    className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/20 px-3 py-2"
                  >
                    <div className="min-w-0 text-sm">
                      <span className="font-medium">{project.name}</span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        {project.members.length} 人 · 管理员：
                        {project.admins.join('、') || '未设置'}
                      </span>
                    </div>
                    {toolAdmin && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 shrink-0 gap-1 px-2 text-xs"
                        onClick={() => restoreProject(project.id)}
                      >
                        <ArchiveRestore className="size-3" /> 恢复启用
                      </Button>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>

      {/* 第一段确认：说明后果 */}
      <AlertDialog
        open={pending !== null && pending.stage === 1}
        onOpenChange={(next) => {
          if (!next) cancelPending();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending?.type === 'delete'
                ? `确认删除「${pending.project.name}」项目？`
                : `确认归档「${pending?.project.name}」项目？`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.type === 'delete'
                ? `删除后项目配置将从云端移除；该项目下的机器登记与跑机记录不会被删除，将变为无法访问的遗留数据。此操作不可撤销，还需再次输入确认文字。`
                : `归档后该项目不再出现在项目下拉与使用流程中，数据保留可查，可在归档区恢复。还需再次输入确认文字。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={cancelPending}>取消</AlertDialogCancel>
            {/* preventDefault：阻断 Radix 默认关闭（默认关闭会触发 onOpenChange(false) 把 pending 清空，导致第二段确认弹窗无法弹出） */}
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                proceedToTypedConfirm();
              }}
            >
              继续
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 第二段确认：手动输入指定文字 */}
      <Dialog
        open={pending !== null && pending.stage === 2}
        onOpenChange={(next) => {
          if (!next) cancelPending();
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {pending?.type === 'delete' ? '删除项目最终确认' : '归档项目最终确认'}
            </DialogTitle>
            <DialogDescription>
              请手动输入「{pendingConfirmText}」以确认{pending?.type === 'delete' ? '删除' : '归档'}
              「{pending?.project.name}」项目，输入完全匹配才能执行
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={`请输入：${pendingConfirmText}`}
              autoFocus
            />
            {confirmText !== '' && confirmText !== pendingConfirmText && (
              <p className="text-xs text-destructive">输入文字不匹配，请检查后重试</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={cancelPending}>
              取消
            </Button>
            <Button
              variant={pending?.type === 'delete' ? 'destructive' : 'default'}
              disabled={confirmText !== pendingConfirmText}
              onClick={executePending}
            >
              {pending?.type === 'delete' ? '确认删除' : '确认归档'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 恢复备份：输入文字最终确认（整库替换） */}
      <Dialog
        open={restoreBackup !== null}
        onOpenChange={(next) => {
          if (!next) {
            setRestoreBackup(null);
            setRestoreText('');
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>恢复备份最终确认</DialogTitle>
            <DialogDescription>
              即可用「{restoreBackup?.fileName}」整库替换当前全部数据
              （用户、项目、跑机记录、机器登记全部被覆盖）。此操作不可撤销，请手动输入
              「{CONFIRM_RESTORE_TEXT}」执行
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Input
              value={restoreText}
              onChange={(e) => setRestoreText(e.target.value)}
              placeholder={`请输入：${CONFIRM_RESTORE_TEXT}`}
              autoFocus
            />
            {restoreText !== '' && restoreText !== CONFIRM_RESTORE_TEXT && (
              <p className="text-xs text-destructive">输入文字不匹配，请检查后重试</p>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setRestoreBackup(null);
                setRestoreText('');
              }}
              disabled={restoring}
            >
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={restoreText !== CONFIRM_RESTORE_TEXT || restoring}
              onClick={() => void executeRestore()}
            >
              {restoring ? '恢复中…' : '确认恢复'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
