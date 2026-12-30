import { Suspense, lazy } from 'react';
import PageLoading from '@/components/PageLoading';

// 机器登记页路由包装：按需加载，不阻塞首屏
const MachinePage = lazy(() => import('@/pages/MachinePage/MachinePage'));

export default function MachineRoute() {
  return (
    <Suspense fallback={<PageLoading label="正在加载机器登记模块…" />}>
      <MachinePage />
    </Suspense>
  );
}
