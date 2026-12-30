# 泳池跑机计时工具 — 全栈化改造实施计划

## 背景与目标

应用原为飞书妙搭平台导出的纯前端工具（React 19 + Vite + TS + Tailwind v4 + shadcn/ui），
数据通过 3 个 feishu-bitable 插件同步到飞书多维表格，用户身份来自飞书，活动计时存本机
scopedStorage。目标：改造为**可自部署的全栈项目**，摆脱飞书平台依赖：

- 后端 Node.js + Express + SQLite（better-sqlite3），前后端同仓库
- 账号密码登录（JWT），首个注册用户自动成为工具管理员；保留原"工具管理员/项目管理员/成员"三级权限模型
- 保留多项目隔离（A1/F0 等）与跨设备实时同步（轮询 + 写队列 + 本地缓存兜底）
- Excel 导入：迁移多维表格历史数据
- 部署：Docker（docker-compose + 数据卷）与裸 Node（pm2/systemd）双支持

**关键洞察**：AppStore 已实现完善的同步状态机（`SyncMode = 'cloud' | 'local'`，云端权威
合并、10s 活动轻量轮询、30s 全量轮询、写失败 pendingSync 本地兜底、takeover 接手、
visibilitychange 刷新）。改造策略 = **保留整套同步状态机，只把同步通道从"飞书插件"换成"自建 API"**。
内部 `mode: 'cloud' | 'local'` 语义保留（= 已连服务器 / 服务器不可达离线兜底），仅改 UI 文案。

## 现状关键文件（改造前必读）

| 文件 | 作用 | 改造 |
|---|---|---|
| `src/lib/cloud-sync.ts` (29KB) | 同步层：capabilityClient 调飞书插件；含行↔记录转换、meta 打包解析（runsFromRows）、IProjectConfig/IRunsSnapshot 类型 | **重写为 `src/lib/api-client.ts`**（fetch 版，函数签名尽量保持）；meta 解析逻辑移植到 Excel 导入模块后再删 |
| `src/store/AppStore.tsx` (51KB, ~1290 行) | 全局状态：projects/runs/machines/cleanModes/abortTags/unsyncedActiveRuns + 全部写操作 + 轮询 | 改造：`useCurrentUserProfile`→登录态；cloudSync.* → apiClient.*；其余同步逻辑原样保留 |
| `src/lib/cloud-config.ts` | 3 个插件 ID + 字段映射 | 删除 |
| `src/lib/run-storage.ts` | IRunRecord 类型 + 本地存储（runs/活动库/cleanModes/abortTags/collapsed/notified）+ playBeep 等 | scopedStorage→本地 storage 封装；类型不变 |
| `src/lib/machine-registry.ts` | IMachineInfo + 本地存储 | scopedStorage→本地 storage 封装 |
| `src/lib/permissions.ts` | isToolAdmin = 硬编码姓名 '罗仁裕' | 改为 role === 'admin'（登录身份）；签名改传 user 对象 |
| `src/components/CloudBanner.tsx` | 顶栏：项目切换/同步状态/重连/项目管理 | 改为 AppHeader：服务器连接状态 + 当前用户 + 退出登录 |
| `src/components/Layout.tsx` | initializing 屏 + cloud 无项目时 ProjectPicker | 加登录 gate；文案改"正在连接服务器…" |
| `src/components/ProjectManagerDialog.tsx` (26KB) | 项目 CRUD、成员/管理员名单（文本输入姓名）、清洁模式/终止标签 | 成员/管理员改为从用户列表多选 |
| `src/components/ProjectPicker.tsx` | cloud 模式选项目 | 保留 |
| `src/pages/TimerPage/*` | 计时主页面（含 takeover 接手 UI、LegacyRunDialog 迁移引导） | 移除 `@lark-apaas` scopedStorage import；takeover/迁移逻辑保留 |
| `src/lib/run-export.ts` / `run-stats.ts` / `run-format.ts` | Excel 导出/统计 | 不动 |
| `src/pages/DashboardPage/*` | 看板 + 报告导出 | export-report.ts 里 logger import 替换 |

## 平台依赖清单（全部移除）

- `@lark-apaas/client-toolkit-lite`：scopedStorage（AppStore/machine-registry/run-storage/cloud-sync/TimerPage）、useCurrentUserProfile（AppStore）、logger、capabilityClient（cloud-sync）、AppContainer+ErrorRender（index.tsx）、`styles.css`（index.css import）
- `@lark-apaas/coding-preset-vite-react`：vite.config.ts defineConfig
- `@lark-apaas/coding-presets-react`：tsconfig.app.json extends、eslint.config.mjs presets
- `@official-plugins/feishu-bitable`：package.json actionPlugins 段
- 删除文件：`scripts/dev.mjs`（lsof Unix-only）、`scripts/build.sh`（妙搭部署产物结构）、`.spark_project`、`.spark/`、`shared/plugin-types.ts`、`shared/capabilities/`（src 无引用）、`src/lib/cloud-config.ts`
- `index.html`：移除字节跳动 favicon 外链（public/favicon.svg 已存在）
- 所有主题 CSS 变量在 `src/tailwind-theme.css`，与 lark styles.css 无关，移除安全

## 目标架构

```
new_pro/                       # 前端留在根目录（现有工具链不动）
├── src/                       # 前端源码
├── shared/api-types.ts        # 新建：前后端共享 DTO 类型
├── server/                    # 新建：后端（独立 package.json）
│   ├── package.json           # deps: express better-sqlite3 jsonwebtoken；dev: tsx @types/*
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts           # Express 入口：/api + 静态托管 ../dist + SPA fallback
│       ├── db.ts              # better-sqlite3 建表 + 通用查询助手
│       ├── auth.ts            # scrypt 密码哈希(node:crypto) + JWT 签发/校验中间件
│       └── routes.ts          # auth/projects/runs/machines/users 路由
├── Dockerfile                 # 多阶段：build 前端+后端 → node:22-alpine 运行
├── docker-compose.yml         # 数据卷挂 ./data（SQLite 文件）
└── README.md                  # 更新为全栈项目说明 + 部署文档
```

## 数据库 Schema（SQLite，启动时 CREATE TABLE IF NOT EXISTS，WAL 模式）

```sql
users(id INTEGER PK, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', created_at INTEGER)
projects(id INTEGER PK, name TEXT UNIQUE NOT NULL, status TEXT NOT NULL DEFAULT '启用',
      clean_modes TEXT NOT NULL DEFAULT '[]', abort_tags TEXT NOT NULL DEFAULT '[]', created_at INTEGER)
      -- clean_modes/abort_tags 存 JSON 数组
project_members(project_id INTEGER, user_id INTEGER, is_admin INTEGER DEFAULT 0,
      PRIMARY KEY(project_id, user_id))
machines(id INTEGER PK, project_id INTEGER NOT NULL, machine_id TEXT NOT NULL,
      stage TEXT, tester TEXT, firmware_version TEXT, dustbin_type TEXT,
      created_at INTEGER, UNIQUE(project_id, machine_id))
runs(id TEXT PK,                      -- 客户端生成的记录 id
      project_id INTEGER NOT NULL, machine_id TEXT NOT NULL,
      tester TEXT, planned_minutes INTEGER, unlimited INTEGER DEFAULT 0,
      started_at INTEGER NOT NULL, ended_at INTEGER, paused_duration_ms INTEGER DEFAULT 0,
      paused_at INTEGER, firmware_version TEXT, pool_id INTEGER, pool_name TEXT,
      dustbin_clean TEXT, dustbin_type TEXT, stage TEXT, clean_mode TEXT,
      status TEXT NOT NULL, initiator TEXT, holder TEXT, abort_reason TEXT, remark TEXT,
      updated_at INTEGER NOT NULL)
```

时间全部存毫秒时间戳（无时区问题）。runs 写入用 `INSERT INTO ... ON CONFLICT(id) DO UPDATE`（last-write-wins，与原多维表格行为一致）。

## API 设计（全部 `/api` 前缀，Authorization: Bearer <token>）

```
POST /api/auth/register   {username, password, displayName}   首个用户自动 role='admin'
POST /api/auth/login      {username, password} → {token, user}
GET  /api/me              → user + 各项目成员关系
GET  /api/users           （任意登录用户；项目管理对话框选人用）
GET  /api/projects        → { projects:[...含 memberIds/adminIds/memberNames/adminNames], archived:[...] }
POST /api/projects        （admin）{name, cleanModes, abortTags, adminIds, memberIds}
PATCH /api/projects/:id   （project admin；admin 不可被非工具管理员改动）
POST /api/projects/:id/archive | /restore | DELETE /api/projects/:id   （admin）
GET  /api/projects/:id/runs         → { runs, activeRuns }（全量）
GET  /api/projects/:id/runs/active  → { activeRuns }（10s 轻量轮询用）
POST /api/projects/:id/runs         {runs:[IRunRecord...]}  批量新增/完结
PATCH /api/runs/:id                 单条更新（暂停/恢复/完结/编辑/接手 holder）
DELETE /api/runs                    {ids:[...]}
GET  /api/projects/:id/machines     → {machines}
POST /api/projects/:id/machines     {machines:[...]}
PATCH /api/machines/:id
DELETE /api/machines                 {ids:[...]}
GET  /api/admin/export               （admin）全库 JSON 备份
POST /api/admin/import               （admin）JSON 恢复（整库替换，需确认）
```

权限中间件：`requireAuth`（JWT）→ `requireAdmin`（工具管理员）→ `requireProjectMember(pid)`（项目成员可读写项目数据；project admin 才能改配置）。

## 前端改造明细

### 1. 基建去平台化
- `src/lib/storage.ts` 新建：`export const scopedStorage`（localStorage + try-catch，接口与原一致：getItem/setItem/removeItem）→ 5 处 import 全部切过来（run-storage、machine-registry、AppStore、TimerPage、api-client 不需要）
- `src/lib/logger.ts` 新建或直接用 console：替换 AppStore、export-report、api-client 里的 logger
- `index.tsx`：删 AppContainer/ErrorRender → 普通 ErrorBoundary + 简单 fallback；`basename` 保留 `process.env.CLIENT_BASE_PATH`（vite define 或 import.meta.env 处理——注意原用 process.env，vite preset 注入的；改为 `import.meta.env.BASE_URL` 由 vite base 决定）
- `index.css`：删 lark styles import 行
- `vite.config.ts`：普通 `import { defineConfig } from 'vite'` + 保留 @/@shared alias + `server.proxy: {'/api': 'http://localhost:3100'}`
- `tsconfig.app.json`：不再 extends lark preset → 标准 Vite react 配置（strict, jsx react-jsx, moduleResolution bundler, types: ["vite/client"] 等）
- `eslint.config.mjs`：换最小可用配置（若引入新 eslint 插件依赖成本高，可先保留 typecheck 为主、eslint 用 @eslint/js+typescript-eslint 最小集）
- `package.json`：scripts → `"dev": "vite"`, `"build": "vite build"`, `"dev:all": concurrently 跑 vite + server`; 删 lark deps、actionPlugins、coding-preset devDeps
- `index.html`：删字节 favicon 外链
- 删除上面平台依赖清单中的文件

### 2. 同步层重写 `src/lib/api-client.ts`（替代 cloud-sync.ts）
- **移植前先读原 cloud-sync.ts 的 runsFromRows/meta 解析**（Excel 导入要用）
- 函数对齐原签名：fetchRuns(projectName)、fetchActiveRuns(projectName)、addRuns、addActiveRuns、updateRunRow(recordId,...)（原按云端行 id → 现在直接用记录 id PATCH）、findRunRowId 可删（id 即主键）、deleteRunRows(ids)（原传云端行 id → 现在传记录 id）、fetchMachines、addMachines、updateMachineRows、deleteMachineRows、fetchAllProjectRows→fetchProjects、projectsFromRows 内联、initDefaultProjects（服务端 seed 默认 A1/F0 项目或客户端判断后建）、upsertProject、setProjectStatus、deleteProjectRow
- IRunsSnapshot = { runs, activeRuns, idMap } —— idMap 现在恒等映射（Map(recordId→recordId)），**AppStore 引用 idMap 的地方（runIdMapRef/machineIdMapRef）改为直接用记录 id**，简化
- token 管理：`src/lib/auth.ts`（loadToken/saveToken/clearToken）；fetch 包装器自动带 token、401 时清 token 并广播跳登录
- 项目名 → projectId 映射：API 路径用 id；store 内部仍以 name 为 currentProject 主键亦可，但更稳妥改为 id 为主键、name 仅展示（实施时统一为 **project id**，减少重名问题；LAST_PROJECT_KEY 存 id）

### 3. AppStore 改造（保持整体结构，最小 diff）
- 删 `useCurrentUserProfile`：`me` 状态 = { id, displayName, role }；未登录 → `authStatus: 'loggedOut'`，Layout 渲染 LoginPage
- `initCloud` → `initServer`：GET /api/me → GET /api/projects → 其余流程（last project / 唯一成员项目自动进入 / 缓存秒开 / 后台刷新）原样保留
- `retryCloud` 保留（重新连接服务器）
- `withCloudWrite` 写队列、pendingSync、unsyncedActiveRuns、LegacyRunDialog、takeoverRun、ensureMachineFree 全保留（改调 api-client）
- `saveProjectConfig/archive/restore/delete`：isToolAdmin/isProjectAdmin 改用 me.role / project.adminIds.includes(me.id)
- 轮询、指纹短路、visibilitychange 逻辑不动
- `userName` 状态 → `me.displayName`（下游只用于展示与 tester 预填，注意 NewRunFormSection 的 tester 来自机器登记的 tester 字段，不强依赖 userName）

### 4. 登录页 `src/pages/LoginPage/`
- 登录/注册双 Tab；注册显示"首个注册用户将成为工具管理员"
- 成功后 saveToken → 重试 initServer；错误 toast

### 5. UI 文案与组件调整
- CloudBanner → 改名内容：Badge "本地模式"→"离线模式"；"数据仅存本设备，点击重连云端"→"…点击重连服务器"；右上加当前用户 + 退出登录按钮
- Layout：initializing 文案"正在连接服务器…"；未登录 → LoginPage；已登录无项目 → ProjectPicker
- ProjectManagerDialog：成员/管理员名单从 GET /api/users 多选（简单 Checkbox 列表或 Popover 多选），不再手输姓名
- TimerPage：`initiator: mode === 'cloud' ? userName...` 保留（displayName）；DueWatcher/notified 逻辑不变
- HistorySection：新增"导入 Excel"入口（详见 §6）

### 6. Excel 导入迁移（`src/lib/bitable-import.ts` 新建 + HistorySection 导入对话框）
- 输入：从多维表格导出的 xlsx（列名 = RUNS_FIELDS 中文列名：项目/机器编号/机器型号/机器阶段/固件版本/开始时间/结束时间/计时秒数/状态/测试结果/操作人/备注）
- 复用原 cloud-sync.ts 的 runsFromRows 行→记录转换（含"测试结果"列打包的元数据 JSON 拆解：tester/poolId/dustbin/cleanMode/plannedMinutes/pausedDurationMs 等）
- 日期解析：xlsx Date 对象或字符串（注意多维表格导出格式 YYYY-MM-DD HH:mm:ss）；状态映射 已完成/手动中止/进行中/已暂停
- 目标项目：按"项目"列自动路由（项目不存在则创建）；进行中记录建议按已结束处理或跳过（用户勾选）
- 写入：POST /api/projects/:id/runs（服务端 upsert 幂等，可重复导入去重——按记录 id；原表无 RID 的行需要生成确定性 id：hash(machineId+startedAt)）
- 预览确认：解析后显示条数/样例 → 确认导入

### 7. 备份/恢复
- 服务端 /api/admin/export|import（全库 JSON）；前端入口放项目管理对话框或 Header 菜单（admin 可见）
- 文档注明：SQLite 文件 `server/data/poolbot.db` 直接复制即备份

## 后端实现要点

- Express 5 + better-sqlite3（同步 API，事务用 db.transaction）+ jsonwebtoken；**密码哈希用 node:crypto scrypt**（零额外依赖）
- 静态托管：`express.static(dist)` + 非 /api 路径 fallback 到 index.html（SPA）；同源无 CORS
- 端口 `PORT`（默认 3100）；DB 路径 `DATA_DIR`（默认 server/data）
- 服务端种子：首个用户注册时 role=admin；可选 env `SEED_ADMIN=用户名:密码`（文档）
- 时间处理：runs 全字段以客户端提交为准（与原架构一致，服务端不重算时间）
- 校验：zod 已在前端依赖里，服务端用轻量手写校验即可（不引 zod 到 server，避免双份）
  —— 或者 server 也用 zod（独立 package.json，互不影响）；实施时选手写最小校验

## 实施顺序

1. **基建去平台化**（前端可编译运行）：storage/logger 封装 → index.tsx/index.css/vite/tsconfig/eslint/package.json → 删平台文件 → `npm install` → `npm run typecheck` 通过（cloud-sync 暂用 stub capabilityClient 占位或同步改造）
   —— 注意：cloud-sync.ts 依赖 capabilityClient，脱离平台运行会 init 失败 → 正好落入现有 local 兜底模式，前端仍可开发调试；因此第 1 步后应用应仍能跑（离线模式）
2. **后端 server/ 全套**：db/auth/routes/index + typecheck + 手测 curl
3. **前端接入 API**：api-client.ts 重写 + AppStore 切换 + 登录页 + Layout gate；vite proxy；双端 dev 联调
4. **UI 完善**：AppHeader 文案、ProjectManagerDialog 用户多选、Excel 导入、备份/恢复入口
5. **部署交付**：Dockerfile、docker-compose.yml、README（部署文档：Docker/裸机 pm2）、`npm run build` + 产物静态托管验证

## 验证清单

- [ ] 前端 `npm run typecheck` + server `npx tsc --noEmit`
- [ ] dev 联调（vite + tsx watch）：注册→登录→建项目→登记机器→发起跑机→暂停/恢复→完成/终止→历史筛选→导出 xlsx→看板→Excel 导入→备份导出/恢复
- [ ] 双开浏览器（普通+隐身）验证：跨设备可见进行中任务、接手 takeover、并发机器占用校验
- [ ] 断网/停后端验证离线兜底 → 恢复后 pendingSync 补写
- [ ] `npm run build` → `node server/dist/index.js` → 浏览器验证 SPA 托管 + 全流程
- [ ] `docker build` 成功（如本机有 Docker）
- [ ] Windows PowerShell 下 `npm run dev` 可用（不再有 lsof）

## 已确认决策（用户拍板）

- 数据库：SQLite（better-sqlite3）
- 登录：账号密码（JWT），首个注册用户=工具管理员
- 部署：Docker 为主 + 裸 Node 文档为辅
- 保留多项目/多设备同步/takeover/离线兜底等全部原能力
