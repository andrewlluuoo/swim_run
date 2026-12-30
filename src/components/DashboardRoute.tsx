import { Suspense, lazy } from 'react';
import PageLoading from '@/components/PageLoading';

// 看板页路由包装：echarts 图表库按需加载，不阻塞首屏
const DashboardPage = lazy(() => import('@/pages/DashboardPage/DashboardPage'));

export default function DashboardRoute() {
  return (
    <Suspense fallback={<PageLoading label="正在加载看板模块…" />}>
      <DashboardPage />
    </Suspense>
  );
}
