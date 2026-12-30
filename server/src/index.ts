import './env';
import { existsSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import { apiRouter } from './routes';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '20mb' }));

app.use('/api', apiRouter);

/* 生产模式：静态托管前端产物 + SPA fallback（同源，无 CORS） */
const distDir = path.resolve(import.meta.dirname, '../../dist');
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

/* 统一错误出口 */
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error('[poolbot-server] 未捕获错误:', err);
    res.status(500).json({ error: '服务器内部错误' });
  }
);

const PORT = Number(process.env.PORT ?? 3100);
app.listen(PORT, () => {
  console.log(`[poolbot-server] http://localhost:${PORT}`);
});
