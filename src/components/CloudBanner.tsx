import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  CloudOff,
  FolderPlus,
  LogOut,
  RefreshCw,
  Settings2,
} from 'lucide-react';
import { useAppStore } from '@/store/AppStore';
import { RobotMark } from '@/components/branding/BrandArt';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ProjectManagerDialog from '@/components/ProjectManagerDialog';

/** 同步状态相对时间描述 */
function useRelativeTime(timestamp: number | null): string {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 15000);
    return () => clearInterval(timer);
  }, []);
  if (!timestamp) return '未同步';
  const diff = Math.floor((Date.now() - timestamp) / 1000);
  if (diff < 10) return '刚刚已同步';
  if (diff < 60) return `${diff} 秒前同步`;
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前同步`;
  return '已同步';
}

export default function CloudBanner() {
  const {
    mode,
    cloudError,
    userName,
    projects,
    currentProject,
    myProjects,
    syncing,
    lastSyncedAt,
    selectProject,
    retryCloud,
    logout,
  } = useAppStore();

  const [managerOpen, setManagerOpen] = useState(false);
  const syncText = useRelativeTime(lastSyncedAt);

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border/50 bg-background/80 shadow-[0_1px_0_0_hsl(195_15%_87%/0.6)] backdrop-blur-md">
      <div className="mx-auto flex h-12 max-w-7xl items-center justify-between gap-3 px-4 md:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="hidden items-center gap-2 font-display text-sm font-semibold tracking-tight text-foreground sm:flex">
            <RobotMark className="size-6 shrink-0" />
            泳池跑机计时
          </span>
          {mode === 'cloud' ? (
            currentProject ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="h-7 gap-1.5 px-2.5 font-semibold"
                  >
                    <span className="size-2 rounded-full bg-primary" />
                    {currentProject} 项目
                    <ChevronDown className="size-3.5 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuLabel>切换项目（仅限名单内项目）</DropdownMenuLabel>
                  {myProjects.length > 0 ? (
                    myProjects.map((p) => (
                      <DropdownMenuItem
                        key={p.id}
                        onClick={() => selectProject(p.id)}
                        disabled={p.name === currentProject}
                      >
                        {p.name === currentProject && (
                          <CheckCircle2 className="size-4 text-primary" />
                        )}
                        {p.name} 项目（{p.members.length} 人）
                      </DropdownMenuItem>
                    ))
                  ) : (
                    <DropdownMenuItem disabled>
                      您不在任何项目名单中，请联系管理员将您拉入
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setManagerOpen(true)}>
                    <FolderPlus className="size-4" /> 管理项目与成员
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Badge variant="outline" className="text-xs">
                未选择项目
              </Badge>
            )
          ) : (
            <Badge variant="destructive" className="gap-1 text-xs">
              <CloudOff className="size-3" /> 离线模式
            </Badge>
          )}
        </div>

        <div className="flex min-w-0 items-center gap-2">
          {mode === 'cloud' && currentProject ? (
            <span className="hidden items-center gap-1.5 text-xs text-muted-foreground md:inline-flex">
              {syncing ? (
                <>
                  <RefreshCw className="size-3.5 animate-spin" /> 同步中…
                </>
              ) : (
                <>
                  <CheckCircle2 className="size-3.5 text-success" /> {syncText}
                </>
              )}
            </span>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-destructive"
              onClick={retryCloud}
              title={cloudError ?? undefined}
            >
              <CloudOff className="size-3.5" /> 数据仅存本设备，点击重连服务器
            </Button>
          )}
          {mode === 'cloud' && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 px-2.5 text-xs"
              onClick={() => setManagerOpen(true)}
            >
              <Settings2 className="size-3.5" /> 项目管理
            </Button>
          )}
          {userName && (
            <span
              className="max-w-24 truncate text-xs text-muted-foreground"
              title={userName}
            >
              {userName}
            </span>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-xs text-muted-foreground"
            title="退出登录"
            onClick={logout}
          >
            <LogOut className="size-3.5" />
            <span className="hidden sm:inline">退出</span>
          </Button>
        </div>
      </div>
      {mode === 'local' && projects.length === 0 && (
        <div className="border-t border-border/40 bg-warning/5 px-4 py-1.5 text-center text-xs text-warning md:px-6">
          无法连接服务器（{cloudError ?? '未知原因'}），当前为离线模式，数据仅保存在本设备
        </div>
      )}
      <ProjectManagerDialog open={managerOpen} onOpenChange={setManagerOpen} />
    </header>
  );
}
