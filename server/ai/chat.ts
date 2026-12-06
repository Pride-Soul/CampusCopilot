import fs from 'node:fs';
import type { AiCallResult, ChatResponse } from '../../shared/types';
import { getPlugin } from '../registry';
import { getState, runAction } from '../store';
import { callLLM, callLLMStream } from './llm';
import { extractJson } from './extractJson';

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
  const catalog = board.map((p) => ({
    plugin: p!.id,
    name: p!.name,
    actions: (p!.actions || []).map((a) => ({
      action: a.name,
      label: a.label,
      description: a.description,
      params: a.params || {},
    })),
  }));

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

function buildMessages(message: string, history: History) {
  return [
    { role: 'system' as const, content: buildContext() },
    ...history.slice(-6).map((h) => ({
      role: (h.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: String(h.content),
    })),
    { role: 'user' as const, content: message },
  ];
}

/** 从半截 JSON 里增量读取 reply 字符串，供流式展示（只认第一个 reply 字段） */
function partialReply(text: string): string {
  const m = text.match(/"reply"\s*:\s*"/);
  if (!m || m.index === undefined) return '';
  let i = m.index + m[0].length;
  let out = '';
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') break;
    if (ch === '\\') {
      const next = text[i + 1];
      if (next === undefined) break;
      if (next === 'u') {
        const hex = text.slice(i + 2, i + 6);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
        out += String.fromCharCode(parseInt(hex, 16));
        i += 6;
        continue;
      }
      const map: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '"': '"', '\\': '\\', '/': '/' };
      out += map[next] ?? next;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** 逐个校验并执行模型给出的调用，产出每个执行结果 */
function* iterCalls(out: any): Generator<AiCallResult> {
  const board = new Set(getState().layout.cards);
  for (const c of (Array.isArray(out.calls) ? out.calls : []).slice(0, 5)) {
    const params = c?.params && typeof c.params === 'object' ? c.params : {};
    const def = getPlugin(String(c?.plugin));
    const action = def?.actions?.find((a) => a.name === c?.action);
    if (!def || !action || !board.has(def.id)) {
      yield {
        plugin: String(c?.plugin),
        action: String(c?.action),
        params,
        ok: false,
        error: '插件或动作不存在',
      };
      continue;
    }
    try {
      runAction(def.id, action.name, params, 'ai');
      yield {
        plugin: def.id,
        action: action.name,
        params,
        ok: true,
        label: `${def.name} · ${action.label}`,
      };
    } catch (e) {
      yield {
        plugin: def.id,
        action: action.name,
        params,
        ok: false,
        label: `${def.name} · ${action.label}`,
        error: (e as Error).message,
      };
    }
  }
}

export async function chat(message: string, history: History = []): Promise<ChatResponse> {
  if (!message.trim()) return { ok: false, reply: '', calls: [], error: '请输入内容' };

  const raw = await callLLM(buildMessages(message, history), { json: true, temperature: 0.3, timeoutMs: 30000 });

  let out: any;
  try {
    out = extractJson(raw);
  } catch {
    // 解析失败时把原文（截断 300 字）当回复，不报错、不白屏
    const text = raw.trim().slice(0, 300);
    if (!text) return { ok: false, reply: '', calls: [], error: '模型没有返回内容，请重试' };
    return { ok: true, reply: text, calls: [] };
  }

  const calls: AiCallResult[] = [];
  for (const c of iterCalls(out)) calls.push(c);

  const reply = String(out.reply || '').trim();
  return {
    ok: true,
    reply: reply || (calls.length ? '已完成。' : '我没找到相关信息，可以换个说法再问一次。'),
    calls,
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
export async function* chatStream(message: string, history: History = []): AsyncGenerator<ChatStreamEvent> {
  if (!message.trim()) {
    yield { type: 'done', response: { ok: false, reply: '', calls: [], error: '请输入内容' } };
    return;
  }

  let raw = '';
  let shown = '';
  let gotDelta = false;
  try {
    for await (const piece of callLLMStream(buildMessages(message, history), {
      json: true,
      temperature: 0.3,
      timeoutMs: 60000,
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
    yield { type: 'error', error: (e as Error).message };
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
    yield { type: 'done', response: { ok: true, reply, calls: [] } };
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
  for (const call of iterCalls(out)) {
    calls.push(call);
    yield { type: 'call', call };
  }

  yield {
    type: 'done',
    response: {
      ok: true,
      reply: finalReply || (calls.length ? '已完成。' : '我没找到相关信息，可以换个说法再问一次。'),
      calls,
    },
  };
}
