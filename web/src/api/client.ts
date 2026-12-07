/**
 * 前端与后端的唯一通道（SPEC 11.1、11.2）。
 * - 请求只写相对路径 /api/...，自动带 source: DEVICE。
 * - 实时数据走 SSE：具名 ping 心跳 + 25 秒看门狗重连 + 断线 2 秒轮询兜底。
 * - 只接受 version 不小于当前值的状态，避免重置/重启后把新状态当过期数据丢掉。
 */
import { createContext, createElement, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ActivityItem, AiCallResult, AppState, ChatResponse, GenerateResponse, PluginsPayload, Presence, ThinkMode } from '../../../shared/types';

const view = new URLSearchParams(window.location.search).get('view');
const coarse = window.matchMedia('(pointer: coarse)').matches;

// 横屏手机上 innerWidth 会超过 768；用粗指针 + 1024 内再兜一层，平板仍保持 pc 布局
export const DEVICE: 'pc' | 'mobile' | 'watch' =
  view === 'watch'
    ? 'watch'
    : view === 'mobile' || window.innerWidth < 768 || (coarse && window.innerWidth < 1024)
      ? 'mobile'
      : 'pc';

/** 接口前缀：网页同源时为空；安卓 App 实时同步时设成电脑上的服务地址（如 http://192.168.1.10:5173） */
let apiBase = '';
export function setApiBase(base: string): void {
  apiBase = base.replace(/\/+$/, '');
}
export const apiUrl = (path: string) => apiBase + path;

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(apiUrl(url));
  if (!r.ok) throw new Error(`请求失败：${url}`);
  return (await r.json()) as T;
}

/** 失败时抛出中文 Error */
async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(apiUrl(url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({ ok: false, error: '服务器返回了非 JSON 内容' }));
  if (!r.ok || (j as { ok?: boolean }).ok === false) {
    throw new Error((j as { error?: string }).error ?? `请求失败：${url}`);
  }
  return j as T;
}

/** AI 接口的 { ok: false, error } 是正常返回，交给调用方展示，不抛错 */
async function postSoft<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(apiUrl(url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await r.json().catch(() => ({ ok: false, error: '服务器返回了非 JSON 内容' }))) as T;
}

export interface LiveValue {
  plugins: PluginsPayload | null;
  state: AppState | null;
  presence: Presence;
  connected: boolean;
  toasts: ActivityItem[];
  dismissToast(id: string): void;
}

const LiveContext = createContext<LiveValue | null>(null);
const EMPTY_PRESENCE: Presence = { total: 0, pc: 0, mobile: 0, watch: 0 };

export function LiveProvider({ children }: { children: ReactNode }) {
  const [plugins, setPlugins] = useState<PluginsPayload | null>(null);
  const [state, setState] = useState<AppState | null>(null);
  const [presence, setPresence] = useState<Presence>(EMPTY_PRESENCE);
  const [connected, setConnected] = useState(false);
  const [toasts, setToasts] = useState<ActivityItem[]>([]);
  const versionRef = useRef(0);
  const lastRef = useRef(Date.now());
  const connectedRef = useRef(false);

  const applyState = (s: AppState) => {
    if (s.version < versionRef.current) return;
    versionRef.current = s.version;
    setState(s);
  };
  const pushToast = (t: ActivityItem) => {
    setToasts((prev) => [...prev.slice(-2), t]);
    window.setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== t.id)), 4000);
  };
  const dismissToast = (id: string) => setToasts((prev) => prev.filter((x) => x.id !== id));

  useEffect(() => {
    let es: EventSource | null = null;
    let closed = false;

    const load = () =>
      Promise.all([getJson<PluginsPayload>('/api/plugins'), getJson<AppState>('/api/state')])
        .then(([p, s]) => {
          setPlugins(p);
          applyState(s);
        })
        .catch(() => {
          /* 后端未就绪：保持空，交给上层决定是否用预览数据 */
        });

    const connect = () => {
      if (closed) return;
      es?.close();
      const source = new EventSource(apiUrl(`/api/events?device=${DEVICE}`));
      es = source;
      source.onopen = () => {
        connectedRef.current = true;
        setConnected(true);
        lastRef.current = Date.now();
      };
      source.onerror = () => {
        connectedRef.current = false;
        setConnected(false);
      };
      const on = (name: string, fn: (data: unknown) => void) =>
        source.addEventListener(name, (e) => {
          lastRef.current = Date.now();
          try {
            fn(JSON.parse((e as MessageEvent).data));
          } catch {
            /* 单条消息解析失败不影响连接 */
          }
        });
      on('state', (d) => applyState(d as AppState));
      on('plugins', (d) => setPlugins(d as PluginsPayload));
      on('presence', (d) => setPresence(d as Presence));
      on('toast', (d) => pushToast(d as ActivityItem));
      on('ping', () => {});
    };

    load();
    connect();
    const watchdog = window.setInterval(() => {
      if (Date.now() - lastRef.current > 25000) {
        connectedRef.current = false;
        setConnected(false);
        connect();
      }
    }, 5000);
    const poll = window.setInterval(() => {
      if (!connectedRef.current || Date.now() - lastRef.current > 15000) {
        getJson<AppState>('/api/state').then(applyState).catch(() => {});
      }
    }, 2000);

    return () => {
      closed = true;
      es?.close();
      window.clearInterval(watchdog);
      window.clearInterval(poll);
    };
  }, []);

  // 文件名按 SPEC 固定为 client.ts（不能写 JSX），这里用 createElement
  return createElement(
    LiveContext.Provider,
    { value: { plugins, state, presence, connected, toasts, dismissToast } },
    children,
  );
}

export function useLive(): LiveValue {
  const v = useContext(LiveContext);
  if (!v) throw new Error('useLive 必须在 LiveProvider 内使用');
  return v;
}

type StateReply = { ok: true; state: AppState };

export const runAction = (pluginId: string, action: string, params: Record<string, unknown> = {}) =>
  post<StateReply>(`/api/plugins/${pluginId}/actions/${action}`, { params, source: DEVICE }).then((r) => r.state);

export const setPreset = (presetId: string) =>
  post<StateReply>('/api/layout', { presetId, source: DEVICE }).then((r) => r.state);

export const setCards = (cards: string[]) =>
  post<StateReply>('/api/layout', { cards, source: DEVICE }).then((r) => r.state);

export const setSchool = (providerId: string) =>
  post<StateReply>('/api/layout', { bindings: { campus: providerId }, source: DEVICE }).then((r) => r.state);

/** 删除 AI 生成的插件（内置插件服务端会拒绝） */
export async function deletePlugin(pluginId: string): Promise<AppState> {
  const r = await fetch(apiUrl(`/api/plugins/${encodeURIComponent(pluginId)}?source=${DEVICE}`), { method: 'DELETE' });
  const j = await r.json().catch(() => ({ ok: false, error: '服务器返回了非 JSON 内容' }));
  if (!r.ok || j.ok === false) throw new Error(j.error ?? '删除失败');
  return j.state as AppState;
}

export const importProviderData = (providerId: string, data: Record<string, unknown>) =>
  post<StateReply>(`/api/providers/${providerId}/import`, { data, source: DEVICE }).then((r) => r.state);

export const transcribe = (audio: string) =>
  post<{ ok: true; text: string }>('/api/voice/asr', { audio, format: 'wav' }).then((r) => r.text);

export const resetDemo = () => post<StateReply>('/api/reset', { source: DEVICE }).then((r) => r.state);

export const aiChat = (message: string, history: { role: string; content: string }[], mode?: ThinkMode) =>
  postSoft<ChatResponse>('/api/ai/chat', { message, history, mode, source: DEVICE });

export interface ChatStreamHandlers {
  onDelta?(text: string): void;
  onStatus?(text: string): void;
  onCall?(call: AiCallResult): void;
}

/** 解析 text/event-stream 响应体，逐条事件回调 */
async function readSSE(r: Response, onEvent: (event: string, data: any) => void): Promise<void> {
  if (!r.body) return;
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatch = (frame: string) => {
    let event = 'message';
    let data = '';
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (!data) return;
    try {
      onEvent(event, JSON.parse(data));
    } catch {
      /* 单条坏事件不影响后续 */
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.indexOf('\n\n');
    while (idx >= 0) {
      dispatch(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 2);
      idx = buffer.indexOf('\n\n');
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) dispatch(buffer);
}

/** 流式对话：后端用 SSE 推送 delta / status / call / done，这里解析后回调，最终返回完整 ChatResponse */
export async function aiChatStream(
  message: string,
  history: { role: string; content: string }[],
  handlers: ChatStreamHandlers = {},
  mode?: ThinkMode,
): Promise<ChatResponse> {
  const r = await fetch(apiUrl('/api/ai/chat'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, history, mode, source: DEVICE, stream: true }),
  });
  if (!r.ok) {
    const j = (await r.json().catch(() => null)) as { error?: string } | null;
    return { ok: false, reply: '', calls: [], error: j?.error ?? `请求失败：${r.status}` };
  }

  const result: { final: ChatResponse | null; error: string } = { final: null, error: '' };
  await readSSE(r, (event, j) => {
    if (event === 'delta') handlers.onDelta?.(String(j.text || ''));
    else if (event === 'status') handlers.onStatus?.(String(j.text || ''));
    else if (event === 'call') handlers.onCall?.(j.call as AiCallResult);
    else if (event === 'done') result.final = j.response as ChatResponse;
    else if (event === 'error') result.error = String(j.error || '请求失败');
  });

  return result.final ?? { ok: false, reply: '', calls: [], error: result.error || '流式响应异常结束' };
}

export interface GenerateStreamHandlers {
  onStatus?(text: string): void;
  onProgress?(chars: number): void;
}

/** 流式生成插件：SSE 推送 status / progress / done / error，最终返回 GenerateResponse */
export async function aiGenerateStream(
  prompt: string,
  handlers: GenerateStreamHandlers = {},
): Promise<GenerateResponse> {
  const r = await fetch(apiUrl('/api/ai/generate-plugin'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, source: DEVICE, stream: true }),
  });
  if (!r.ok) {
    const j = (await r.json().catch(() => null)) as { error?: string } | null;
    return { ok: false, error: j?.error ?? `请求失败：${r.status}`, attempts: 0 };
  }

  const result: { final: GenerateResponse | null; error: string } = { final: null, error: '' };
  await readSSE(r, (event, j) => {
    if (event === 'status') handlers.onStatus?.(String(j.text || ''));
    else if (event === 'progress') handlers.onProgress?.(Number(j.chars) || 0);
    else if (event === 'done') result.final = j.response as GenerateResponse;
    else if (event === 'error') result.error = String(j.error || '生成失败');
  });

  return result.final ?? { ok: false, error: result.error || '流式响应异常结束', attempts: 0 };
}

export const aiGenerate = (prompt: string) =>
  postSoft<GenerateResponse>('/api/ai/generate-plugin', { prompt, source: DEVICE });

export const getLanUrls = () => getJson<{ urls: string[] }>('/api/lan').then((j) => j.urls);

/* ---------- AI 配置（电脑端保存，所有连到这台电脑的设备共用） ---------- */

export interface AiConfigView {
  source: 'saved' | 'env' | 'none';
  configured: boolean;
  keyMasked: string;
  baseURL: string;
  model: string;
  modelDeep: string;
  jsonMode: boolean;
}

export interface AiConfigInput {
  /** 留空表示沿用已保存的 Key */
  apiKey?: string;
  baseURL: string;
  model: string;
  modelDeep?: string;
  jsonMode?: boolean;
}

export async function getAiConfig(): Promise<AiConfigView> {
  return (await getJson<{ config: AiConfigView }>('/api/ai/config')).config;
}

export async function saveAiConfig(input: AiConfigInput | { clear: true }): Promise<AiConfigView> {
  return (await post<{ config: AiConfigView }>('/api/ai/config', input)).config;
}

export async function testAiConfig(input: AiConfigInput): Promise<{ ok: boolean; ms: number; reply?: string; error?: string }> {
  return postSoft('/api/ai/config/test', input);
}

export async function listAiModels(input: Pick<AiConfigInput, 'apiKey' | 'baseURL'>): Promise<{ ok: boolean; models: string[]; error?: string }> {
  return postSoft('/api/ai/config/models', input);
}
