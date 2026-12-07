/** AI 生成插件的规整：服务端和手机 App 本地造插件共用 */
import type { PluginDef } from './types';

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
