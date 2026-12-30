import { chromium } from 'playwright';

/**
 * SSO 会话管理：用 Playwright 无头浏览器自动登录外部平台
 * （ci.xingmai.tech 背后的 Authentik SSO），获取登录态 Cookie 供 DeviceID 查询使用。
 * Cookie 失效后由 device-lookup 调用 refreshCookie 自动重新登录。
 *
 * 登录流程（Authentik 多步骤）：
 *   1. 用户名 → 点「Log in / 登录」
 *   2. 密码   → 点「Continue / 继续」
 *   3. 「是否保持登录」→ 点第一个按钮（Yes / 是）
 *   4. 自动跳回 ci.xingmai.tech
 *
 * 注意：步骤选择器依赖 Authentik 的输入命名（uidField / password），
 * 若平台升级导致选择器变化需同步调整。
 */

const BASE = (process.env.DEVICE_LOOKUP_BASE || 'https://ci.xingmai.tech').replace(
  /\/+$/,
  ''
);
const USERNAME = process.env.SSO_USERNAME || '';
const PASSWORD = process.env.SSO_PASSWORD || '';

let cachedCookie: string | null = null;
let inflight: Promise<string> | null = null;

function cookieHeader(cookies: { name: string; value: string }[]): string {
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

/** 执行一次完整登录，返回拼好的 Cookie 请求头 */
async function loginOnce(): Promise<string> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

    // 从 ci 平台入口进入，自动跳转到 SSO 登录页（goto 会跟随重定向到 SSO）
    await page.goto(`${BASE}/tools/devices_mgs_select`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });

    // 步骤1：用户名
    await page.waitForSelector('input[name="uidField"]', { timeout: 15000 });
    await page.waitForTimeout(1500);
    await page.fill('input[name="uidField"]', USERNAME);
    await page.locator('button[type="submit"]:visible').first().click();
    await page.waitForTimeout(2500);

    // 步骤2：密码（用 :visible 定位，避免匹配到 stage-1 的隐藏密码框）
    await page.locator('input[type="password"]:visible').first().fill(PASSWORD);
    await page.locator('button[type="submit"]:visible').first().click();
    await page.waitForTimeout(2500);

    // 步骤3：出现「是否保持登录」确认按钮（Yes/No），点第一个（Yes）
    const btns = page.locator('button[type="submit"]:visible');
    if ((await btns.count()) > 0) {
      await btns.first().click();
    }

    // 等待跳回 ci（按 hostname 判断，避免 redirect_uri 参数误匹配）
    let reached = false;
    for (let i = 0; i < 15; i++) {
      await page.waitForTimeout(2000);
      if (new URL(page.url()).hostname === 'ci.xingmai.tech') {
        reached = true;
        break;
      }
    }
    if (!reached) {
      throw new Error('SSO 登录失败：未跳回 ci 平台，请检查账号密码');
    }

    // 等会话稳定（OAuth 回调写入认证 session）后采集 Cookie
    await page.waitForTimeout(2000);

    // 只取发送给 ci 平台该 URL 的 Cookie（等价于浏览器实际会带的 Cookie）
    const cookies = await page.context().cookies(`${BASE}/tools/devices_mgs_select`);
    const header = cookieHeader(cookies);
    if (!header) {
      throw new Error('SSO 登录成功但未获取到 Cookie');
    }
    return header;
  } finally {
    await browser.close();
  }
}

/** 获取 Cookie 请求头；forceRefresh 时强制重新登录 */
export async function getCookieHeader(forceRefresh = false): Promise<string> {
  // 手动配置的 DEVICE_LOOKUP_COOKIE 优先（调试/临时覆盖用）
  const manual = process.env.DEVICE_LOOKUP_COOKIE || '';
  if (manual) return manual;

  if (!USERNAME || !PASSWORD) {
    throw new Error('未配置 SSO 登录凭据（SSO_USERNAME / SSO_PASSWORD）');
  }

  if (!forceRefresh && cachedCookie) return cachedCookie;

  // 并发去重：同一时刻只跑一次登录
  if (inflight) return inflight;
  inflight = loginOnce()
    .then((c) => {
      cachedCookie = c;
      return c;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** 登录态失效时调用：清缓存并重新登录 */
export async function refreshCookie(): Promise<string> {
  cachedCookie = null;
  return getCookieHeader(true);
}
