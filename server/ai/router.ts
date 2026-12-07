import { Router, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { AiCallResult, ThinkMode } from '../../shared/types';
import { chat, chatStream } from './chat';
import { clearAiConfig, explainAiError, normalizeInput, publicAiConfig, saveAiConfig } from './config';
import { listModels, pingLLM } from './llm';
import { generatePlugin, generatePluginStream } from './generate';

const router = Router();

/** 打开 SSE 响应，返回发送函数与客户端断开状态 */
function openSSE(_req: Request, res: Response) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  let closed = false;
  // 必须监听 res：POST 的 req 在 body 读完后会触发 close，会被误判成客户端断开
  res.on('close', () => {
    closed = true;
  });
  return {
    isClosed: () => closed,
    send: (event: string, data: unknown) => {
      if (!closed && !res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
  };
}

router.get('/status', (_req, res) => {
  const cfg = publicAiConfig();
  res.json({ ok: true, configured: cfg.configured, model: cfg.model, deepModel: cfg.modelDeep, source: cfg.source });
});

/* -------------------- AI 配置：网页里手动填 API Key -------------------- */

router.get('/config', (_req, res) => {
  res.json({ ok: true, config: publicAiConfig() });
});

/** 保存；apiKey 留空表示沿用当前的 Key（只改模型或地址） */
router.post('/config', (req, res) => {
  try {
    if (req.body?.clear === true) {
      clearAiConfig();
    } else {
      saveAiConfig(normalizeInput(req.body));
    }
    res.json({ ok: true, config: publicAiConfig() });
  } catch (e) {
    res.json({ ok: false, error: (e as Error).message });
  }
});

/** 用表单里的 Key 和地址拉模型列表，不保存 */
router.post('/config/models', async (req, res) => {
  try {
    const cfg = normalizeInput({ ...req.body, model: req.body?.model || 'placeholder' });
    res.json({ ok: true, models: await listModels(cfg) });
  } catch (e) {
    res.json({ ok: false, error: explainAiError(e), models: [] });
  }
});

/** 用表单里的配置试连一次，不保存 */
router.post('/config/test', async (req, res) => {
  const started = Date.now();
  try {
    const cfg = normalizeInput(req.body);
    const reply = await pingLLM(cfg);
    res.json({ ok: true, ms: Date.now() - started, reply: reply.slice(0, 40) });
  } catch (e) {
    res.json({ ok: false, ms: Date.now() - started, error: explainAiError(e) });
  }
});

/* -------------------- 对话历史跨端同步 -------------------- */

interface HistoryMessage {
  uid: string;
  role: 'user' | 'ai';
  text: string;
  at: number;
  calls?: AiCallResult[];
  mode?: ThinkMode;
  ms?: number;
  error?: boolean;
}

const HISTORY_FILE = path.resolve(process.cwd(), 'server/data/chat-history.json');
const MAX_HISTORY = 60;

function isHistoryMessage(value: any): value is HistoryMessage {
  return (
    !!value &&
    typeof value.uid === 'string' &&
    value.uid.length > 0 &&
    (value.role === 'user' || value.role === 'ai') &&
    typeof value.text === 'string' &&
    typeof value.at === 'number' &&
    Number.isFinite(value.at)
  );
}

function readHistory(): HistoryMessage[] {
  try {
    const raw = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
    return Array.isArray(raw?.messages) ? raw.messages.filter(isHistoryMessage).slice(-MAX_HISTORY) : [];
  } catch {
    return [];
  }
}

function normalizeMessage(raw: any): HistoryMessage | null {
  if (!isHistoryMessage(raw)) return null;
  const message: HistoryMessage = {
    uid: raw.uid.slice(0, 80),
    role: raw.role,
    text: raw.text.slice(0, 4000),
    at: raw.at,
  };
  if (Array.isArray(raw.calls)) {
    message.calls = raw.calls.filter(
      (call: any) => call && typeof call.plugin === 'string' && typeof call.action === 'string',
    );
  }
  if (raw.mode === 'fast' || raw.mode === 'balanced' || raw.mode === 'deep') message.mode = raw.mode;
  if (typeof raw.ms === 'number' && Number.isFinite(raw.ms)) message.ms = raw.ms;
  if (raw.error === true) message.error = true;
  return message;
}

function writeHistory(messages: HistoryMessage[]): void {
  fs.mkdirSync(path.dirname(HISTORY_FILE), { recursive: true });
  fs.writeFileSync(HISTORY_FILE, JSON.stringify({ updatedAt: Date.now(), messages }, null, 2), 'utf8');
}

/** 拉取所有端共享的对话历史 */
router.get('/history', (_req, res) => {
  try {
    res.json({ ok: true, messages: readHistory() });
  } catch (e) {
    res.json({ ok: false, error: (e as Error).message, messages: [] });
  }
});

/** 合并上报本地消息：按 uid 去重，服务端最多保留 60 条 */
router.post('/history', (req, res) => {
  try {
    const incoming = Array.isArray(req.body?.messages) ? req.body.messages.slice(-MAX_HISTORY) : [];
    const byUid = new Map(readHistory().map((message) => [message.uid, message]));
    for (const raw of incoming) {
      const message = normalizeMessage(raw);
      if (message) byUid.set(message.uid, message);
    }
    const messages = [...byUid.values()].sort((a, b) => a.at - b.at).slice(-MAX_HISTORY);
    writeHistory(messages);
    res.json({ ok: true, messages });
  } catch (e) {
    res.json({ ok: false, error: (e as Error).message });
  }
});

/** 清空所有端共享的对话历史 */
router.delete('/history', (_req, res) => {
  try {
    writeHistory([]);
    res.json({ ok: true, messages: [] });
  } catch (e) {
    res.json({ ok: false, error: (e as Error).message });
  }
});

router.post('/chat', async (req, res) => {
  const message = String(req.body?.message || '');
  const history = req.body?.history || [];
  const rawMode = req.body?.mode;
  const mode: ThinkMode = rawMode === 'fast' || rawMode === 'deep' ? rawMode : 'balanced';

  // 旧调用方式：一次性返回完整 ChatResponse
  if (req.body?.stream !== true) {
    try {
      res.json(await chat(message, history, mode));
    } catch (e) {
      res.json({ ok: false, reply: '', calls: [], error: explainAiError(e) });
    }
    return;
  }

  // 流式调用：事件 delta / status / call / done / error
  const sse = openSSE(req, res);
  try {
    for await (const ev of chatStream(message, history, mode)) {
      if (sse.isClosed()) break;
      sse.send(ev.type, ev);
    }
  } catch (e) {
    sse.send('error', { error: (e as Error).message });
  } finally {
    res.end();
  }
});

router.post('/generate-plugin', async (req, res) => {
  const prompt = String(req.body?.prompt || '');

  if (req.body?.stream !== true) {
    try {
      res.json(await generatePlugin(prompt, { install: true }));
    } catch (e) {
      res.json({ ok: false, error: (e as Error).message, attempts: 0 });
    }
    return;
  }

  // 流式调用：事件 status / progress / done / error
  const sse = openSSE(req, res);
  try {
    for await (const ev of generatePluginStream(prompt, { install: true })) {
      if (sse.isClosed()) break;
      sse.send(ev.type, ev);
    }
  } catch (e) {
    sse.send('error', { error: (e as Error).message });
  } finally {
    res.end();
  }
});

export default router;
