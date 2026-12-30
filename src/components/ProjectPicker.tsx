import { useEffect, useState } from 'react';
import { FolderPlus, LogOut, Users } from 'lucide-react';
import { useAppStore } from '@/store/AppStore';
import { RobotEmpty, RobotMark } from '@/components/branding/BrandArt';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import ProjectManagerDialog from '@/components/ProjectManagerDialog';

/** 项目选择界面：云端模式下未进入任何项目时展示 */
export default function ProjectPicker() {
  const { projects, myProjects, userName, selectProject, logout } = useAppStore();
  const [managerOpen, setManagerOpen] = useState(false);

  // 项目配置可能在后台刷新，保持对话框可响应
  useEffect(() => {
    // 无需额外副作用，渲染由 store 驱动
  }, [projects]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-lg">
        <CardContent className="space-y-6 p-8">
          <div className="space-y-2 text-center">
            <RobotMark className="mx-auto size-10" />
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-bold tracking-tight">选择您的项目</h1>
              <p className="text-sm text-muted-foreground">
                {userName
                  ? `当前用户：${userName}，不同项目之间数据完全隔离`
                  : '未能获取您的姓名信息，请联系项目管理员将您加入名单'}
              </p>
            </div>
          </div>

          {myProjects.length > 0 ? (
            <div className="grid gap-3">
              {myProjects.map((p) => (
                <Button
                  key={p.id}
                  variant="outline"
                  size="lg"
                  className="h-auto flex-col items-start gap-1 py-3"
                  onClick={() => selectProject(p.id)}
                >
                  <span className="text-base font-semibold">{p.name} 项目</span>
                  <span className="flex items-center gap-1 text-xs font-normal text-muted-foreground">
                    <Users className="size-3.5" />
                    {p.members.length > 0
                      ? `成员：${p.members.slice(0, 6).join('、')}${p.members.length > 6 ? ' 等' : ''}`
                      : '暂无成员'}
                  </span>
                </Button>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-border bg-muted/30 p-5 text-center text-sm text-muted-foreground">
              <RobotEmpty className="mx-auto mb-2 h-20 w-32" />
              您还不在任何项目的成员名单中。
              <br />
              成员由项目管理员统一拉入，请联系工具管理员或所在项目的管理员，将您的姓名
              {userName && <Badge variant="secondary" className="mx-1">{userName}</Badge>}
              添加到成员名单后进入。
            </div>
          )}

          <div className="flex items-center justify-between border-t border-border/50 pt-4">
            <span className="text-xs text-muted-foreground">
              全部项目：{projects.map((p) => p.name).join('、') || '暂无'}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                className="gap-1.5"
                onClick={() => setManagerOpen(true)}
              >
                <FolderPlus className="size-4" /> 项目管理
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                title="退出登录"
                onClick={logout}
              >
                <LogOut className="size-3.5" /> 退出
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
      <ProjectManagerDialog open={managerOpen} onOpenChange={setManagerOpen} />
    </div>
  );
}
