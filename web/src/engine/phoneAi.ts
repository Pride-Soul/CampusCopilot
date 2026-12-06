/**
 * 手机 App 内置 AI：现场演示用。直接从 WebView 调 OpenAI 兼容接口（DeepSeek 允许该来源跨域），
 * 提示词、思考模式和动作执行规则与 server/ai/chat.ts 保持一致，动作落到手机本地数据。
 * 密钥只在打 Android 包时由 vite.config.ts 从根目录 .env 注入（CAMPUS_PHONE_AI=1），网页构建里没有。
 */
import type { AiCallResult, AppState, ChatResponse, PluginsPayload, ThinkMode } from '../../../shared/types';
import { partialReply } from '../../../shared/chatReply';
import { extractJson } from '../../../server/ai/extractJson';
import CHAT_PROMPT from '../../../server/ai/prompts/chat.md?raw';
import type { ChatStreamHandlers } from '../api/client';

export const PHONE_AI = typeof __PHONE_AI__ === 'undefined' ? null : __PHONE_AI__;

type Msg = { role: 'system' | 'user' | 'assistant'; content: string };
type History = { role: string; content: string }[];

export interface PhoneAiContext {
  getSnapshot(): { plugins: PluginsPayload; state: AppState };
  runAction(pluginId: string, action: string, params?: Record<string, unknown>): void;
}

const MODES: Record<ThinkMode, { hint: string; temperature: number; maxTokens: number; deep?: boolean }> = {
  fast: { hint: '本轮是「快速」模式：直接给结论，reply 不超过 40 个字，不寒暄、不解释。', temperature: 0.2, maxTokens: 500 },
  balanced: { hint: '', temperature: 0.3, maxTokens: 1200 },
  deep: {
    hint:
      '本轮是「深度思考」模式：先在心里梳理用户真正想要什么、当前数据里有哪些相关条目、时间先后与可能的冲突，' +
      '再决定要不要调用动作。reply 可以分 2～4 个要点，说明理由并给出下一步建议，不超过 200 个字。仍然只输出约定的 JSON。',
    temperature: 0.4,
    maxTokens: 2000,
    deep: true,
  },
};

const FAILED_REPLIES = ['模型没有返回内容，请重试', '请求失败', '没有收到回复，请再试一次。'];

function trim(v: any): any {
  if (Array.isArray(v)) return v.slice(-8).map(trim);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x)]));
  return v;
}

function buildContext(ctx: PhoneAiContext): string {
  const { plugins, state } = ctx.getSnapshot();
  const all = [...plugins.plugins, ...plugins.providers];
  const getDef = (id: string) => all.find((d) => d.id === id);
  const board = state.layout.cards.map(getDef).filter((d) => d !== undefined);
  // 手机端不能造插件，目录里只放看板上已有插件的动作
  const catalog = board.map((p) => ({
    plugin: p.id,
    name: p.name,
    actions: (p.actions || []).map((a) => ({ action: a.name, label: a.label, description: a.description, params: a.params || {} })),
  }));
  const data: Record<string, unknown> = {};
  for (const p of board) {
    data[p.id] = trim(state.data[p.id]);
    for (const dep of p.dependsOn || []) {
      const providerId = state.layout.bindings?.[dep];
      if (providerId && getDef(providerId)) data[dep] = trim(state.data[providerId]);
    }
  }
  let dataText = JSON.stringify(data);
  if (dataText.length > 6000) dataText = `${dataText.slice(0, 6000)}…（已截断）`;
  return `${CHAT_PROMPT}

## 可用动作
${JSON.stringify(catalog)}

## 当前数据
${dataText}

当前时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`;
}

function buildMessages(ctx: PhoneAiContext, message: string, history: History, hint: string): Msg[] {
  const clean: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const h of history) {
    const role = h?.role === 'assistant' ? 'assistant' : 'user';
    const content = String(h?.content ?? '').trim();
    if (!content) continue;
    if (role === 'assistant' && FAILED_REPLIES.some((f) => content.startsWith(f))) {
      if (clean[clean.length - 1]?.role === 'user') clean.pop();
      continue;
    }
    clean.push({ role, content });
  }
  const system = buildContext(ctx);
  return [
    { role: 'system', content: hint ? `${system}\n\n## 思考模式\n${hint}` : system },
    ...clean.slice(-6).map((h) => ({
      role: h.role,
      content: h.role === 'assistant' ? JSON.stringify({ reply: h.content, calls: [] }) : h.content,
    })),
    { role: 'user', content: message },
  ];
}

/** 流式请求 /chat/completions，逐段产出文本；接口不支持 JSON 模式（400）时退回普通模式 */
async function* stream(messages: Msg[], model: string, temperature: number, maxTokens: number): AsyncGenerator<string> {
  const ai = PHONE_AI!;
  const request = (json: boolean) =>
    fetch(`${ai.baseURL.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ai.apiKey}` },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
        stream: true,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
      }),
    });
  let res = await request(ai.jsonMode);
  if (res.status === 400 && ai.jsonMode) res = await request(false);
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '');
    throw new Error(res.status === 401 ? 'AI 密钥无效' : `AI 请求失败（${res.status}）${body.slice(0, 80)}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.indexOf('\n');
    while (idx >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      idx = buffer.indexOf('\n');
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      try {
        const piece = JSON.parse(data).choices?.[0]?.delta?.content;
        if (piece) yield piece as string;
      } catch {
        /* 单条坏片段跳过 */
      }
    }
  }
}

function runCalls(ctx: PhoneAiContext, out: any, onCall?: (call: AiCallResult) => void): AiCallResult[] {
  const { plugins, state } = ctx.getSnapshot();
  const board = new Set(state.layout.cards);
  const results: AiCallResult[] = [];
  for (const c of (Array.isArray(out?.calls) ? out.calls : []).slice(0, 5)) {
    const params = c?.params && typeof c.params === 'object' ? c.params : {};
    const def = plugins.plugins.find((p) => p.id === String(c?.plugin));
    const action = def?.actions?.find((a) => a.name === c?.action);
    let result: AiCallResult;
    if (!def || !action || !board.has(def.id)) {
      result = {
        plugin: String(c?.plugin),
        action: String(c?.action),
        params,
        ok: false,
        error: c?.action === 'createPlugin' ? '手机端暂不支持造插件，请在电脑端操作' : '插件或动作不存在',
      };
    } else {
      const label = `${def.name} · ${action.label}`;
      try {
        ctx.runAction(def.id, action.name, params);
        result = { plugin: def.id, action: action.name, params, ok: true, label };
      } catch (e) {
        result = { plugin: def.id, action: action.name, params, ok: false, label, error: (e as Error).message };
      }
    }
    results.push(result);
    onCall?.(result);
  }
  return results;
}

export async function phoneChatStream(
  ctx: PhoneAiContext,
  message: string,
  history: History,
  handlers: ChatStreamHandlers = {},
  mode: ThinkMode = 'balanced',
): Promise<ChatResponse> {
  if (!PHONE_AI) return { ok: false, reply: '', calls: [], error: '此功能需要在 CampusCopilot 网页端使用' };
  if (!message.trim()) return { ok: false, reply: '', calls: [], error: '请输入内容' };
  const cfg = MODES[mode] ?? MODES.balanced;
  const model = (cfg.deep && PHONE_AI.modelDeep) || PHONE_AI.model;
  const started = Date.now();
  let raw = '';
  let shown = '';
  try {
    for await (const piece of stream(buildMessages(ctx, message, history, cfg.hint), model, cfg.temperature, cfg.maxTokens)) {
      raw += piece;
      const current = partialReply(raw);
      if (current.length > shown.length && current.startsWith(shown)) {
        handlers.onDelta?.(current.slice(shown.length));
        shown = current;
      }
    }
  } catch (e) {
    const msg = (e as Error).message;
    return { ok: false, reply: '', calls: [], error: /fetch|network/i.test(msg) ? '网络不可用，AI 暂时连不上' : msg };
  }

  let out: any;
  try {
    out = extractJson(raw);
  } catch {
    const reply = shown || raw.trim().slice(0, 300);
    if (!reply) return { ok: false, reply: '', calls: [], error: '模型没有返回内容，请重试' };
    if (!shown) handlers.onDelta?.(reply);
    return { ok: true, reply, calls: [], mode, ms: Date.now() - started };
  }

  const finalReply = String(out.reply || '').trim();
  if (finalReply.length > shown.length && finalReply.startsWith(shown)) handlers.onDelta?.(finalReply.slice(shown.length));
  else if (!shown && finalReply) handlers.onDelta?.(finalReply);
  if (Array.isArray(out.calls) && out.calls.length) handlers.onStatus?.('正在执行动作…');
  const calls = runCalls(ctx, out, handlers.onCall);
  return {
    ok: true,
    reply: finalReply || (calls.length ? '已完成。' : '我没找到相关信息，可以换个说法再问一次。'),
    calls,
    mode,
    ms: Date.now() - started,
  };
}
