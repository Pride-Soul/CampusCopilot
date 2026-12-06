/**
 * 模板解析（SPEC 5.2、11.3）：{{path}} 支持 a.b.c、数组下标和 .length。
 * 整串就是一个 {{x}} 时返回原始值（数字、数组）；否则做字符串替换；找不到显示 —。
 */
import type { AppState, PluginDef } from '../../../shared/types';

export function getPath(ctx: unknown, path: string): unknown {
  let cur: any = ctx;
  for (const seg of path.split('.')) {
    if (cur == null) return undefined;
    cur = seg === 'length' ? (Array.isArray(cur) || typeof cur === 'string' ? cur.length : undefined) : cur[seg];
  }
  return cur;
}

const WHOLE = /^\{\{\s*([^}]+?)\s*\}\}$/;
const PART = /\{\{\s*([^}]+?)\s*\}\}/g;
const show = (v: unknown) => (v === undefined || v === null ? '—' : v);

export function resolveValue(tpl: unknown, ctx: Record<string, unknown>): unknown {
  if (typeof tpl !== 'string') return tpl;
  const whole = tpl.match(WHOLE);
  if (whole) return show(getPath(ctx, whole[1]));
  return tpl.replace(PART, (_m, p: string) => String(show(getPath(ctx, p))));
}

export function resolveText(tpl: unknown, ctx: Record<string, unknown>): string {
  return String(resolveValue(tpl, ctx));
}

/** 渲染上下文 = 本插件数据 + 每个依赖的数据（键为 dependsOn 里写的名字） */
export function buildContext(plugin: PluginDef, state: AppState): Record<string, unknown> {
  const ctx: Record<string, unknown> = { ...(state.data[plugin.id] ?? {}) };
  for (const dep of plugin.dependsOn ?? []) {
    const providerId = state.layout.bindings[dep] ?? dep;
    const data = state.data[providerId];
    if (data) ctx[dep] = data;
  }
  return ctx;
}
