import express from 'express';

const router = express.Router();

router.get('/status', (_req, res) => {
  res.json({
    ok: true,
    configured: Boolean(process.env.AI_API_KEY),
    model: process.env.AI_MODEL || '',
  });
});

router.post('/chat', (_req, res) => {
  res.status(400).json({ ok: false, error: 'AI 功能开发中' });
});

router.post('/generate-plugin', (_req, res) => {
  res.status(400).json({ ok: false, error: 'AI 功能开发中' });
});

export default router;
