# 泳池机器人跑机计时记录工具

面向泳池清洁机器人测试人员的跑机计时与记录工具：发起跑机 → 实时查看已跑时长与剩余时间（支持多台机器并行、暂停/恢复、到点提醒）→ 记录留存、统计、导出 Excel。多项目隔离（A1/F0 等），多设备实时同步，支持账号登录与三级权限（工具管理员 / 项目管理员 / 普通成员）。

前后端同仓库、可自部署：数据存本机 SQLite 文件，不依赖任何外部平台。

## 功能特性

- **账号体系**：用户名密码注册登录（JWT）；首个注册用户自动成为工具管理员
- **多项目隔离**：项目 = 机型产线；每项目独立的机器登记、跑机记录、清洁模式与终止标签
- **并行计时**：同一时间可对多台机器各自计时，剩余时间大字号展示，到点提示音 + 卡片提醒
- **计时控制**：暂停 / 恢复（暂停不计时）、提前终止（手动中止）、完成；实际时长自动剔除暂停
- **跨设备同步**：10 秒活动记录轮询 + 30 秒全量轮询；他端可"接手"进行中的计时
- **离线兜底**：服务器不可达时自动退回本地记录模式，恢复连接后补写云端
- **跑机记录**：筛选、编辑备注、批量删除、按当前筛选导出 Excel
- **历史数据导入**：一键导入飞书多维表格导出的 xlsx/csv（按"项目"列自动路由，重复导入去重）
- **备份与恢复**：工具管理员可导出全库 JSON 备份、整库恢复
- **看板统计**：累计时长、平均时长、完成率、机器维度汇总与报告导出

## 技术栈

- 前端：React 19 + TypeScript + Vite + Tailwind CSS v4 + shadcn/ui + Zustand-free 自研 Store
- 后端：Node.js 22 + Express 5 + better-sqlite3（SQLite，WAL 模式）+ JWT（jsonwebtoken）
- 共享类型：`shared/api-types.ts`（前后端 DTO 单一来源）
- Excel：xlsx（SheetJS）

## 目录结构

```
├── src/                # 前端源码（页面 / 组件 / store / lib）
├── shared/             # 前后端共享 DTO 类型
├── server/             # 后端（独立 package.json）
│   ├── src/
│   │   ├── index.ts    # Express 入口：/api + 静态托管 ../dist + SPA fallback
│   │   ├── db.ts       # SQLite 建表与查询助手（数据目录由 DATA_DIR 决定）
│   │   ├── auth.ts     # scrypt 密码哈希 + JWT 签发/校验
│   │   └── routes.ts   # auth / projects / runs / machines / users / admin 路由
│   └── data/           # 开发模式数据库目录（生产用 DATA_DIR 指定）
├── Dockerfile          # 多阶段构建：前端 dist + 后端运行时
├── docker-compose.yml  # 一键部署（数据卷挂 ./data）
└── data/               # docker-compose 部署时的 SQLite 数据目录
```

## 本地开发

要求 Node.js ≥ 22（better-sqlite3 原生模块需要）。

```bash
# 后端（终端 1，端口 3100）
cd server
npm install
npm run dev

# 前端（终端 2，端口 5173，/api 自动代理到 3100）
npm install
npm run dev
```

打开 http://localhost:5173 。首个注册的用户自动成为工具管理员（项目管理、备份恢复等能力）。

## 生产部署

### 方式一：Docker（推荐）

```bash
docker compose up -d --build
```

打开 http://<服务器IP>:3100 即可使用。SQLite 数据落在宿主机 `./data/` 目录，升级镜像、重建容器数据不丢；迁移服务器时拷走该目录即可。

### 方式二：裸机 + pm2

```bash
# 1) 构建前端
npm ci
npm run build          # 产出 dist/

# 2) 安装后端生产依赖
cd server
npm ci --omit=dev

# 3) 启动（pm2 托管；也可用 systemd）
PORT=3100 DATA_DIR=/var/lib/poolbot pm2 start node_modules/.bin/tsx --name poolbot -- src/index.ts
pm2 save
```

不使用 pm2 时直接 `PORT=3100 DATA_DIR=./data npm run start`（server 目录内执行）。

环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | 3100 | 服务监听端口 |
| `DATA_DIR` | `server/data`（相对仓库） | SQLite 数据目录，生产环境务必指定到持久化盘 |

## 首次使用与数据说明

- 首个注册用户自动成为**工具管理员**（注册页有提示）；之后注册的均为普通用户
- 工具管理员在「项目管理」中：新建项目（指定项目管理员）、归档/删除项目、**数据备份与恢复**
- 项目管理员维护成员名单（从注册用户勾选）与清洁模式；普通成员发起跑机、查看记录
- **备份**：项目管理 → 数据备份与恢复 → 下载数据备份（全库 JSON）；恢复为整库替换，需输入确认文字
- **历史数据迁移**：跑机记录 → 导入 Excel，选择飞书多维表格导出的 xlsx/csv；按「项目」列自动路由，项目不存在时工具管理员可自动创建；进行中/已暂停记录默认跳过（可勾选按"终止"导入）；同一文件可重复导入，按记录 id 幂等去重
- **忘记密码 / 重置**：停止服务后删除 `DATA_DIR` 下 SQLite 文件（等于清库重置，请先备份），重启后重新注册即可

## 开发命令

```bash
npm run typecheck   # 前端类型检查
npm run build       # 前端构建（vite build → dist/）
cd server && npm run dev   # 后端开发（tsx watch）
```
