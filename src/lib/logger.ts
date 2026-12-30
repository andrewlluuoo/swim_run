// EXPORTS: logger

/**
 * 日志封装：接口与原平台 logger 对齐（debug/info/warn/error），控制台实现。
 * 前缀便于在浏览器控制台过滤本应用日志。
 */
export const logger = {
  debug(...args: unknown[]): void {
    console.debug('[poolbot]', ...args);
  },
  info(...args: unknown[]): void {
    console.info('[poolbot]', ...args);
  },
  warn(...args: unknown[]): void {
    console.warn('[poolbot]', ...args);
  },
  error(...args: unknown[]): void {
    console.error('[poolbot]', ...args);
  },
};
