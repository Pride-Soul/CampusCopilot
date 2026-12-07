import fs from 'node:fs';
import type { AiCallResult, ChatResponse, ThinkMode } from '../../shared/types';
import { getPlugin } from '../registry';
import { getState, runAction } from '../store';
import { callLLM, callLLMStream } from './llm';
import { extractJson } from './extractJson';
import { partialReply } from '../../shared/chatReply';
import { generatePluginStream } from './generate';
import { explainAiError, getAiConfig } from './config';

/** Copilot 自带的「系统动作」：不属于任何插件，由服务端特殊处理 */
const SYSTEM_PLUGIN = 'copilot';
const CREATE_PLUGIN = {
  plugin: SYSTEM_PLUGIN,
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

const PROMPT = new URL('./prompts/chat.md', import.meta.url);

/** 数组只保留最近 8 条，避免提示词过大 */
function trim(v: any): any {
  if (Array.isArray(v)) return v.slice(-8).map(trim);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x)]));
  }
  return v;
}

/** 与 store 的 DEMO_NOW 保持一致，彩排时可固定时间 */
function demoNow(): Date {
  const raw = process.env.DEMO_NOW;
  if (!raw) return new Date();
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

/** 系统提示词：聊天规则 + 看板插件动作 + 数据摘要（含 campus 派生字段）+ 当前时间 */
export function buildContext(): string {
  const state = getState();
  const board = state.layout.cards.map((id) => getPlugin(id)).filter(Boolean);
  const catalog: unknown[] = board.map((p) => ({
    plugin: p!.id,
    name: p!.name,
    actions: (p!.actions || []).map((a) => ({
      action: a.name,
      label: a.label,
      description: a.description,
      params: a.params || {},
    })),
  }));
  catalog.push(CREATE_PLUGIN);

  const data: Record<string, any> = {};
  for (const p of board) {
    data[p!.id] = trim(state.data[p!.id]);
    for (const dep of p!.dependsOn || []) {
      const providerId = state.layout.bindings?.[dep];
      const provider = providerId ? getPlugin(providerId) : undefined;
      if (provider) data[dep] = trim(state.data[provider.id]);
    }
  }
  let dataText = JSON.stringify(data);
  if (dataText.length > 6000) dataText = `${dataText.slice(0, 6000)}…（已截断）`;

  const t = demoNow();
  return `${fs.readFileSync(PROMPT, 'utf8')}

## 可用动作
${JSON.stringify(catalog)}

## 当前数据
${dataText}

当前时间：${t.toLocaleString('zh-CN', { hour12: false })}`;
}

type History = { role: string; content: string }[];

/** 三种思考模式：提示词附加要求 + 采样参数；深度模式可单独配一个推理模型（设置页或 .env 的 AI_MODEL_DEEP） */
const MODES: Record<ThinkMode, { hint: string; temperature: number; maxTokens: number; timeoutMs: number; model?: () => string | undefined }> = {
  fast: {
    hint: '本轮是「快速」模式：直接给结论，reply 不超过 40 个字，不寒暄、不解释。',
    temperature: 0.2,
    maxTokens: 500,
    timeoutMs: 20000,
  },
  balanced: { hint: '', temperature: 0.3, maxTokens: 1200, timeoutMs: 30000 },
  deep: {
    hint:
      '本轮是「深度思考」模式：先在心里梳理用户真正想要什么、当前数据里有哪些相关条目、时间先后与可能的冲突，' +
      '再决定要不要调用动作。reply 可以分 2～4 个要点，说明理由并给出下一步建议，不超过 200 个字。仍然只输出约定的 JSON。',
    temperature: 0.4,
    maxTokens: 2000,
    timeoutMs: 60000,
    model: () => getAiConfig().modelDeep || undefined,
  },
};

const modeOf = (mode?: ThinkMode) => MODES[mode ?? 'balanced'] ?? MODES.balanced;

const FAILED_REPLIES = ['模型没有返回内容，请重试', '请求失败', '没有收到回复，请再试一次。'];

/** 去掉失败的回复（连同它前面那句没答上的提问），只保留最近 6 条 */
function cleanHistory(history: History): { role: 'user' | 'assistant'; content: string }[] {
  const out: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const h of Array.isArray(history) ? history : []) {
    const role = h?.role === 'assistant' ? 'assistant' : 'user';
    const content = String(h?.content ?? '').trim();
    if (!content) continue;
    if (role === 'assistant' && FAILED_REPLIES.some((f) => content.startsWith(f))) {
      if (out[out.length - 1]?.role === 'user') out.pop();
      continue;
    }
    out.push({ role, content });
  }
  return out.slice(-6);
}

function buildMessages(message: string, history: History, mode?: ThinkMode) {
  const hint = modeOf(mode).hint;
  return [
    { role: 'system' as const, content: hint ? `${buildContext()}\n\n## 思考模式\n${hint}` : buildContext() },
    ...cleanHistory(history).map((h) => ({
      role: h.role,
      // 之前的回复也按约定的 JSON 格式给模型看，避免它被纯文本带偏、在 JSON 模式下回空
      content: h.role === 'assistant' ? JSON.stringify({ reply: h.content, calls: [] }) : h.content,
    })),
    { role: 'user' as const, content: message },
  ];
}

type CallEvent = { status: string } | { call: AiCallResult };

/** 造插件：转发生成进度，成功后插件已装好并放上看板 */
async function* createPlugin(params: Record<string, any>): AsyncGenerator<CallEvent> {
  const request = String(params.request ?? '').trim();
  const base = { plugin: SYSTEM_PLUGIN, action: 'createPlugin', params };
  if (!request) {
    yield { call: { ...base, ok: false, label: '创建新插件', error: '没说清楚要做什么插件' } };
    return;
  }
  yield { status: '正在造插件…' };
  try {
    for await (const ev of generatePluginStream(request, { install: true })) {
      if (ev.type === 'status') yield { status: ev.text.replace('插件 JSON', '插件') };
      else if (ev.type === 'progress') yield { status: `正在造插件…（已写 ${ev.chars} 字）` };
      else if (ev.type === 'error') {
        yield { call: { ...base, ok: false, label: '创建新插件', error: ev.error } };
        return;
      } else if (ev.type === 'done') {
        const r = ev.response;
        if (r.ok === true) {
          yield { call: { ...base, plugin: r.plugin.id, ok: true, label: `新插件「${r.plugin.name}」已上线` } };
        } else {
          const fail = r as Extract<typeof r, { ok: false }>;
          const detail = fail.details?.length ? `：${fail.details.slice(0, 2).join('；')}` : '';
          yield { call: { ...base, ok: false, label: '创建新插件', error: `${fail.error}${detail}` } };
        }
        return;
      }
    }
  } catch (e) {
    yield { call: { ...base, ok: false, label: '创建新插件', error: (e as Error).message } };
  }
}

/** 逐个校验并执行模型给出的调用，产出阶段提示和每个执行结果 */
async function* runCalls(out: any): AsyncGenerator<CallEvent> {
  const board = new Set(getState().layout.cards);
  let created = 0;
  for (const c of (Array.isArray(out.calls) ? out.calls : []).slice(0, 5)) {
    const params = c?.params && typeof c.params === 'object' ? c.params : {};
    if (c?.plugin === SYSTEM_PLUGIN && c?.action === 'createPlugin') {
      // 一轮最多造一个，避免一句话刷出一堆插件
      if (created++) {
        yield { call: { plugin: SYSTEM_PLUGIN, action: 'createPlugin', params, ok: false, label: '创建新插件', error: '一次只能造一个插件' } };
        continue;
      }
      yield* createPlugin(params);
      continue;
    }
    const def = getPlugin(String(c?.plugin));
    const action = def?.actions?.find((a) => a.name === c?.action);
    if (!def || !action || !board.has(def.id)) {
      yield {
        call: {
          plugin: String(c?.plugin),
          action: String(c?.action),
          params,
          ok: false,
          error: '插件或动作不存在',
        },
      };
      continue;
    }
    try {
      runAction(def.id, action.name, params, 'ai');
      yield { call: { plugin: def.id, action: action.name, params, ok: true, label: `${def.name} · ${action.label}` } };
    } catch (e) {
      yield {
        call: {
          plugin: def.id,
          action: action.name,
          params,
          ok: false,
          label: `${def.name} · ${action.label}`,
          error: (e as Error).message,
        },
      };
    }
  }
}

export async function chat(message: string, history: History = [], mode: ThinkMode = 'balanced'): Promise<ChatResponse> {
  if (!message.trim()) return { ok: false, reply: '', calls: [], error: '请输入内容' };
  const cfg = modeOf(mode);
  const started = Date.now();

  const raw = await callLLM(buildMessages(message, history, mode), {
    json: true,
    temperature: cfg.temperature,
    maxTokens: cfg.maxTokens,
    timeoutMs: cfg.timeoutMs,
    model: cfg.model?.(),
  });

  let out: any;
  try {
    out = extractJson(raw);
  } catch {
    // 解析失败时把原文（截断 300 字）当回复，不报错、不白屏
    const text = raw.trim().slice(0, 300);
    if (!text) return { ok: false, reply: '', calls: [], error: '模型没有返回内容，请重试' };
    return { ok: true, reply: text, calls: [], mode, ms: Date.now() - started };
  }

  const calls: AiCallResult[] = [];
  for await (const ev of runCalls(out)) if ('call' in ev) calls.push(ev.call);

  const reply = String(out.reply || '').trim();
  return {
    ok: true,
    reply: reply || (calls.length ? '已完成。' : '我没找到相关信息，可以换个说法再问一次。'),
    calls,
    mode,
    ms: Date.now() - started,
  };
}

/** 流式事件：delta = 新增回复文字，status = 阶段提示，call = 一个动作的执行结果，done = 最终响应 */
export type ChatStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'status'; text: string }
  | { type: 'call'; call: AiCallResult }
  | { type: 'done'; response: ChatResponse }
  | { type: 'error'; error: string };

/** 与 chat 相同的决策逻辑，但边收边吐 reply 文字，并在每个动作执行后立即上报 */
export async function* chatStream(
  message: string,
  history: History = [],
  mode: ThinkMode = 'balanced',
): AsyncGenerator<ChatStreamEvent> {
  if (!message.trim()) {
    yield { type: 'done', response: { ok: false, reply: '', calls: [], error: '请输入内容' } };
    return;
  }

  const cfg = modeOf(mode);
  const started = Date.now();
  let raw = '';
  let shown = '';
  let gotDelta = false;
  try {
    for await (const piece of callLLMStream(buildMessages(message, history, mode), {
      json: true,
      temperature: cfg.temperature,
      maxTokens: cfg.maxTokens,
      // 流式按「首字之后还在吐」计时，给足余量
      timeoutMs: Math.max(cfg.timeoutMs, 60000),
      model: cfg.model?.(),
    })) {
      raw += piece;
      const current = partialReply(raw);
      if (current.length > shown.length && current.startsWith(shown)) {
        yield { type: 'delta', text: current.slice(shown.length) };
        shown = current;
        gotDelta = true;
      }
    }
  } catch (e) {
    yield { type: 'error', error: explainAiError(e) };
    return;
  }

  let out: any;
  try {
    out = extractJson(raw);
  } catch {
    const reply = shown || raw.trim().slice(0, 300);
    if (!reply) {
      yield { type: 'error', error: '模型没有返回内容，请重试' };
      return;
    }
    if (!gotDelta) yield { type: 'delta', text: reply };
    yield { type: 'done', response: { ok: true, reply, calls: [], mode, ms: Date.now() - started } };
    return;
  }

  // reply 字段不一定在输出最前面，收完后补齐没流出去的部分
  const finalReply = String(out.reply || '').trim();
  if (finalReply.length > shown.length && finalReply.startsWith(shown)) {
    yield { type: 'delta', text: finalReply.slice(shown.length) };
  } else if (!gotDelta && finalReply) {
    yield { type: 'delta', text: finalReply };
  }

  const calls: AiCallResult[] = [];
  if (Array.isArray(out.calls) && out.calls.length) {
    yield { type: 'status', text: '正在执行动作…' };
  }
  for await (const ev of runCalls(out)) {
    if ('status' in ev) {
      yield { type: 'status', text: ev.status };
      continue;
    }
    calls.push(ev.call);
    yield { type: 'call', call: ev.call };
  }

  yield {
    type: 'done',
    response: {
      ok: true,
      reply: finalReply || (calls.length ? '已完成。' : '我没找到相关信息，可以换个说法再问一次。'),
      calls,
      mode,
      ms: Date.now() - started,
    },
  };
}
