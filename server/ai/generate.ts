import fs from 'node:fs';
import type { GenerateResponse, PluginDef } from '../../shared/types';
import { getPluginsPayload, loadAll, validatePlugin } from '../registry';
import { installGeneratedPlugin } from '../store';
import { callLLMStream } from './llm';
import { extractJson } from './extractJson';
import { normalize } from '../../shared/pluginNormalize';

export { ICONS, normalize } from '../../shared/pluginNormalize';

const PROMPT = new URL('./prompts/generate.md', import.meta.url);

/** 已安装插件的字段和动作，供 reads / triggers 引用（模型要知道别人有哪些字段、会发什么事件） */
function installedCatalog(): string {
  const lines = getPluginsPayload().plugins.map((p) => {
    const fields = [...Object.keys(p.initialData || {}), ...Object.keys(p.computed || {})].join(', ');
    const actions = (p.actions || []).map((a) => `${p.id}.${a.name}`).join(', ');
    return `- ${p.id}（${p.name}）字段：${fields || '无'}；事件：${actions || '无'}`;
  });
  return `## 已安装的插件\n${lines.join('\n')}`;
}

/** 流式事件：status = 阶段提示，progress = 已接收字符数，done = 最终结果，error = 失败 */
export type GenerateStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'progress'; chars: number }
  | { type: 'done'; response: GenerateResponse }
  | { type: 'error'; error: string };

/** 一句话生成插件（流式版）：真实上报生成阶段与接收进度；校验逻辑与 generatePlugin 一致 */
export async function* generatePluginStream(
  prompt: string,
  opts: { install?: boolean } = {},
): AsyncGenerator<GenerateStreamEvent> {
  if (!prompt.trim()) {
    yield { type: 'done', response: { ok: false, error: '请描述你想要的插件', attempts: 0 } };
    return;
  }
  const started = Date.now();
  loadAll();

  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: `${fs.readFileSync(PROMPT, 'utf8')}\n\n${installedCatalog()}` },
    { role: 'user', content: `用户需求：${prompt}` },
  ];

  let errors: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    yield { type: 'status', text: attempt === 1 ? '正在生成插件 JSON…' : '正在根据校验结果修正…' };

    let raw = '';
    let lastChars = 0;
    try {
      for await (const piece of callLLMStream(messages, {
        json: true,
        temperature: 0.4,
        maxTokens: 2500,
        timeoutMs: 60000,
      })) {
        raw += piece;
        if (raw.length - lastChars >= 80) {
          lastChars = raw.length;
          yield { type: 'progress', chars: raw.length };
        }
      }
    } catch (e) {
      yield { type: 'error', error: (e as Error).message };
      return;
    }

    yield { type: 'status', text: '正在校验插件…' };
    let def: PluginDef | null = null;
    try {
      def = normalize(extractJson(raw));
      errors = validatePlugin(def);
    } catch (e) {
      errors = [(e as Error).message];
    }

    if (def && !errors.length) {
      const plugin = opts.install ? installGeneratedPlugin(def) : def;
      yield {
        type: 'done',
        response: { ok: true, plugin, attempts: attempt, ms: Date.now() - started },
      };
      return;
    }

    messages.push({ role: 'assistant', content: raw });
    messages.push({
      role: 'user',
      content: `上次输出有以下问题：${errors.join('；')}。请只输出修正后的完整 JSON。`,
    });
  }

  yield {
    type: 'done',
    response: { ok: false, error: 'AI 生成的插件未通过安全校验', details: errors, attempts: 2 },
  };
}

/** 一句话生成插件：最多 2 次，校验失败把错误回传模型修正；成功才落盘 */
export async function generatePlugin(
  prompt: string,
  opts: { install?: boolean } = {},
): Promise<GenerateResponse & { raw?: string }> {
  let final: GenerateResponse | null = null;
  for await (const ev of generatePluginStream(prompt, opts)) {
    if (ev.type === 'done') final = ev.response;
    else if (ev.type === 'error') return { ok: false, error: ev.error, attempts: 0 };
  }
  return final!;
}
