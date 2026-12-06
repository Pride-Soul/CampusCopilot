import { Router } from 'express';
import { chat } from './chat';
import { generatePlugin } from './generate';

const router = Router();

router.get('/status', (_req, res) => {
  res.json({
    ok: true,
    configured: Boolean(process.env.AI_API_KEY),
    model: process.env.AI_MODEL || '',
  });
});

router.post('/chat', async (req, res) => {
  try {
    res.json(await chat(String(req.body?.message || ''), req.body?.history || []));
  } catch (e) {
    res.json({ ok: false, reply: '', calls: [], error: (e as Error).message });
  }
});

router.post('/generate-plugin', async (req, res) => {
  try {
    res.json(await generatePlugin(String(req.body?.prompt || ''), { install: true }));
  } catch (e) {
    res.json({ ok: false, error: (e as Error).message, attempts: 0 });
  }
});

export default router;
