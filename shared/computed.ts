/**
 * 计算字段：插件在 computed 里声明「字段名 → 表达式」，读数据时现算现合并，不存盘。
 * 服务端 getState 会算好（Copilot、手表都能直接读）；前端预览模式没有服务端，也调这一份。
 */
import type { PluginDef } from './types';
import { evalExpr, type EvalOptions } from './expr';

export function withComputed(
  def: Pick<PluginDef, 'computed'> | undefined,
  data: Record<string, any>,
  extra: Record<string, unknown> = {},
  opts: EvalOptions = {},
): Record<string, any> {
  if (!def?.computed) return data;
  const out: Record<string, any> = { ...data };
  for (const [key, src] of Object.entries(def.computed)) {
    try {
      // 允许写成 {{ }}，也允许直接写表达式
      const expr = src.trim().replace(/^\{\{([\s\S]*)\}\}$/, '$1');
      const v = evalExpr(expr, { ...extra, ...out }, opts);
      out[key] = typeof v === 'number' && !Number.isFinite(v) ? null : v;
    } catch {
      out[key] = null;
    }
  }
  return out;
}
