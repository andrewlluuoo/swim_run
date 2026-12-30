# syntax=docker/dockerfile:1
# 泳池机器人跑机计时工具：多阶段构建（前端 dist + 后端运行时）
# 构建：docker compose up -d --build（或 docker build -t poolbot .）

# ---------- 阶段 1：前端构建（vite build → /app/dist） ----------
FROM node:22-bookworm-slim AS web-build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts index.html ./
COPY src ./src
COPY shared ./shared
COPY public ./public
RUN npm run build

# ---------- 阶段 2：后端生产依赖（better-sqlite3 原生模块，与运行镜像同为 glibc） ----------
FROM node:22-bookworm-slim AS server-deps
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

# ---------- 阶段 3：运行 ----------
FROM node:22-bookworm-slim
WORKDIR /app/server
ENV NODE_ENV=production
# 服务端口与 SQLite 数据目录（数据目录建议挂卷持久化）
ENV PORT=3100 \
    DATA_DIR=/data
COPY --from=server-deps /app/server/node_modules ./node_modules
COPY server/src ./src
# 后端以相对路径引用共享类型（../shared），前端构建产物由静态托管读取（../../dist）
COPY shared /app/shared
COPY --from=web-build /app/dist /app/dist
EXPOSE 3100
CMD ["./node_modules/.bin/tsx", "src/index.ts"]
