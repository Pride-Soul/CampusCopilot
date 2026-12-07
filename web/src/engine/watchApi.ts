import type { ActivityItem } from '../../../shared/types';
import { liveServer, subscribeLive, type phoneStore } from './phone';

/**
 * 手表直连手机：手机 App 用本机数据回答手表的接口（和电脑服务同一套路径）。
 * 原生层（局域网小服务 / 蓝牙中转）收到请求后调 window.__campusWatchApi，
 * 数据有变化时经 CampusPhoneShell.watchEvent 推给正在监听的手表（SSE）。
 */
type Store = NonNullable<typeof phoneStore>;

declare global {
  interface Window {
    __campusWatchApi?: (method: string, path: string, body: string) => string;
  }
}

const ACTION = /^\/api\/plugins\/([^/]+)\/actions\/([^/]+)$/;

/** 返回「状态码\n JSON」，原生层原样转给手表 */
function reply(status: number, body: unknown): string {
  return `${status}\n${JSON.stringify(body)}`;
}

export function attachWatchApi(store: Store): () => void {
  window.__campusWatchApi = (method, path, body) => {
    try {
      // 手机连着电脑实时同步时，手表应该直接连电脑；这里只服务本机数据
      if (method === 'GET' && path === '/api/health') return reply(200, { ok: true, device: 'phone' });
      if (method === 'GET' && path === '/api/state') return reply(200, store.getSnapshot().state);
      if (method === 'GET' && path === '/api/plugins') return reply(200, store.getSnapshot().plugins);
      const m = method === 'POST' ? ACTION.exec(path) : null;
      if (m) {
        let params: Record<string, unknown> = {};
        try {
          const parsed = body ? JSON.parse(body) : {};
          if (parsed?.params && typeof parsed.params === 'object') params = parsed.params;
        } catch {
          return reply(400, { ok: false, error: '请求格式不对' });
        }
        store.refresh();
        store.runAction(decodeURIComponent(m[1]), decodeURIComponent(m[2]), params, 'watch');
        return reply(200, { ok: true, state: store.getSnapshot().state });
      }
      return reply(404, { ok: false, error: '手机不支持这个请求' });
    } catch (error) {
      return reply(400, { ok: false, error: error instanceof Error ? error.message : '操作失败' });
    }
  };

  // 变化推送：只在有手表监听时才序列化，平时不花时间
  let plugins = store.getSnapshot().plugins;
  const seen = new Set<string>(store.getSnapshot().state.activity.map((a) => a.id));
  const unsubscribe = store.subscribe(() => {
    const snap = store.getSnapshot();
    const fresh: ActivityItem[] = snap.state.activity.filter((a) => !seen.has(a.id));
    fresh.forEach((a) => seen.add(a.id));
    const shell = window.CampusPhoneShell;
    if (!shell?.watchListening?.()) {
      plugins = snap.plugins;
      return;
    }
    if (snap.plugins !== plugins) {
      plugins = snap.plugins;
      shell.watchEvent?.('plugins', JSON.stringify(snap.plugins));
    }
    shell.watchEvent?.('state', JSON.stringify(snap.state));
    for (const a of fresh) shell.watchEvent?.('toast', JSON.stringify(a));
  });

  // 告诉原生层当前是否连着电脑：连着就让手表直连电脑，否则手表连手机
  const report = () => window.CampusPhoneShell?.liveChanged?.(liveServer() ?? '');
  report();
  const stopLive = subscribeLive(report);

  return () => {
    unsubscribe();
    stopLive();
    delete window.__campusWatchApi;
  };
}
