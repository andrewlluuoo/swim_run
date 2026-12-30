import { useState, type FormEvent } from 'react';
import { Loader2, LogIn, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { useAppStore } from '@/store/AppStore';
import {
  PoolSceneIllustration,
  RobotMark,
} from '@/components/branding/BrandArt';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs';

/** 登录/注册页：账号密码认证（JWT）；首个注册用户自动成为工具管理员 */
export default function LoginPage() {
  const { login, register } = useAppStore();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (mode: 'login' | 'register') => {
    const name = username.trim();
    if (name.length < 2) {
      toast.error('请输入用户名（至少 2 个字符）');
      return;
    }
    if (password.length < 4) {
      toast.error('密码至少 4 位');
      return;
    }
    if (mode === 'register' && !displayName.trim()) {
      toast.error('请填写姓名（用于项目名单与记录署名）');
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(name, password);
        toast.success('登录成功');
      } else {
        await register(name, password, displayName.trim());
        toast.success('注册成功，已自动登录');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '操作失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  const onFormSubmit = (e: FormEvent) => {
    e.preventDefault();
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-xl border border-border/70 bg-card shadow-lg md:grid-cols-[1.05fr_1fr]">
        {/* 品牌面板（桌面端左栏；移动端隐藏） */}
        <div className="relative hidden flex-col justify-between gap-8 overflow-hidden bg-gradient-to-br from-accent via-accent/70 to-card p-8 md:flex">
          {/* 水波点阵纹理（呼应仪器面板的克制装饰） */}
          <div
            className="pointer-events-none absolute inset-0 opacity-30"
            style={{
              backgroundImage: 'radial-gradient(var(--primary) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          />
          <div className="relative flex items-center gap-2.5">
            <RobotMark className="size-9 shrink-0" />
            <div>
              <p className="font-display text-base leading-tight font-bold tracking-tight text-foreground">
                泳池跑机计时
              </p>
              <p className="text-xs text-accent-foreground/70">
                Poolside Run Timer
              </p>
            </div>
          </div>
          <PoolSceneIllustration className="relative w-full max-w-64 self-center" />
          <div className="relative space-y-1.5">
            <p className="text-sm font-semibold text-accent-foreground">
              泳池清洁机器人 · 跑机测试记录台
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              多机并行计时 · 剩余时间到点提醒 · 多设备实时同步 · 跑机数据留存导出
            </p>
          </div>
        </div>

        {/* 表单面板 */}
        <div className="p-6 sm:p-8">
          <div className="mb-6 flex items-center gap-2.5 md:hidden">
            <RobotMark className="size-9 shrink-0" />
            <div>
              <h1 className="font-display text-lg leading-tight font-bold tracking-tight">
                泳池跑机计时
              </h1>
              <p className="text-xs text-muted-foreground">
                账号登录后数据自动多设备同步
              </p>
            </div>
          </div>

          <Tabs
            defaultValue="login"
            onValueChange={() => {
              setPassword('');
              setSubmitting(false);
            }}
          >
            <TabsList className="mb-4 grid w-full grid-cols-2">
              <TabsTrigger value="login">登录</TabsTrigger>
              <TabsTrigger value="register">注册</TabsTrigger>
            </TabsList>

            <TabsContent value="login">
              <form onSubmit={onFormSubmit} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="login-username">用户名</Label>
                  <Input
                    id="login-username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="输入用户名"
                    autoComplete="username"
                    autoFocus
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="login-password">密码</Label>
                  <Input
                    id="login-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="输入密码"
                    autoComplete="current-password"
                  />
                </div>
                <Button
                  className="w-full gap-1.5"
                  disabled={submitting}
                  onClick={() => handleSubmit('login')}
                >
                  {submitting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <LogIn className="size-4" />
                  )}
                  登录
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="register">
              <form onSubmit={onFormSubmit} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="reg-username">用户名</Label>
                  <Input
                    id="reg-username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="登录用用户名"
                    autoComplete="username"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reg-displayname">姓名</Label>
                  <Input
                    id="reg-displayname"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="真实姓名（用于项目名单与记录署名）"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reg-password">密码</Label>
                  <Input
                    id="reg-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="至少 4 位"
                    autoComplete="new-password"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  首个注册用户自动成为工具管理员；注册后由项目管理员将您加入项目名单
                </p>
                <Button
                  className="w-full gap-1.5"
                  disabled={submitting}
                  onClick={() => handleSubmit('register')}
                >
                  {submitting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <UserPlus className="size-4" />
                  )}
                  注册并登录
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
