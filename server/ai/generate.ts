import fs from 'node:fs';
import type { GenerateResponse, PluginDef } from '../../shared/types';
import { loadAll, validatePlugin } from '../registry';
import { installGeneratedPlugin } from '../store';
import { callLLM } from './llm';
import { extractJson } from './extractJson';

const PROMPT = new URL('./prompts/generate.md', import.meta.url);

/** SPEC 10.5 图标白名单：白名单外统一改成 widgets */
export const ICONS = new Set(
  `water_drop local_drink restaurant lunch_dining local_cafe menu_book auto_stories translate school
local_library fitness_center directions_run directions_walk self_improvement sports_basketball
bedtime alarm timer schedule event calendar_month checklist task_alt edit_note lightbulb
savings payments account_balance_wallet shopping_cart music_note mood favorite psychology
eco spa pets medication monitor_heart wb_sunny emoji_events star cake casino groups code widgets`.split(/\s+/),
);

/** 把模型输出规整成合法插件：强制普通插件、清理能力字段、id/图标/尺寸兜底 */
export function normalize(raw: any): PluginDef {
  const def = { ...raw } as PluginDef;
  def.type = 'plugin';
  def.version = '1.0.0';
  def.author = 'ai';
  def.dependsOn = [];
  delete (def as any).adapter;
  delete (def as any).provides;
  def.id =
    String(def.id || '')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'ai-plugin';
  if (!ICONS.has(String(def.icon))) def.icon = 'widgets';
  def.themeColor = 'tertiary';
  def.actions ||= [];
  if (def.views?.card && !['1x1', '2x1', '2x2'].includes(String(def.views.card.size))) {
    def.views.card.size = '2x1';
  }
  if (def.views && !def.views.wear) def.views.wear = { summary: def.name };
  return def;
}

/** 一句话生成插件：最多 2 次，校验失败把错误回传模型修正；成功才落盘 */
export async function generatePlugin(
  prompt: string,
  opts: { install?: boolean } = {},
): Promise<GenerateResponse & { raw?: string }> {
  if (!prompt.trim()) return { ok: false, error: '请描述你想要的插件', attempts: 0 };
  const started = Date.now();
  loadAll();

  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: fs.readFileSync(PROMPT, 'utf8') },
    { role: 'user', content: `用户需求：${prompt}` },
  ];

  let errors: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const raw = await callLLM(messages, {
      json: true,
      temperature: 0.4,
      maxTokens: 2500,
      timeoutMs: 60000,
    });

    let def: PluginDef | null = null;
    try {
      def = normalize(extractJson(raw));
      errors = validatePlugin(def);
    } catch (e) {
      errors = [(e as Error).message];
    }

    if (def && !errors.length) {
      const plugin = opts.install ? installGeneratedPlugin(def) : def;
      return { ok: true, plugin, attempts: attempt, ms: Date.now() - started };
    }

    messages.push({ role: 'assistant', content: raw });
    messages.push({
      role: 'user',
      content: `上次输出有以下问题：${errors.join('；')}。请只输出修正后的完整 JSON。`,
    });
  }

  return {
    ok: false,
    error: 'AI 生成的插件未通过安全校验',
    details: errors,
    attempts: 2,
  };
}
