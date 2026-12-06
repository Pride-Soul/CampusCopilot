/**
 * 模板解析（SPEC 5.2、11.3）：{{ }} 里是一段表达式（见 shared/expr.ts），
 * 最简单的就是字段路径 a.b.c、数组下标和 .length，也可以算数、调函数：{{ targetMl - todayMl }}、{{ sum(logs, 'amount') }}。
 * 整串就是一个 {{x}} 时返回原始值（数字、数组）；否则做字符串替换；算不出来显示 —。
 */
import type { AppState, PluginDef } from '../../../shared/types';
import { evalExpr, renderTemplate } from '../../../shared/expr';
import { withComputed } from '../../../shared/computed';

export function getPath(ctx: unknown, path: string): unknown {
  let cur: any = ctx;
  for (const seg of path.split('.')) {
    if (cur == null) return undefined;
    cur = seg === 'length' ? (Array.isArray(cur) || typeof cur === 'string' ? cur.length : undefined) : cur[seg];
  }
  return cur;
}

export function resolveValue(tpl: unknown, ctx: Record<string, unknown>): unknown {
  return renderTemplate(tpl, ctx);
}

export function resolveText(tpl: unknown, ctx: Record<string, unknown>): string {
  return String(resolveValue(tpl, ctx));
}

/** list / chart 的 source：字段名，或一段返回数组的表达式，如 filter(items, 'done', false) */
export function resolveSource(source: string, ctx: Record<string, unknown>): unknown[] {
  const direct = getPath(ctx, source);
  if (Array.isArray(direct)) return direct;
  try {
    const v = evalExpr(source.trim().replace(/^\{\{([\s\S]*)\}\}$/, '$1'), ctx);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** 渲染上下文 = 本插件数据（含计算字段）+ 依赖的 provider（键为 dependsOn 里的名字）+ reads 的插件（键为别名） */
export function buildContext(plugin: PluginDef, state: AppState): Record<string, unknown> {
  const deps: Record<string, unknown> = {};
  for (const dep of plugin.dependsOn ?? []) {
    const providerId = state.layout.bindings[dep] ?? dep;
    const data = state.data[providerId];
    if (data) deps[dep] = data;
  }
  // reads：别名 → 别的插件的数据，如 water.todayMl
  for (const [alias, id] of Object.entries(plugin.reads ?? {})) {
    const data = state.data[id];
    if (data) deps[alias] = data;
  }
  let own: Record<string, any> = state.data[plugin.id] ?? {};
  // 服务端已经算好；预览模式没有服务端，这里补算
  if (plugin.computed && Object.keys(plugin.computed).some((k) => !(k in own))) {
    own = withComputed(plugin, own, deps);
  }
  return { ...own, ...deps };
}
