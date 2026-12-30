import { Loader2 } from 'lucide-react';

interface PageLoadingProps {
  /** 加载提示文案 */
  label?: string;
}

/** 路由懒加载模块下载期间的占位加载态 */
export default function PageLoading({ label = '正在加载…' }: PageLoadingProps) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-3 text-muted-foreground">
        <Loader2 className="size-8 animate-spin text-primary" />
        <p className="text-sm">{label}</p>
      </div>
    </div>
  );
}
