import { useEffect, useState } from 'react';

/**
 * 每秒脉冲：返回持续刷新的当前时间戳（ms）。
 *
 * 用 Web Worker 驱动秒脉冲：浏览器会把后台标签页主线程定时器节流到约
 * 1 次/分钟（到点提醒迟到的根因），Worker 定时器不受此限制，后台到点
 * 也能秒级触发；Worker 创建失败时退回主线程 interval 兜底。
 * 页面切回可见时立即刷新一次，不等下一个秒脉冲。
 *
 * 时长一律基于时间戳差值计算（而非累加脉冲），刷新/切回页面依然准确。
 */
export function useSecondPulse(): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let teardown = () => {};
    try {
      const url = URL.createObjectURL(
        new Blob(['setInterval(() => postMessage(Date.now()), 1000)'], {
          type: 'text/javascript',
        })
      );
      const worker = new Worker(url);
      worker.onmessage = () => setNow(Date.now());
      teardown = () => {
        worker.terminate();
        URL.revokeObjectURL(url);
      };
    } catch {
      const timer = setInterval(() => setNow(Date.now()), 1000);
      teardown = () => clearInterval(timer);
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      teardown();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  return now;
}
