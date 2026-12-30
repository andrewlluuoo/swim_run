import {
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { db, DATA_DIR, type UserRow } from './db';

/* ------------------------------ 密码哈希 ------------------------------ */

/** scrypt 哈希（node:crypto，零额外依赖），格式 `salt:hash`（hex） */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return (
    candidate.length === expected.length && timingSafeEqual(candidate, expected)
  );
}

/* ------------------------------ JWT ------------------------------ */

/** 密钥：优先环境变量 JWT_SECRET；否则持久化到数据目录（重启后 token 不失效） */
let JWT_SECRET = (process.env.JWT_SECRET ?? '').trim();
if (!JWT_SECRET) {
  const secretFile = path.join(DATA_DIR, '.jwt-secret');
  if (existsSync(secretFile)) {
    JWT_SECRET = readFileSync(secretFile, 'utf8').trim();
  } else {
    JWT_SECRET = randomBytes(32).toString('hex');
    writeFileSync(secretFile, JWT_SECRET, 'utf8');
  }
}

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
}

function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role === 'admin' ? 'admin' : 'user',
  };
}

export function getUserRow(id: number): UserRow | undefined {
  return db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(id) as UserRow | undefined;
}

export function signToken(user: AuthUser): string {
  return jwt.sign({ uid: user.id }, JWT_SECRET, { expiresIn: '30d' });
}

/* ------------------------------ 中间件 ------------------------------ */

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/** 解析并校验请求中的 Bearer token，返回最新用户（role 实时读库） */
function authenticate(req: Request): AuthUser | null {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET) as { uid?: unknown };
    const uid = Number(payload?.uid);
    if (!Number.isInteger(uid)) return null;
    const row = getUserRow(uid);
    return row ? toAuthUser(row) : null;
  } catch {
    return null;
  }
}

/** 要求已登录 */
export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const user = authenticate(req);
  if (!user) {
    res.status(401).json({ error: '未登录或登录已过期' });
    return;
  }
  req.user = user;
  next();
}

/** 要求工具管理员（首个注册用户） */
export function requireAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ error: '需要工具管理员权限' });
    return;
  }
  next();
}

/** 是否项目成员（工具管理员天然有全部项目的访问权） */
export function isProjectMember(user: AuthUser, projectId: number): boolean {
  if (user.role === 'admin') return true;
  const row = db
    .prepare(
      'SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?'
    )
    .get(projectId, user.id);
  return !!row;
}

/** 是否项目管理员（工具管理员对所有项目有管理权） */
export function isProjectAdmin(user: AuthUser, projectId: number): boolean {
  if (user.role === 'admin') return true;
  const row = db
    .prepare(
      'SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ? AND is_admin = 1'
    )
    .get(projectId, user.id);
  return !!row;
}
