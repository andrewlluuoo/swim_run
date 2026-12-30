import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

/** 数据目录：默认 server/data，可用环境变量 DATA_DIR 覆盖（Docker 卷挂载点） */
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(import.meta.dirname, '../data');

mkdirSync(DATA_DIR, { recursive: true });

export const db = new Database(path.join(DATA_DIR, 'poolbot.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  phone_info TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT '启用',
  clean_modes TEXT NOT NULL DEFAULT '[]',
  abort_tags TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS project_members (
  project_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, user_id)
);

-- 机器登记：id 为客户端生成的主键；(project_id, machine_id) 唯一
-- data 存整条 IMachineInfo JSON，与客户端同步模型（整条读写）一致
CREATE TABLE IF NOT EXISTS machines (
  id TEXT PRIMARY KEY,
  project_id INTEGER NOT NULL,
  machine_id TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (project_id, machine_id)
);
CREATE INDEX IF NOT EXISTS idx_machines_project ON machines(project_id);

-- 跑机记录：id 为客户端生成的主键（last-write-wins upsert）
-- data 存整条 IRunRecord JSON；status/started_at/ended_at 冗余列便于过滤
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  project_id INTEGER NOT NULL,
  machine_id TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_runs_project ON runs(project_id);
CREATE INDEX IF NOT EXISTS idx_runs_active ON runs(project_id, status);
`);

// 迁移：老库 users 表补 phone_info 列（幂等）
{
  const cols = db.prepare('PRAGMA table_info(users)').all() as {
    name: string;
  }[];
  if (!cols.some((c) => c.name === 'phone_info')) {
    db.exec(
      `ALTER TABLE users ADD COLUMN phone_info TEXT NOT NULL DEFAULT '{}'`
    );
  }
}

/** 服务端时间戳 */
export const now = (): number => Date.now();

/* ------------------------------ 行类型 ------------------------------ */

export interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  display_name: string;
  role: string;
  phone_info: string;
  created_at: number;
}

export interface ProjectRow {
  id: number;
  name: string;
  status: string;
  clean_modes: string;
  abort_tags: string;
  created_at: number;
}

export interface MemberRow {
  project_id: number;
  user_id: number;
  is_admin: number;
}

export interface MachineRow {
  id: string;
  project_id: number;
  machine_id: string;
  data: string;
  updated_at: number;
}

export interface RunRow {
  id: string;
  project_id: number;
  machine_id: string;
  status: string;
  started_at: number;
  ended_at: number | null;
  data: string;
  updated_at: number;
}
