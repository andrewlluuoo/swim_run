import { Loader2 } from 'lucide-react';
import { Outlet } from "react-router-dom";
import CloudBanner from "@/components/CloudBanner";
import ProjectPicker from "@/components/ProjectPicker";
import LoginPage from "@/pages/LoginPage/LoginPage";
import { Toaster } from "@/components/ui/sonner";
import { AppStoreProvider, useAppStore } from "@/store/AppStore";

function Shell() {
  const { initializing, me, mode, currentProject } = useAppStore();

  if (initializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <Loader2 className="size-8 animate-spin text-primary" />
          <p className="text-sm">正在连接服务器…</p>
        </div>
      </div>
    );
  }

  // 未登录：登录/注册页
  if (!me) {
    return <LoginPage />;
  }

  // 云端模式但未选定项目：先选项目（项目间数据隔离）
  if (mode === 'cloud' && !currentProject) {
    return <ProjectPicker />;
  }

  return (
    <div className="min-h-screen bg-background">
      <CloudBanner />
      <Outlet />
    </div>
  );
}

export const Layout = () => {
  return (
    <AppStoreProvider>
      {/* Toaster 无条件挂载，任何页面状态下 toast 都能正常弹出 */}
      <Shell />
      <Toaster />
    </AppStoreProvider>
  );
};
