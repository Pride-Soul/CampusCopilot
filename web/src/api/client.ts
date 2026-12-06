import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  ActivityItem,
  AppState,
  ChatResponse,
  GenerateResponse,
  PluginsPayload,
  Presence,
} from '../../../shared/types';

function detectDevice(): 'pc' | 'mobile' | 'watch' {
  if (typeof window === 'undefined') return 'pc';
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') === 'watch') return 'watch';
  if (params.get('view') === 'mobile' || window.innerWidth < 768) return 'mobile';
  return 'pc';
}

export const DEVICE: 'pc' | 'mobile' | 'watch' = detectDevice();

async function readJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const data = await res.json();
  if (!data || data.ok === false) {
    const message = data && typeof data.error === 'string' ? data.error : '请求失败，请稍后再试';
    throw new Error(message);
  }
  return data as T;
}

function postJson<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  return readJson<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...(body || {}), source: DEVICE }),
  });
}

export async function runAction(
  pluginId: string,
  action: string,
  params?: Record<string, unknown>,
): Promise<AppState> {
  const data = await postJson<{ state: AppState }>(
    `/api/plugins/${encodeURIComponent(pluginId)}/actions/${encodeURIComponent(action)}`,
    { params: params || {} },
  );
  return data.state;
}

export async function setPreset(presetId: string): Promise<AppState> {
  const data = await postJson<{ state: AppState }>('/api/layout', { presetId });
  return data.state;
}

export async function setCards(cards: string[]): Promise<AppState> {
  const data = await postJson<{ state: AppState }>('/api/layout', { cards });
  return data.state;
}

export async function setSchool(providerId: string): Promise<AppState> {
  const data = await postJson<{ state: AppState }>('/api/layout', { bindings: { campus: providerId } });
  return data.state;
}

export async function transcribe(audioBase64: string): Promise<string> {
  const data = await postJson<{ text: string }>('/api/voice/asr', { audio: audioBase64, format: 'wav' });
  return data.text;
}

export async function resetDemo(): Promise<AppState> {
  const data = await postJson<{ state: AppState }>('/api/reset');
  return data.state;
}

export async function aiChat(
  message: string,
  history: { role: string; content: string }[],
): Promise<ChatResponse> {
  try {
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history, source: DEVICE }),
    });
    return (await res.json()) as ChatResponse;
  } catch {
    return { ok: false, reply: '', calls: [], error: '无法连接后端服务' };
  }
}

export async function aiGenerate(prompt: string): Promise<GenerateResponse> {
  try {
    const res = await fetch('/api/ai/generate-plugin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, source: DEVICE }),
    });
    return (await res.json()) as GenerateResponse;
  } catch {
    return { ok: false, error: '无法连接后端服务', attempts: 0 };
  }
}

export async function getLanUrls(): Promise<string[]> {
  const data = await readJson<{ urls: string[] }>('/api/lan');
  return data.urls;
}

export interface LiveState {
  plugins: PluginsPayload | null;
  state: AppState | null;
  presence: Presence;
  connected: boolean;
  toasts: ActivityItem[];
  dismissToast(id: string): void;
}

const LiveContext = createContext<LiveState | null>(null);

const EMPTY_PRESENCE: Presence = { total: 0, pc: 0, mobile: 0, watch: 0 };

export function LiveProvider(props: { children: ReactNode }) {
  const [plugins, setPlugins] = useState<PluginsPayload | null>(null);
  const [state, setState] = useState<AppState | null>(null);
  const [presence, setPresence] = useState<Presence>(EMPTY_PRESENCE);
  const [connected, setConnected] = useState(false);
  const [toasts, setToasts] = useState<ActivityItem[]>([]);

  const esRef = useRef<EventSource | null>(null);
  const connectedRef = useRef(false);
  const lastSeenRef = useRef(Date.now());
  const mountedRef = useRef(true);
  const toastTimersRef = useRef(new Map<string, number>());

  const applyState = useCallback((next: AppState) => {
    if (!next || typeof next.version !== 'number') return;
    setState((prev) => (prev && next.version < prev.version ? prev : next));
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
  }, []);

  const pushToast = useCallback((item: ActivityItem) => {
    if (!item || !item.id) return;
    setToasts((prev) => [...prev, item].slice(-3));
    const timer = window.setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== item.id));
      toastTimersRef.current.delete(item.id);
    }, 4000);
    toastTimersRef.current.set(item.id, timer);
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    const loadInitial = async () => {
      try {
        const [pluginsRes, stateRes] = await Promise.all([
          fetch('/api/plugins').then((res) => res.json()),
          fetch('/api/state').then((res) => res.json()),
        ]);
        if (!mountedRef.current) return;
        if (pluginsRes && Array.isArray(pluginsRes.plugins)) {
          setPlugins(pluginsRes as PluginsPayload);
        }
        if (stateRes && typeof stateRes.version === 'number') {
          applyState(stateRes as AppState);
        }
      } catch {
        // 后端尚未启动时静默，SSE 重连后会自动补齐
      }
    };

    const connect = () => {
      esRef.current?.close();
      lastSeenRef.current = Date.now();

      const es = new EventSource(`/api/events?device=${DEVICE}`);
      esRef.current = es;

      es.onopen = () => {
        if (es !== esRef.current) return;
        connectedRef.current = true;
        lastSeenRef.current = Date.now();
        setConnected(true);
      };

      es.onerror = () => {
        if (es !== esRef.current) return;
        connectedRef.current = false;
        setConnected(false);
      };

      es.addEventListener('state', (event) => {
        if (es !== esRef.current) return;
        lastSeenRef.current = Date.now();
        try {
          applyState(JSON.parse((event as MessageEvent).data) as AppState);
        } catch {
          // 忽略坏数据
        }
      });

      es.addEventListener('plugins', (event) => {
        if (es !== esRef.current) return;
        lastSeenRef.current = Date.now();
        try {
          const payload = JSON.parse((event as MessageEvent).data) as PluginsPayload;
          if (payload && Array.isArray(payload.plugins)) setPlugins(payload);
        } catch {
          // 忽略坏数据
        }
      });

      es.addEventListener('toast', (event) => {
        if (es !== esRef.current) return;
        lastSeenRef.current = Date.now();
        try {
          pushToast(JSON.parse((event as MessageEvent).data) as ActivityItem);
        } catch {
          // 忽略坏数据
        }
      });

      es.addEventListener('presence', (event) => {
        if (es !== esRef.current) return;
        lastSeenRef.current = Date.now();
        try {
          setPresence(JSON.parse((event as MessageEvent).data) as Presence);
        } catch {
          // 忽略坏数据
        }
      });

      es.addEventListener('ping', () => {
        if (es !== esRef.current) return;
        lastSeenRef.current = Date.now();
      });
    };

    loadInitial();
    connect();

    // 看门狗：25 秒没有收到任何事件（含 ping）就重建连接
    const watchdog = window.setInterval(() => {
      if (Date.now() - lastSeenRef.current > 25000) {
        connect();
      }
    }, 5000);

    // 降级：SSE 未连接或 15 秒没消息时，每 2 秒轮询一次 state
    const poller = window.setInterval(async () => {
      const stale = Date.now() - lastSeenRef.current > 15000;
      if (connectedRef.current && !stale) return;
      try {
        const next = (await fetch('/api/state').then((res) => res.json())) as AppState;
        if (mountedRef.current) applyState(next);
      } catch {
        // 轮询失败时等待下一轮
      }
    }, 2000);

    return () => {
      mountedRef.current = false;
      window.clearInterval(watchdog);
      window.clearInterval(poller);
      esRef.current?.close();
      esRef.current = null;
      connectedRef.current = false;
      toastTimersRef.current.forEach((timer) => window.clearTimeout(timer));
      toastTimersRef.current.clear();
    };
  }, [applyState, pushToast]);

  // client.ts 是 .ts 文件，不能写 JSX，用 createElement 等价实现
  return createElement(
    LiveContext.Provider,
    { value: { plugins, state, presence, connected, toasts, dismissToast } },
    props.children,
  );
}

export function useLive(): LiveState {
  const ctx = useContext(LiveContext);
  if (!ctx) throw new Error('useLive 必须在 LiveProvider 内使用');
  return ctx;
}
