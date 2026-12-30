import { loadEnvFile } from 'node:process';
import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * 从 server/.env 加载环境变量（DEVICE_LOOKUP_COOKIE 等）。
 * 必须在导入 device-lookup 之前执行（其顶层读取 process.env）。
 * 文件不存在时静默跳过。
 */
const envFile = path.resolve(import.meta.dirname, '../.env');
if (existsSync(envFile)) {
  loadEnvFile(envFile);
}
