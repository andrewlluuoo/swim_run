import { getCookieHeader, refreshCookie } from './sso-session';

/**
 * 机器 DeviceID 查询代理：按 SN 从外部平台 ci.xingmai.tech（Plotly Dash）查询设备 ID 与固件版本。
 *
 * 外部平台是 SSO（sso.beatbot.com）登录的 Dash 应用，查询通过复刻其
 * `_dash-update-component` 回调协议完成。登录态 Cookie 由 sso-session 模块
 * 自动登录获取（Playwright 无头浏览器 + SSO 账号密码），失效时自动重登。
 *   - DEVICE_LOOKUP_BASE（可选，默认 https://ci.xingmai.tech）
 *   - DEVICE_LOOKUP_DAYS（可选，默认 30，查询近 N 天）
 */

const BASE = (process.env.DEVICE_LOOKUP_BASE || 'https://ci.xingmai.tech').replace(
  /\/+$/,
  ''
);
const LOOKBACK_DAYS = Math.max(1, Number(process.env.DEVICE_LOOKUP_DAYS) || 30);

export interface IDeviceLookupResult {
  deviceId: string;
  fwVersion?: string;
  /** App 插件版本（来自 APP 事件来源，查询失败时不返回） */
  pluginVersion?: string;
}

interface IDashCallback {
  output: string;
  inputs: { id: string; property: string }[];
}

interface IRow {
  device_id?: string;
  fw_version?: string;
  plugin_version?: string;
  sn?: string;
  time?: string;
}

/** 携带 status 的业务异常（供路由层映射为 HTTP 状态码） */
class LookupError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'LookupError';
    this.status = status;
  }
}

/** 格式化日期为 Dash 时间选择器接受的 "YYYY-MM-DD 00:00:00"（服务器本地时区） */
function fmtDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} 00:00:00`;
}

/** 从 Dash 回调的 dotted output 串还原 outputs 数组（id + property@hash） */
function parseOutputs(output: string): { id: string; property: string }[] {
  const inner = output.trim().replace(/^\.\./, '').replace(/\.\.$/, '');
  return inner.split('...').map((seg) => {
    const at = seg.lastIndexOf('@');
    const hash = at === -1 ? '' : seg.slice(at);
    const idProp = at === -1 ? seg : seg.slice(0, at);
    const dot = idProp.lastIndexOf('.');
    if (dot === -1) return { id: idProp, property: hash };
    return {
      id: idProp.slice(0, dot),
      property: idProp.slice(dot + 1) + hash,
    };
  });
}

/** 判断响应是否因登录态失效（401/403，或已被重定向到 SSO 登录页） */
function isAuthExpired(res: Response): boolean {
  if (res.status === 401 || res.status === 403) return true;
  return /sso\.beatbot\.com/.test(res.url);
}

async function doFetch(
  path: string,
  cookie: string,
  init?: RequestInit
): Promise<Response> {
  try {
    return await fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        Cookie: cookie,
        'Content-Type': 'application/json',
        Referer: `${BASE}/tools/devices_mgs_select`,
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new LookupError('无法连接外部平台，请检查服务器网络访问权限', 502);
  }
}

async function dashFetch(path: string, init?: RequestInit): Promise<Response> {
  let cookie: string;
  try {
    cookie = await getCookieHeader();
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new LookupError(msg, msg.includes('未配置') ? 503 : 502);
  }

  let res = await doFetch(path, cookie, init);
  if (isAuthExpired(res)) {
    // 登录态失效：自动重登后重试一次
    try {
      cookie = await refreshCookie();
    } catch {
      throw new LookupError('外部平台登录态已失效，且自动重新登录失败', 502);
    }
    res = await doFetch(path, cookie, init);
    if (isAuthExpired(res)) {
      throw new LookupError('外部平台登录态已失效，且自动重新登录失败', 502);
    }
  }

  if (!res.ok) {
    throw new LookupError(`外部平台返回 HTTP ${res.status}，请稍后重试`, 502);
  }
  return res;
}

async function findSearchCallback(): Promise<IDashCallback> {
  const res = await dashFetch('/_dash-dependencies');
  const arr = (await res.json()) as IDashCallback[];
  const cb = arr.find((c) =>
    (c.inputs ?? []).some(
      (i) => i.id === 'Big_data_search_SEARCH_SUBMIT_BTN' && i.property === 'nClicks'
    )
  );
  if (!cb) {
    throw new LookupError('外部平台回调协议已变更，无法定位搜索回调', 502);
  }
  return cb;
}

/** 事件来源取值：0=固件，1=APP（插件版本来自 APP 来源），2=基站 */
const EVENT_FROM_FIRMWARE = 0;
const EVENT_FROM_APP = 1;

function buildBody(cb: IDashCallback, sn: string, eventFrom: number): unknown {
  const end = new Date();
  const start = new Date(end.getTime() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  return {
    output: cb.output,
    outputs: parseOutputs(cb.output),
    inputs: [
      { id: 'Big_data_search_SEARCH_SUBMIT_BTN', property: 'nClicks', value: 1 },
      { id: 'Big_data_search_EXPORT_SUBMIT_BTN', property: 'nClicks' },
    ],
    changedPropIds: ['Big_data_search_SEARCH_SUBMIT_BTN.nClicks'],
    parsedChangedPropsIds: ['Big_data_search_SEARCH_SUBMIT_BTN.nClicks'],
    state: [
      { id: 'Big_data_search_REGION_SELECT', property: 'value', value: 'AZ' },
      {
        id: 'Big_data_search_TIME_PCIKER',
        property: 'value',
        value: [fmtDate(start), fmtDate(end)],
      },
      { id: 'Big_data_search_INPUT_TYPE_SELECT', property: 'value', value: 'sn' },
      { id: 'Big_data_search_INPUT', property: 'value', value: sn },
      {
        id: 'Big_data_search_ADD_SEARCH_CONDITIONS_TABS',
        property: 'items',
        value: [{ label: '搜索条件们：', key: '搜索条件们：', closable: false }],
      },
      {
        id: 'Big_data_search_EVENT_FROM_SELECT',
        property: 'value',
        value: eventFrom,
      },
      { id: 'Big_data_search_SEARCH_EXTRA_FILTER', property: 'data', value: '' },
    ],
  };
}

/** 按事件来源发起一次 Dash 查询，返回结果行 */
async function queryRows(
  cb: IDashCallback,
  sn: string,
  eventFrom: number
): Promise<IRow[]> {
  const res = await dashFetch('/_dash-update-component', {
    method: 'POST',
    body: JSON.stringify(buildBody(cb, sn, eventFrom)),
  });
  const json = (await res.json()) as {
    response?: { Big_data_search_SHOW_ALL_MSG_TABLE?: { data?: IRow[] } };
  };
  return json.response?.Big_data_search_SHOW_ALL_MSG_TABLE?.data ?? [];
}

/** 取最新一条匹配记录（按时间倒序，可额外过滤字段） */
function latestRow(
  rows: IRow[],
  sn: string,
  filter?: (r: IRow) => boolean
): IRow | undefined {
  return rows
    .filter((r) => (!r.sn || r.sn === sn) && (!filter || filter(r)))
    .sort((a, b) => String(b.time ?? '').localeCompare(String(a.time ?? '')))[0];
}

/** 按 SN 查询最近一条记录的 DeviceID、固件版本与 App 插件版本 */
export async function lookupDeviceBySn(sn: string): Promise<IDeviceLookupResult> {
  const cb = await findSearchCallback();

  // 固件来源：设备 ID 与固件版本
  const firmwareNewest = latestRow(
    await queryRows(cb, sn, EVENT_FROM_FIRMWARE),
    sn
  );
  if (!firmwareNewest?.device_id) {
    throw new LookupError(
      '未查询到该 SN 对应的 DeviceID，请确认 SN 是否正确',
      404
    );
  }

  // APP 来源：插件版本（插件版本查询失败不阻断 DeviceID 回填）
  let pluginVersion: string | undefined;
  try {
    pluginVersion = latestRow(
      await queryRows(cb, sn, EVENT_FROM_APP),
      sn,
      (r) => !!r.plugin_version
    )?.plugin_version;
  } catch {
    pluginVersion = undefined;
  }

  return {
    deviceId: firmwareNewest.device_id,
    fwVersion: firmwareNewest.fw_version || undefined,
    pluginVersion,
  };
}
