/**
 * 手机 App 内置 AI：现场演示用。直接从 WebView 调 OpenAI 兼容接口（DeepSeek 允许该来源跨域），
 * 提示词、思考模式和动作执行规则与 server/ai/chat.ts 保持一致，动作落到手机本地数据。
 * 密钥来源：用户在「账号与设置 → AI 模型」里手动填的（存本机，见 aiKey.ts）优先；
 * 其次是打 Android 包时由 vite.config.ts 从根目录 .env 注入的（CAMPUS_PHONE_AI=1），网页构建里没有。
 */
import type { AiCallResult, AppState, ChatResponse, GenerateResponse, PluginDef, PluginsPayload, ThinkMode } from '../../../shared/types';
import { partialReply } from '../../../shared/chatReply';
import { extractJson } from '../../../server/ai/extractJson';
import CHAT_PROMPT from '../../../server/ai/prompts/chat.md?raw';
import GENERATE_PROMPT from '../../../server/ai/prompts/generate.md?raw';
import { normalize } from '../../../shared/pluginNormalize';
import { validatePluginIn } from '../../../shared/pluginValidate';
import type { ChatStreamHandlers, GenerateStreamHandlers } from '../api/client';
import { NO_AI_KEY, phoneAiConfig } from './aiKey';

export const PHONE_AI = typeof __PHONE_AI__ === 'undefined' ? null : __PHONE_AI__;

type Msg = { role: 'system' | 'user' | 'assistant'; content: string };
type History = { role: string; content: string }[];

export interface PhoneAiContext {
  getSnapshot(): { plugins: PluginsPayload; state: AppState };
  runAction(pluginId: string, action: string, params?: Record<string, unknown>): void;
  installPlugin(def: PluginDef): PluginDef;
}

/** Copilot 自带的「造插件」动作，和服务端 chat.ts 的 CREATE_PLUGIN 一致 */
const CREATE_PLUGIN = {
  plugin: 'copilot',
  name: 'Copilot',
  actions: [
    {
      action: 'createPlugin',
      label: '创建新插件',
      description:
        '按用户的需求造一个新插件并放到看板上（约 10–30 秒）。request 写清楚要记录/追踪什么、需要哪些按钮或输入、有没有每日目标或周期，一两句话即可',
      params: { request: { type: 'string', label: '插件需求' } },
    },
  ],
};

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
  const catalog: unknown[] = board.map((p) => ({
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
  catalog.push(CREATE_PLUGIN);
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
async function* stream(messages: Msg[], model: string, temperature: number, maxTokens: number, json = phoneAiConfig()?.jsonMode ?? true): AsyncGenerator<string> {
  // 设置里手动填的优先，其次是打包内置的
  const ai = phoneAiConfig();
  if (!ai) throw new Error(NO_AI_KEY);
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
  let res = await request(json);
  if (res.status === 400 && json) res = await request(false);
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

async function runCalls(
  ctx: PhoneAiContext,
  out: any,
  onCall?: (call: AiCallResult) => void,
  onStatus?: (text: string) => void,
): Promise<AiCallResult[]> {
  const { plugins, state } = ctx.getSnapshot();
  const board = new Set(state.layout.cards);
  const results: AiCallResult[] = [];
  let created = 0;
  for (const c of (Array.isArray(out?.calls) ? out.calls : []).slice(0, 5)) {
    const params = c?.params && typeof c.params === 'object' ? c.params : {};
    if (c?.plugin === 'copilot' && c?.action === 'createPlugin') {
      const base = { plugin: 'copilot', action: 'createPlugin', params, label: '创建新插件' };
      let result: AiCallResult;
      if (created++) {
        result = { ...base, ok: false, error: '一次只能造一个插件' };
      } else {
        const res = await phoneGenerate(ctx, String(params.request ?? ''), {
          onStatus: (t) => onStatus?.(t.replace('插件 JSON', '插件')),
          onProgress: (n) => onStatus?.(`正在造插件…（已写 ${n} 字）`),
        });
        if (res.ok === true) {
          result = { ...base, plugin: res.plugin.id, ok: true, label: `新插件「${res.plugin.name}」已上线` };
        } else {
          const fail = res as Extract<GenerateResponse, { ok: false }>;
          const detail = fail.details?.length ? `：${fail.details.slice(0, 2).join('；')}` : '';
          result = { ...base, ok: false, error: `${fail.error}${detail}` };
        }
      }
      results.push(result);
      onCall?.(result);
      continue;
    }
    const def = plugins.plugins.find((p) => p.id === String(c?.plugin));
    const action = def?.actions?.find((a) => a.name === c?.action);
    let result: AiCallResult;
    if (!def || !action || !board.has(def.id)) {
      result = {
        plugin: String(c?.plugin),
        action: String(c?.action),
        params,
        ok: false,
        error: '插件或动作不存在',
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
  const ai = phoneAiConfig();
  if (!ai) return { ok: false, reply: '', calls: [], error: NO_AI_KEY };
  if (!message.trim()) return { ok: false, reply: '', calls: [], error: '请输入内容' };
  const cfg = MODES[mode] ?? MODES.balanced;
  const model = (cfg.deep && ai.modelDeep) || ai.model;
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
  const calls = await runCalls(ctx, out, handlers.onCall, handlers.onStatus);
  return {
    ok: true,
    reply: finalReply || (calls.length ? '已完成。' : '我没找到相关信息，可以换个说法再问一次。'),
    calls,
    mode,
    ms: Date.now() - started,
  };
}

/** 已安装插件的字段和事件，和服务端 generate.ts 的 installedCatalog 一致 */
function installedCatalog(plugins: PluginsPayload): string {
  const lines = plugins.plugins.map((p) => {
    const fields = [...Object.keys(p.initialData || {}), ...Object.keys(p.computed || {})].join(', ');
    const actions = (p.actions || []).map((a) => `${p.id}.${a.name}`).join(', ');
    return `- ${p.id}（${p.name}）字段：${fields || '无'}；事件：${actions || '无'}`;
  });
  return `## 已安装的插件\n${lines.join('\n')}`;
}

function validateLocal(def: PluginDef, plugins: PluginsPayload): string[] {
  const providerByKey = new Map<string, PluginDef>();
  const knownProviderKeys = new Set<string>();
  for (const p of plugins.providers) {
    for (const key of [p.provides, p.id]) {
      if (typeof key !== 'string') continue;
      knownProviderKeys.add(key);
      if (!providerByKey.has(key)) providerByKey.set(key, p);
    }
  }
  const pluginCandidates = new Map(plugins.plugins.map((p) => [p.id, p] as const));
  return validatePluginIn(def, { providerByKey, knownProviderKeys, pluginCandidates });
}

/** 手机本地造插件：流程和服务端 generatePluginStream 一致（最多 2 次，校验失败让模型修正），成功后装到本机看板 */
export async function phoneGenerate(
  ctx: PhoneAiContext,
  prompt: string,
  handlers: GenerateStreamHandlers = {},
): Promise<GenerateResponse> {
  const ai = phoneAiConfig();
  if (!ai) return { ok: false, error: NO_AI_KEY, attempts: 0 };
  if (!prompt.trim()) return { ok: false, error: '请描述你想要的插件', attempts: 0 };
  const started = Date.now();
  const { plugins } = ctx.getSnapshot();
  const messages: Msg[] = [
    { role: 'system', content: `${GENERATE_PROMPT}\n\n${installedCatalog(plugins)}` },
    { role: 'user', content: `用户需求：${prompt}` },
  ];
  let errors: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    handlers.onStatus?.(attempt === 1 ? '正在生成插件 JSON…' : '正在根据校验结果修正…');
    let raw = '';
    let lastChars = 0;
    try {
      for await (const piece of stream(messages, ai.model, 0.4, 2500, true)) {
        raw += piece;
        if (raw.length - lastChars >= 80) {
          lastChars = raw.length;
          handlers.onProgress?.(raw.length);
        }
      }
    } catch (e) {
      const msg = (e as Error).message;
      return { ok: false, error: /fetch|network/i.test(msg) ? '网络不可用，AI 暂时连不上' : msg, attempts: attempt };
    }
    handlers.onStatus?.('正在校验插件…');
    let def: PluginDef | null = null;
    try {
      def = normalize(extractJson(raw));
      errors = validateLocal(def, ctx.getSnapshot().plugins);
    } catch (e) {
      errors = [(e as Error).message];
    }
    if (def && !errors.length) {
      const plugin = ctx.installPlugin(def);
      return { ok: true, plugin, attempts: attempt, ms: Date.now() - started };
    }
    messages.push({ role: 'assistant', content: raw });
    messages.push({ role: 'user', content: `上次输出有以下问题：${errors.join('；')}。请只输出修正后的完整 JSON。` });
  }
  return { ok: false, error: 'AI 生成的插件未通过安全校验', details: errors, attempts: 2 };
}
