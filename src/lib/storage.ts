// EXPORTS: scopedStorage

/**
 * 本地持久化封装：接口与原飞书 scopedStorage 对齐（getItem/setItem/removeItem），
 * localStorage 实现 + 异常兜底。所有 key 沿用原 `__poolbot_*` 约定。
 */
export const scopedStorage = {
  getItem(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // 存储异常（隐私模式/配额满）静默失败，不影响页面正常使用
    }
  },
  removeItem(key: string): void {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // 忽略
    }
  },
};
