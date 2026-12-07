/**
 * 手机单机模式的 AI 配置：用户在设置里手动填的 Key 存在本机（localStorage），优先于打包时内置的那份。
 * 连着电脑时不用这里，AI 配置在电脑端（server/ai/config.ts）。
 */
import { useSyncExternalStore } from 'react';

export interface LocalAiConfig {
  baseURL: string;
  apiKey: string;
  model: string;
  modelDeep: string;
  jsonMode: boolean;
}

const KEY = 'lifeos.phoneAi';
const BUILT: LocalAiConfig | null = typeof __PHONE_AI__ === 'undefined' ? null : __PHONE_AI__;

export const NO_AI_KEY = '还没有配置 AI：在「账号与设置 → AI 模型」里填入 API Key';

const subs = new Set<() => void>();
let cache: { raw: string | null; cfg: LocalAiConfig | null } = { raw: null, cfg: null };

/** 手动填过的（没有就是 null） */
export function savedPhoneAi(): LocalAiConfig | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
  if (raw === cache.raw) return cache.cfg;
  let cfg: LocalAiConfig | null = null;
  try {
    const j = raw ? JSON.parse(raw) : null;
    if (j && typeof j.apiKey === 'string' && j.apiKey && typeof j.model === 'string' && j.model) {
      cfg = {
        apiKey: j.apiKey,
        baseURL: String(j.baseURL || 'https://api.deepseek.com'),
        model: j.model,
        modelDeep: String(j.modelDeep || ''),
        jsonMode: j.jsonMode !== false,
      };
    }
  } catch {
    cfg = null;
  }
  cache = { raw, cfg };
  return cfg;
}

/** 当前生效的：手动填的 > 打包内置的 > 没有 */
export function phoneAiConfig(): LocalAiConfig | null {
  return savedPhoneAi() ?? BUILT;
}

export function phoneAiSource(): 'saved' | 'built' | 'none' {
  return savedPhoneAi() ? 'saved' : BUILT ? 'built' : 'none';
}

export function savePhoneAi(cfg: LocalAiConfig | null): void {
  try {
    if (cfg) window.localStorage.setItem(KEY, JSON.stringify(cfg));
    else window.localStorage.removeItem(KEY);
  } catch {
    throw new Error('无法保存到本机（浏览器禁止了本地存储）');
  }
  subs.forEach((f) => f());
}

function subscribe(fn: () => void) {
  subs.add(fn);
  const onStorage = (e: StorageEvent) => e.key === KEY && fn();
  window.addEventListener('storage', onStorage);
  return () => {
    subs.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

/** 组件里用：配置变了会重新渲染 */
export function usePhoneAiConfig(): LocalAiConfig | null {
  return useSyncExternalStore(subscribe, phoneAiConfig);
}

export function maskKey(key: string): string {
  if (!key) return '';
  return key.length <= 10 ? `${key.slice(0, 2)}…` : `${key.slice(0, 5)}…${key.slice(-4)}`;
}

/* ---------- 手机直连接口：测试连接、拉模型列表 ---------- */

function explain(status: number, body: string): string {
  if (status === 401 || status === 403) return 'API Key 不对，或者没有权限（401/403）';
  if (status === 402) return '账户余额不足（402）';
  if (status === 404) return '模型名或接口地址不对（404）';
  if (status === 429) return '请求太频繁或额度用完了（429）';
  if (status >= 500) return `模型服务暂时出错（${status}），稍后再试`;
  let msg = body;
  try {
    msg = JSON.parse(body)?.error?.message ?? body;
  } catch {
    /* 不是 JSON */
  }
  return `请求被拒绝（${status}）：${String(msg).slice(0, 160)}`;
}

async function call(cfg: Pick<LocalAiConfig, 'baseURL' | 'apiKey'>, path: string, init: RequestInit = {}) {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(`${cfg.baseURL.replace(/\/+$/, '')}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
    });
    const body = await res.text();
    if (!res.ok) throw new Error(explain(res.status, body));
    return JSON.parse(body);
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('连接超时：检查接口地址和网络');
    if (e instanceof TypeError) throw new Error('连不上接口地址：检查网络，或这家服务商不允许手机直连（推荐 DeepSeek）');
    throw e;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function pingDirect(cfg: LocalAiConfig): Promise<string> {
  const j = await call(cfg, '/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ model: cfg.model, messages: [{ role: 'user', content: '只回复两个字：在的' }], max_tokens: 10, temperature: 0 }),
  });
  return String(j?.choices?.[0]?.message?.content ?? '').trim();
}

export async function listModelsDirect(cfg: Pick<LocalAiConfig, 'baseURL' | 'apiKey'>): Promise<string[]> {
  const j = await call(cfg, '/models');
  return (Array.isArray(j?.data) ? j.data.map((m: { id: string }) => m.id) : []).sort().slice(0, 200);
}
