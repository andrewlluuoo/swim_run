import { Router, type Request, type Response } from 'express';
import type {
  IActiveRunsResponse,
  IAdminExport,
  IAuthResponse,
  IMachineInfo,
  IMeResponse,
  IPhoneInfo,
  IProjectDTO,
  IProjectsResponse,
  IRunRecord,
  IRunsSnapshot,
  IUserDTO,
} from '../../shared/api-types';
import { db, now, type ProjectRow, type UserRow } from './db';
import {
  getUserRow,
  hashPassword,
  isProjectAdmin,
  isProjectMember,
  requireAdmin,
  requireAuth,
  signToken,
  verifyPassword,
  type AuthUser,
} from './auth';
import { lookupDeviceBySn } from './device-lookup';

export const apiRouter = Router();

/* ------------------------------ 小工具 ------------------------------ */

function bad(res: Response, msg: string): void {
  res.status(400).json({ error: msg });
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

/** 字符串数组（元素 trim、去空） */
function strArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim())
    .filter(Boolean);
}

/** 去重数字 id 数组 */
function idArray(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  for (const x of v) {
    const n = Number(x);
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}

/** 手机信息：从对象中提取字符串字段（trim，空串转 undefined），忽略非法字段 */
function phoneInfoOf(v: unknown): IPhoneInfo {
  if (!v || typeof v !== 'object') return {};
  const o = v as Record<string, unknown>;
  const pick = (key: string): string | undefined => {
    const val = typeof o[key] === 'string' ? (o[key] as string).trim() : '';
    return val || undefined;
  };
  return {
    iosPhoneModel: pick('iosPhoneModel'),
    iosShellVersion: pick('iosShellVersion'),
    androidPhoneModel: pick('androidPhoneModel'),
    androidShellVersion: pick('androidShellVersion'),
  };
}

/** 手机信息：解析用户行中的 phone_info JSON，异常返回空对象 */
function parsePhoneInfo(raw: string): IPhoneInfo {
  try {
    return phoneInfoOf(JSON.parse(raw));
  } catch {
    return {};
  }
}

function userDTO(row: UserRow): IUserDTO {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role === 'admin' ? 'admin' : 'user',
    phoneInfo: parsePhoneInfo(row.phone_info),
  };
}

/** 用户列表视图：不含个人手机信息，避免向其他成员泄露 */
function userListDTO(row: UserRow): IUserDTO {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role === 'admin' ? 'admin' : 'user',
  };
}

const DEFAULT_CLEAN_MODES = ['标准模式', '池底模式', 'ECO模式'];
const DEFAULT_ABORT_TAGS = [
  '机器卡死',
  '漏水',
  '程序异常',
  '人为中断',
  '清洁效果不合格',
];

/** 项目行 → DTO（联表取成员/管理员 id 与姓名） */
function projectDTO(p: ProjectRow): IProjectDTO {
  const members = db
    .prepare(
      `SELECT pm.user_id, pm.is_admin, u.display_name
         FROM project_members pm JOIN users u ON u.id = pm.user_id
        WHERE pm.project_id = ?
        ORDER BY u.id`
    )
    .all(p.id) as { user_id: number; is_admin: number; display_name: string }[];
  const parseList = (raw: string): string[] => {
    try {
      const arr = JSON.parse(raw);
      return Array.isArray(arr)
        ? arr.filter((x): x is string => typeof x === 'string')
        : [];
    } catch {
      return [];
    }
  };
  return {
    id: p.id,
    name: p.name,
    status: p.status === '归档' ? '归档' : '启用',
    cleanModes: parseList(p.clean_modes),
    abortTags: parseList(p.abort_tags),
    memberIds: members.map((m) => m.user_id),
    adminIds: members.filter((m) => m.is_admin).map((m) => m.user_id),
    memberNames: members.map((m) => m.display_name),
    adminNames: members.filter((m) => m.is_admin).map((m) => m.display_name),
    createdAt: p.created_at,
  };
}

function allProjectDTOs(): IProjectDTO[] {
  const rows = db
    .prepare('SELECT * FROM projects ORDER BY id')
    .all() as ProjectRow[];
  return rows.map(projectDTO);
}

/** 路由参数项目 id 校验 */
function pidOf(req: Request): number | null {
  const n = Number(req.params.id);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** 校验跑机记录基础字段（宽松：以客户端提交为准，与原架构一致） */
function validRun(v: unknown): v is IRunRecord {
  const r = v as Partial<IRunRecord>;
  return (
    !!r &&
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    typeof r.machineId === 'string' &&
    r.machineId.length > 0 &&
    typeof r.startedAt === 'number' &&
    Number.isFinite(r.startedAt) &&
    (r.status === 'running' ||
      r.status === 'paused' ||
      r.status === 'completed' ||
      r.status === 'aborted')
  );
}

function validMachine(v: unknown): v is IMachineInfo {
  const m = v as Partial<IMachineInfo>;
  return (
    !!m &&
    typeof m.id === 'string' &&
    m.id.length > 0 &&
    typeof m.machineId === 'string' &&
    m.machineId.length > 0 &&
    typeof m.sn === 'string' &&
    m.sn.trim().length > 0
  );
}

/** 整条 upsert（last-write-wins，与原多维表格行为一致）；id 冲突但项目不符则忽略，防止跨项目抢占 */
function upsertRun(projectId: number, run: IRunRecord, ts: number): void {
  db.prepare(
    `INSERT INTO runs (id, project_id, machine_id, status, started_at, ended_at, data, updated_at)
     VALUES (@id, @projectId, @machineId, @status, @startedAt, @endedAt, @data, @ts)
     ON CONFLICT(id) DO UPDATE SET
       machine_id = excluded.machine_id,
       status     = excluded.status,
       started_at = excluded.started_at,
       ended_at   = excluded.ended_at,
       data       = excluded.data,
       updated_at = excluded.updated_at
     WHERE runs.project_id = excluded.project_id`
  ).run({
    id: run.id,
    projectId,
    machineId: run.machineId,
    status: run.status,
    startedAt: run.startedAt,
    endedAt: run.endedAt ?? null,
    data: JSON.stringify(run),
    ts,
  });
}

/** 机器 upsert：按 id 整条覆盖（last-write-wins），不做机器编号去重（编号仅作展示，SN 才是唯一标识） */
function upsertMachine(projectId: number, m: IMachineInfo, ts: number): void {
  db.prepare(
    `INSERT INTO machines (id, project_id, machine_id, data, updated_at)
     VALUES (@id, @projectId, @machineId, @data, @ts)
     ON CONFLICT(id) DO UPDATE SET
       machine_id = excluded.machine_id,
       data       = excluded.data,
       updated_at = excluded.updated_at
     WHERE machines.project_id = excluded.project_id`
  ).run({
    id: m.id,
    projectId,
    machineId: m.machineId,
    data: JSON.stringify(m),
    ts,
  });
}

/** SN 全局查重：SN 为机器物理唯一标识，跨项目也不允许重复登记同一 SN。
 * 返回已占用该 SN 的机器编号，无冲突返回 null。 */
function findSnDuplicate(
  sn: string,
  excludeId: string
): { machineId: string } | null {
  const snValue = sn.trim();
  if (!snValue) return null;
  const rows = db
    .prepare('SELECT id, data FROM machines')
    .all() as { id: string; data: string }[];
  for (const row of rows) {
    if (row.id === excludeId) continue;
    let parsed: IMachineInfo;
    try {
      parsed = JSON.parse(row.data) as IMachineInfo;
    } catch {
      continue;
    }
    if ((parsed.sn ?? '').trim() === snValue) {
      return { machineId: parsed.machineId };
    }
  }
  return null;
}

/* ------------------------------ 认证 ------------------------------ */

apiRouter.post('/auth/register', (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const username = str(body.username);
  const password = typeof body.password === 'string' ? body.password : '';
  const displayName = (str(body.displayName) || username).slice(0, 30);
  if (username.length < 2 || username.length > 30) {
    return bad(res, '用户名需为 2-30 个字符');
  }
  if (password.length < 4) {
    return bad(res, '密码至少 4 位');
  }
  const count = (
    db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }
  ).c;
  const role = count === 0 ? 'admin' : 'user'; // 首个注册用户 = 工具管理员
  try {
    const info = db
      .prepare(
        'INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(username, hashPassword(password), displayName, role, now());
    const user = getUserRow(Number(info.lastInsertRowid))!;
    const auth: IAuthResponse = { token: signToken(toAuth(user)), user: userDTO(user) };
    res.status(201).json(auth);
  } catch (error) {
    if (String(error).includes('UNIQUE')) {
      return res.status(409).json({ error: '用户名已存在' });
    }
    throw error;
  }
});

function toAuth(row: UserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role === 'admin' ? 'admin' : 'user',
  };
}

apiRouter.post('/auth/login', (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const username = str(body.username);
  const password = typeof body.password === 'string' ? body.password : '';
  const row = db
    .prepare('SELECT * FROM users WHERE username = ?')
    .get(username) as UserRow | undefined;
  if (!row || !verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: '用户名或密码错误' });
  }
  const auth: IAuthResponse = {
    token: signToken(toAuth(row)),
    user: userDTO(row),
  };
  res.json(auth);
});

apiRouter.get('/me', requireAuth, (req, res) => {
  const row = getUserRow(req.user!.id);
  if (!row) return res.status(401).json({ error: '用户不存在' });
  const memberships = db
    .prepare(
      'SELECT project_id, is_admin FROM project_members WHERE user_id = ?'
    )
    .all(row.id) as { project_id: number; is_admin: number }[];
  const me: IMeResponse = {
    user: userDTO(row),
    memberships: memberships.map((m) => ({
      projectId: m.project_id,
      isAdmin: m.is_admin === 1,
    })),
  };
  res.json(me);
});

/** 更新当前登录用户的个人手机信息（仅本人） */
apiRouter.patch('/me/phone-info', requireAuth, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const info = phoneInfoOf(body.phoneInfo);
  db.prepare('UPDATE users SET phone_info = ? WHERE id = ?').run(
    JSON.stringify(info),
    req.user!.id
  );
  const row = getUserRow(req.user!.id);
  if (!row) return res.status(401).json({ error: '用户不存在' });
  res.json(userDTO(row));
});

/** 全部用户（登录即可见，项目管理对话框选人用） */
apiRouter.get('/users', requireAuth, (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM users ORDER BY id')
    .all() as UserRow[];
  res.json({ users: rows.map(userListDTO) });
});

/* ------------------------------ 项目 ------------------------------ */

apiRouter.get('/projects', requireAuth, (_req, res) => {
  const list = allProjectDTOs();
  const resp: IProjectsResponse = {
    projects: list.filter((p) => p.status === '启用'),
    archived: list.filter((p) => p.status === '归档'),
  };
  res.json(resp);
});

apiRouter.post('/projects', requireAuth, requireAdmin, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const name = str(body.name);
  if (!name) return bad(res, '项目名称不能为空');
  const adminIds = idArray(body.adminIds);
  if (adminIds.length === 0) return bad(res, '需至少选择一名项目管理员');
  const memberIds = [...new Set([...adminIds, ...idArray(body.memberIds)])];
  const users = db.prepare('SELECT id FROM users').all() as { id: number }[];
  const validIds = new Set(users.map((u) => u.id));
  if (!adminIds.every((id) => validIds.has(id))) {
    return bad(res, '管理员用户不存在');
  }
  if (!memberIds.every((id) => validIds.has(id))) {
    return bad(res, '成员用户不存在');
  }
  const ts = now();
  try {
    const created = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO projects (name, status, clean_modes, abort_tags, created_at)
           VALUES (?, '启用', ?, ?, ?)`
        )
        .run(
          name,
          JSON.stringify(
            strArray(body.cleanModes).length
              ? strArray(body.cleanModes)
              : DEFAULT_CLEAN_MODES
          ),
          JSON.stringify(
            strArray(body.abortTags).length
              ? strArray(body.abortTags)
              : DEFAULT_ABORT_TAGS
          ),
          ts
        );
      const pid = Number(info.lastInsertRowid);
      const insertMember = db.prepare(
        'INSERT INTO project_members (project_id, user_id, is_admin) VALUES (?, ?, ?)'
      );
      for (const uid of memberIds) {
        insertMember.run(pid, uid, adminIds.includes(uid) ? 1 : 0);
      }
      return pid;
    })();
    const row = db
      .prepare('SELECT * FROM projects WHERE id = ?')
      .get(created) as ProjectRow;
    res.status(201).json(projectDTO(row));
  } catch (error) {
    if (String(error).includes('UNIQUE')) {
      return res.status(409).json({ error: '项目名称已存在' });
    }
    throw error;
  }
});

apiRouter.patch('/projects/:id', requireAuth, (req, res) => {
  const pid = pidOf(req);
  if (pid === null) return bad(res, '项目 id 无效');
  const user = req.user!;
  if (!isProjectAdmin(user, pid)) {
    return res.status(403).json({ error: '需要项目管理员权限' });
  }
  const row = db
    .prepare('SELECT * FROM projects WHERE id = ?')
    .get(pid) as ProjectRow | undefined;
  if (!row) return res.status(404).json({ error: '项目不存在' });

  const body = (req.body ?? {}) as Record<string, unknown>;
  // 仅工具管理员可调整项目管理员名单
  if (body.adminIds !== undefined && user.role !== 'admin') {
    return res.status(403).json({ error: '仅工具管理员可调整项目管理员' });
  }
  const adminIds =
    body.adminIds !== undefined ? idArray(body.adminIds) : undefined;
  if (adminIds !== undefined && adminIds.length === 0) {
    return bad(res, '需至少保留一名项目管理员');
  }
  const memberIds = body.memberIds !== undefined ? idArray(body.memberIds) : undefined;
  if (memberIds !== undefined && adminIds !== undefined) {
    for (const a of adminIds) {
      if (!memberIds.includes(a)) return bad(res, '项目管理员必须在成员名单中');
    }
  }
  if (adminIds !== undefined || memberIds !== undefined) {
    const users = db.prepare('SELECT id FROM users').all() as { id: number }[];
    const validIds = new Set(users.map((u) => u.id));
    const check = (ids: number[] | undefined) =>
      !ids || ids.every((id) => validIds.has(id));
    if (!check(adminIds) || !check(memberIds)) {
      return bad(res, '用户不存在');
    }
  }

  db.transaction(() => {
    if (body.name !== undefined) {
      const name = str(body.name);
      if (!name) throw new Error('项目名称不能为空');
      db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(name, pid);
    }
    if (body.cleanModes !== undefined) {
      db.prepare('UPDATE projects SET clean_modes = ? WHERE id = ?').run(
        JSON.stringify(strArray(body.cleanModes)),
        pid
      );
    }
    if (body.abortTags !== undefined) {
      db.prepare('UPDATE projects SET abort_tags = ? WHERE id = ?').run(
        JSON.stringify(strArray(body.abortTags)),
        pid
      );
    }
    if (memberIds !== undefined || adminIds !== undefined) {
      const current = db
        .prepare(
          'SELECT user_id, is_admin FROM project_members WHERE project_id = ?'
        )
        .all(pid) as { user_id: number; is_admin: number }[];
      const nextMembers =
        memberIds !== undefined
          ? [...new Set([...(adminIds ?? []), ...memberIds])]
          : current.map((m) => m.user_id);
      const nextAdmins =
        adminIds !== undefined
          ? adminIds
          : current.filter((m) => m.is_admin).map((m) => m.user_id);
      db.prepare('DELETE FROM project_members WHERE project_id = ?').run(pid);
      const insert = db.prepare(
        'INSERT INTO project_members (project_id, user_id, is_admin) VALUES (?, ?, ?)'
      );
      for (const uid of nextMembers) {
        insert.run(pid, uid, nextAdmins.includes(uid) ? 1 : 0);
      }
    }
  })();

  const updated = db
    .prepare('SELECT * FROM projects WHERE id = ?')
    .get(pid) as ProjectRow;
  res.json(projectDTO(updated));
});

apiRouter.post('/projects/:id/archive', requireAuth, requireAdmin, (req, res) => {
  const pid = pidOf(req);
  if (pid === null) return bad(res, '项目 id 无效');
  db.prepare("UPDATE projects SET status = '归档' WHERE id = ?").run(pid);
  const row = db
    .prepare('SELECT * FROM projects WHERE id = ?')
    .get(pid) as ProjectRow | undefined;
  if (!row) return res.status(404).json({ error: '项目不存在' });
  res.json(projectDTO(row));
});

apiRouter.post('/projects/:id/restore', requireAuth, requireAdmin, (req, res) => {
  const pid = pidOf(req);
  if (pid === null) return bad(res, '项目 id 无效');
  db.prepare("UPDATE projects SET status = '启用' WHERE id = ?").run(pid);
  const row = db
    .prepare('SELECT * FROM projects WHERE id = ?')
    .get(pid) as ProjectRow | undefined;
  if (!row) return res.status(404).json({ error: '项目不存在' });
  res.json(projectDTO(row));
});

/** 删除项目配置与成员关系；跑机/机器数据保留为遗留数据（与原多维表格行为一致） */
apiRouter.delete('/projects/:id', requireAuth, requireAdmin, (req, res) => {
  const pid = pidOf(req);
  if (pid === null) return bad(res, '项目 id 无效');
  db.transaction(() => {
    db.prepare('DELETE FROM project_members WHERE project_id = ?').run(pid);
    db.prepare('DELETE FROM projects WHERE id = ?').run(pid);
  })();
  res.json({ ok: true });
});

/* ------------------------------ 跑机记录 ------------------------------ */

function guardMember(req: Request, res: Response): number | null {
  const pid = pidOf(req);
  if (pid === null) {
    bad(res, '项目 id 无效');
    return null;
  }
  if (!isProjectMember(req.user!, pid)) {
    res.status(403).json({ error: '不是该项目成员' });
    return null;
  }
  return pid;
}

apiRouter.get('/projects/:id/runs', requireAuth, (req, res) => {
  const pid = guardMember(req, res);
  if (pid === null) return;
  const ended = db
    .prepare(
      "SELECT data FROM runs WHERE project_id = ? AND status IN ('completed','aborted')"
    )
    .all(pid) as { data: string }[];
  const active = db
    .prepare(
      "SELECT data FROM runs WHERE project_id = ? AND status IN ('running','paused')"
    )
    .all(pid) as { data: string }[];
  const parse = (rows: { data: string }[]) =>
    rows.map((r) => JSON.parse(r.data) as IRunRecord);
  const snapshot: IRunsSnapshot = {
    runs: parse(ended),
    activeRuns: parse(active),
  };
  res.json(snapshot);
});

/** 10s 轻量轮询：仅进行中记录 */
apiRouter.get('/projects/:id/runs/active', requireAuth, (req, res) => {
  const pid = guardMember(req, res);
  if (pid === null) return;
  const active = db
    .prepare(
      "SELECT data FROM runs WHERE project_id = ? AND status IN ('running','paused')"
    )
    .all(pid) as { data: string }[];
  const resp: IActiveRunsResponse = {
    activeRuns: active.map((r) => JSON.parse(r.data) as IRunRecord),
  };
  res.json(resp);
});

/** 批量新增/更新（整条 upsert；addRuns 完结批量写 / addActiveRuns 活动任务上云共用） */
apiRouter.post('/projects/:id/runs', requireAuth, (req, res) => {
  const pid = guardMember(req, res);
  if (pid === null) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const runs = Array.isArray(body.runs) ? body.runs : [];
  const valid = runs.filter(validRun);
  if (valid.length !== runs.length) return bad(res, '存在非法记录');
  const ts = now();
  db.transaction(() => {
    for (const run of valid) upsertRun(pid, run, ts);
  })();
  res.json({ ok: true, count: valid.length });
});

/** 单条更新（暂停/恢复/完结/编辑/接手）：整条覆盖，last-write-wins */
apiRouter.patch('/runs/:id', requireAuth, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const run = body.run;
  if (!validRun(run)) return bad(res, '记录格式非法');
  const existing = db
    .prepare('SELECT project_id FROM runs WHERE id = ?')
    .get(run.id) as { project_id: number } | undefined;
  const pid =
    existing?.project_id ??
    (Number.isInteger(Number(body.projectId))
      ? Number(body.projectId)
      : null);
  if (pid === null) return bad(res, '缺少 projectId');
  if (!isProjectMember(req.user!, pid)) {
    return res.status(403).json({ error: '不是该项目成员' });
  }
  upsertRun(pid, run, now());
  res.json({ ok: true });
});

apiRouter.delete('/runs', requireAuth, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const ids = Array.isArray(body.ids)
    ? body.ids.filter((x): x is string => typeof x === 'string')
    : [];
  if (ids.length === 0) return bad(res, 'ids 不能为空');
  const user = req.user!;
  for (const id of ids) {
    const row = db
      .prepare('SELECT project_id FROM runs WHERE id = ?')
      .get(id) as { project_id: number } | undefined;
    if (row && !isProjectMember(user, row.project_id)) {
      return res.status(403).json({ error: '不是该项目成员' });
    }
  }
  const del = db.prepare('DELETE FROM runs WHERE id = ?');
  db.transaction(() => {
    for (const id of ids) del.run(id);
  })();
  res.json({ ok: true });
});

/* ------------------------------ 机器登记 ------------------------------ */

apiRouter.get('/projects/:id/machines', requireAuth, (req, res) => {
  const pid = guardMember(req, res);
  if (pid === null) return;
  const rows = db
    .prepare('SELECT data FROM machines WHERE project_id = ?')
    .all(pid) as { data: string }[];
  res.json({
    machines: rows.map((r) => JSON.parse(r.data) as IMachineInfo),
  });
});

/** 批量登记/upsert：同项目内编号重复（不同 id）的机器跳过（与原云端行为一致） */
apiRouter.post('/projects/:id/machines', requireAuth, (req, res) => {
  const pid = guardMember(req, res);
  if (pid === null) return;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const list = Array.isArray(body.machines) ? body.machines : [];
  const valid = list.filter(validMachine);
  if (valid.length !== list.length) return bad(res, '存在非法机器数据');
  // SN 全局唯一：逐条查重（排除本条自身 id，支持 upsert 场景）
  for (const m of valid) {
    const dup = findSnDuplicate(m.sn, m.id);
    if (dup) {
      return res.status(409).json({
        error: `SN ${m.sn.trim()} 已登记（机器 ${dup.machineId}），请检查输入的 SN`,
      });
    }
  }
  const ts = now();
  db.transaction(() => {
    for (const m of valid) upsertMachine(pid, m, ts);
  })();
  res.json({ ok: true, count: valid.length });
});

apiRouter.patch('/machines/:id', requireAuth, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const machine = body.machine;
  if (!validMachine(machine)) return bad(res, '机器数据格式非法');
  const existing = db
    .prepare('SELECT project_id FROM machines WHERE id = ?')
    .get(machine.id) as { project_id: number } | undefined;
  const pid =
    existing?.project_id ??
    (Number.isInteger(Number(body.projectId))
      ? Number(body.projectId)
      : null);
  if (pid === null) return bad(res, '缺少 projectId');
  if (!isProjectMember(req.user!, pid)) {
    return res.status(403).json({ error: '不是该项目成员' });
  }
  const snDup = findSnDuplicate(machine.sn, machine.id);
  if (snDup) {
    return res.status(409).json({
      error: `SN ${machine.sn.trim()} 已登记（机器 ${snDup.machineId}），请检查输入的 SN`,
    });
  }
  upsertMachine(pid, machine, now());
  res.json({ ok: true });
});

apiRouter.delete('/machines', requireAuth, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const ids = Array.isArray(body.ids)
    ? body.ids.filter((x): x is string => typeof x === 'string')
    : [];
  if (ids.length === 0) return bad(res, 'ids 不能为空');
  const user = req.user!;
  for (const id of ids) {
    const row = db
      .prepare('SELECT project_id FROM machines WHERE id = ?')
      .get(id) as { project_id: number } | undefined;
    if (row && !isProjectMember(user, row.project_id)) {
      return res.status(403).json({ error: '不是该项目成员' });
    }
  }
  const del = db.prepare('DELETE FROM machines WHERE id = ?');
  db.transaction(() => {
    for (const id of ids) del.run(id);
  })();
  res.json({ ok: true });
});

/* ------------------------------ 机器 DeviceID 查询（外部平台代理） ------------------------------ */

apiRouter.post('/device-lookup', requireAuth, async (req, res) => {
  const sn = str((req.body ?? {}).sn);
  if (!sn) return bad(res, '缺少 SN');
  try {
    const result = await lookupDeviceBySn(sn);
    res.json(result);
  } catch (error) {
    const status = (error as { status?: number }).status ?? 502;
    const msg = error instanceof Error ? error.message : 'DeviceID 查询失败';
    res.status(status).json({ error: msg });
  }
});

/* ------------------------------ 备份/恢复（工具管理员） ------------------------------ */

apiRouter.get('/admin/export', requireAuth, requireAdmin, (_req, res) => {
  const dump: IAdminExport = {
    exportedAt: now(),
    users: db.prepare('SELECT * FROM users').all() as Record<string, unknown>[],
    projects: db
      .prepare('SELECT * FROM projects')
      .all() as Record<string, unknown>[],
    project_members: db
      .prepare('SELECT * FROM project_members')
      .all() as Record<string, unknown>[],
    machines: db
      .prepare('SELECT * FROM machines')
      .all() as Record<string, unknown>[],
    runs: db.prepare('SELECT * FROM runs').all() as Record<string, unknown>[],
  };
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="poolbot-backup-${new Date(dump.exportedAt)
      .toISOString()
      .slice(0, 10)}.json"`
  );
  res.json(dump);
});

apiRouter.post('/admin/import', requireAuth, requireAdmin, (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const data = (body.data ?? body) as Partial<IAdminExport>;
  const tables = [
    'users',
    'projects',
    'project_members',
    'machines',
    'runs',
  ] as const;
  for (const t of tables) {
    if (!Array.isArray(data[t])) return bad(res, `备份文件缺少 ${t} 数据`);
  }
  // 旧备份可能缺少 phone_info 列，补齐默认值（否则导入时缺绑定参数报错）
  data.users = (data.users as Record<string, unknown>[]).map((r) => ({
    ...r,
    phone_info: typeof r.phone_info === 'string' ? r.phone_info : '{}',
  }));
  db.transaction(() => {
    db.prepare('DELETE FROM runs').run();
    db.prepare('DELETE FROM machines').run();
    db.prepare('DELETE FROM project_members').run();
    db.prepare('DELETE FROM projects').run();
    db.prepare('DELETE FROM users').run();
    const insert = (table: keyof IAdminExport, keys: string[]) => {
      const stmt = db.prepare(
        `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys
          .map((k) => '@' + k)
          .join(', ')})`
      );
      for (const row of data[table] as Record<string, unknown>[]) {
        stmt.run(row);
      }
    };
    insert('users', [
      'id',
      'username',
      'password_hash',
      'display_name',
      'role',
      'phone_info',
      'created_at',
    ]);
    insert('projects', [
      'id',
      'name',
      'status',
      'clean_modes',
      'abort_tags',
      'created_at',
    ]);
    insert('project_members', ['project_id', 'user_id', 'is_admin']);
    insert('machines', ['id', 'project_id', 'machine_id', 'data', 'updated_at']);
    insert('runs', [
      'id',
      'project_id',
      'machine_id',
      'status',
      'started_at',
      'ended_at',
      'data',
      'updated_at',
    ]);
  })();
  res.json({ ok: true });
});
