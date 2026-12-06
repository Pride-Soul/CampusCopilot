import type { Request, Response } from 'express';
import { getPluginsPayload } from './registry';
import { getState } from './store';

type Client = { res: Response; device: 'pc' | 'mobile' | 'watch' };

const clients = new Set<Client>();
let pingTimer: NodeJS.Timeout | null = null;

function frame(event: string, payload: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function deviceOf(raw: unknown): 'pc' | 'mobile' | 'watch' {
  const value = String(raw || '');
  return value === 'mobile' || value === 'watch' ? value : 'pc';
}

function startPing(): void {
  if (pingTimer) return;
  pingTimer = setInterval(() => {
    const chunk = frame('ping', Date.now());
    for (const client of [...clients]) {
      try {
        client.res.write(chunk);
      } catch {
        clients.delete(client);
      }
    }
    if (clients.size === 0) stopPing();
  }, 10000);
}

function stopPing(): void {
  if (!pingTimer) return;
  clearInterval(pingTimer);
  pingTimer = null;
}

export function broadcast(
  event: 'state' | 'plugins' | 'toast' | 'presence' | 'ping',
  payload: unknown,
): void {
  const chunk = frame(event, payload);
  for (const client of [...clients]) {
    try {
      client.res.write(chunk);
    } catch {
      clients.delete(client);
    }
  }
}

function broadcastPresence(): void {
  const presence = { total: clients.size, pc: 0, mobile: 0, watch: 0 };
  for (const client of clients) presence[client.device] += 1;
  broadcast('presence', presence);
}

/**
 * GET /api/events?device=pc|mobile|watch
 * 建连后依次发送 plugins、state、presence，之后每 10 秒发一次具名 ping。
 */
export function sseHandler(req: Request, res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const client: Client = { res, device: deviceOf(req.query.device) };
  clients.add(client);
  startPing();

  try {
    res.write(frame('plugins', getPluginsPayload()));
    res.write(frame('state', getState()));
  } catch {
    // 客户端已断开
  }
  broadcastPresence();

  req.on('close', () => {
    clients.delete(client);
    broadcastPresence();
    if (clients.size === 0) stopPing();
  });
}
