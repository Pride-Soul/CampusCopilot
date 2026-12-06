import { Router, type Request, type Response } from 'express';
import { chat, chatStream } from './chat';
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
  res.json({
    ok: true,
    configured: Boolean(process.env.AI_API_KEY),
    model: process.env.AI_MODEL || '',
  });
});

router.post('/chat', async (req, res) => {
  const message = String(req.body?.message || '');
  const history = req.body?.history || [];

  // 旧调用方式：一次性返回完整 ChatResponse
  if (req.body?.stream !== true) {
    try {
      res.json(await chat(message, history));
    } catch (e) {
      res.json({ ok: false, reply: '', calls: [], error: (e as Error).message });
    }
    return;
  }

  // 流式调用：事件 delta / status / call / done / error
  const sse = openSSE(req, res);
  try {
    for await (const ev of chatStream(message, history)) {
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
