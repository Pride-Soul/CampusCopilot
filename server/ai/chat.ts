import fs from 'node:fs';
import type { AiCallResult, ChatResponse } from '../../shared/types';
import { getPlugin } from '../registry';
import { getState, runAction } from '../store';
import { callLLM } from './llm';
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

export async function chat(
  message: string,
  history: { role: string; content: string }[] = [],
): Promise<ChatResponse> {
  if (!message.trim()) return { ok: false, reply: '', calls: [], error: '请输入内容' };

  const messages = [
    { role: 'system' as const, content: buildContext() },
    ...history.slice(-6).map((h) => ({
      role: (h.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: String(h.content),
    })),
    { role: 'user' as const, content: message },
  ];

  const raw = await callLLM(messages, { json: true, temperature: 0.3, timeoutMs: 30000 });

  let out: any;
  try {
    out = extractJson(raw);
  } catch {
    // 解析失败时把原文（截断 300 字）当回复，不报错、不白屏
    return { ok: true, reply: raw.trim().slice(0, 300), calls: [] };
  }

  const board = new Set(getState().layout.cards);
  const calls: AiCallResult[] = [];
  for (const c of (Array.isArray(out.calls) ? out.calls : []).slice(0, 5)) {
    const params = c?.params && typeof c.params === 'object' ? c.params : {};
    const def = getPlugin(String(c?.plugin));
    const action = def?.actions?.find((a) => a.name === c?.action);
    if (!def || !action || !board.has(def.id)) {
      calls.push({
        plugin: String(c?.plugin),
        action: String(c?.action),
        params,
        ok: false,
        error: '插件或动作不存在',
      });
      continue;
    }
    try {
      runAction(def.id, action.name, params, 'ai');
      calls.push({
        plugin: def.id,
        action: action.name,
        params,
        ok: true,
        label: `${def.name} · ${action.label}`,
      });
    } catch (e) {
      calls.push({
        plugin: def.id,
        action: action.name,
        params,
        ok: false,
        label: `${def.name} · ${action.label}`,
        error: (e as Error).message,
      });
    }
  }

  return {
    ok: true,
    reply: String(out.reply || (calls.length ? '已完成。' : '')),
    calls,
  };
}
