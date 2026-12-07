import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getPluginsPayload, loadAll } from './registry';
import { deleteGeneratedPlugin, getState, importProviderData, resetAll, runAction, setLayout, syncPhoneData } from './store';
import type { Device } from '../shared/types';
import { broadcast, sseHandler } from './bus';
import { startAutomation } from './automation';
import { transcribe } from './voice';

const app = express();

// 安卓 App 的页面来自 https://appassets.androidplatform.net，实时同步时直接跨域调这里的 /api
const PHONE_APP_ORIGIN = 'https://appassets.androidplatform.net';
app.use('/api', (req, res, next) => {
  if (req.headers.origin !== PHONE_APP_ORIGIN) return next();
  res.setHeader('Access-Control-Allow-Origin', PHONE_APP_ORIGIN);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

// 语音转写音频上限 4MB，base64 后体积更大，这里留出余量
app.use(express.json({ limit: '6mb' }));

// 启动时确保运行时目录存在（SPEC 9.4）
for (const dir of ['server/data', 'plugins/generated']) {
  fs.mkdirSync(path.resolve(process.cwd(), dir), { recursive: true });
}

function fail(res: express.Response, error: unknown): void {
  const message = error instanceof Error && error.message ? error.message : '请求处理失败';
  res.status(400).json({ ok: false, error: message });
}

loadAll();

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/plugins', (_req, res) => {
  try {
    res.json(getPluginsPayload());
  } catch (error) {
    fail(res, error);
  }
});

app.get('/api/state', (_req, res) => {
  try {
    res.json(getState());
  } catch (error) {
    fail(res, error);
  }
});

app.post('/api/plugins/:id/actions/:action', (req, res) => {
  try {
    const body = req.body || {};
    const params = body.params && typeof body.params === 'object' ? body.params : {};
    const source = ['pc', 'mobile', 'watch', 'ai'].includes(body.source) ? body.source : 'pc';
    res.json({ ok: true, state: runAction(req.params.id, req.params.action, params, source) });
  } catch (error) {
    fail(res, error);
  }
});

app.delete('/api/plugins/:id', (req, res) => {
  try {
    const source = ['pc', 'mobile', 'watch'].includes(String(req.query.source)) ? (req.query.source as Device) : 'pc';
    res.json({ ok: true, state: deleteGeneratedPlugin(req.params.id, source) });
  } catch (error) {
    fail(res, error);
  }
});

app.post('/api/layout', (req, res) => {
  try {
    const body = req.body || {};
    res.json({ ok: true, state: setLayout(body, body.source) });
  } catch (error) {
    fail(res, error);
  }
});

app.post('/api/providers/:id/import', (req, res) => {
  try {
    const body = req.body || {};
    if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
      throw new Error('缺少 data 字段');
    }
    res.json({ ok: true, state: importProviderData(req.params.id, body.data, body.source) });
  } catch (error) {
    fail(res, error);
  }
});

app.post('/api/phone-sync', (req, res) => {
  try {
    res.json({ ok: true, ...syncPhoneData(req.body) });
  } catch (error) {
    fail(res, error);
  }
});

app.post('/api/voice/asr', async (req, res) => {
  try {
    const body = req.body || {};
    if (typeof body.audio !== 'string' || !body.audio) throw new Error('缺少音频数据');
    const text = await transcribe(body.audio, typeof body.format === 'string' ? body.format : 'wav');
    res.json({ ok: true, text });
  } catch (error) {
    fail(res, error);
  }
});

app.post('/api/reset', (_req, res) => {
  try {
    res.json({ ok: true, state: resetAll() });
  } catch (error) {
    fail(res, error);
  }
});

app.get('/api/lan', (_req, res) => {
  try {
    const urls: string[] = [];
    for (const list of Object.values(os.networkInterfaces())) {
      for (const info of list || []) {
        if (info.family === 'IPv4' && !info.internal) urls.push(`http://${info.address}:5173`);
      }
    }
    res.json({ urls });
  } catch (error) {
    fail(res, error);
  }
});

app.get('/api/events', sseHandler);

// AI 模块动态加载：失败时其余功能照常运行（SPEC 9.4）
try {
  const ai = await import('./ai/router');
  app.use('/api/ai', ai.default);
} catch (e) {
  console.error('[AI 模块加载失败，其余功能正常运行]', e);
  app.use('/api/ai', (_req, res) => {
    res.status(503).json({ ok: false, error: 'AI 模块暂不可用' });
  });
}

// 统一错误返回，避免单个坏请求让服务器崩溃
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[请求处理失败]', err);
  res.status(400).json({ ok: false, error: '请求处理失败' });
});

// 初始化状态，确保 store.json 与所有插件数据就绪
getState();

// 插件自动化：定时 / 事件 / 条件触发
startAutomation();

// 插件目录热重载：300ms 防抖，重载后补齐数据并广播
let reloadTimer: NodeJS.Timeout | null = null;
const scheduleReload = () => {
  if (reloadTimer) clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    reloadTimer = null;
    try {
      loadAll();
      const snapshot = getState();
      broadcast('plugins', getPluginsPayload());
      broadcast('state', snapshot);
    } catch (error) {
      console.error('[插件热重载失败]', error);
    }
  }, 300);
};

for (const dir of ['plugins', 'plugins/generated', 'presets']) {
  try {
    fs.watch(path.resolve(process.cwd(), dir), scheduleReload);
  } catch (error) {
    console.error(`[监听目录失败] ${dir}`, error);
  }
}

// 派生字段每分钟检查一次，有变化就广播
let lastSnapshot = JSON.stringify(getState().data);
setInterval(() => {
  try {
    const data = getState().data;
    const snapshot = JSON.stringify(data);
    if (snapshot !== lastSnapshot) {
      lastSnapshot = snapshot;
      broadcast('state', getState());
    }
  } catch (error) {
    console.error('[派生字段刷新失败]', error);
  }
}, 60000);

const port = Number(process.env.API_PORT || 3001);

app.listen(port, () => {
  console.log(`[LifeOS] 后端已启动：http://localhost:${port}`);
});
