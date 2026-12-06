/**
 * 声明式 mutation 引擎（纯函数，服务端和前端预览共用）。
 *
 * 顺序：set → increment → append → update → toggleItem → remove。
 * 值可以是：
 *   - 字面量；
 *   - 旧写法（整串）：$params.x / $data.x / $pick.x / $now / $today / $nowMs；
 *   - 表达式模板：「{{ todayMl + params.amount }}」（整串返回原始值，混排时拼字符串）。
 * 表达式里能用：本插件当前数据的字段、params（动作参数）、prev（执行前的数据）、
 * item（update / remove 里正在处理的条目）、依赖的数据（如 campus），以及 expr.ts 的白名单函数。
 */
import type { ActionDef, Mutation } from './types';
import { ExprError, WHOLE_TPL, evalExpr, renderTemplate, type EvalOptions } from './expr';

const pad = (n: number) => String(n).padStart(2, '0');
const MAX_ITEMS = 200;

export interface MutationOptions extends EvalOptions {
  /** 额外可读的数据，如 dependsOn 的 provider：{ campus: {...} } */
  extra?: Record<string, unknown>;
  /** 生成条目 id */
  uid?: () => string;
}

function defaultUid(): string {
  const c = (globalThis as any).crypto;
  return c?.randomUUID ? c.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getPath(source: any, path: string): any {
  return path.split('.').reduce((acc, key) => {
    if (acc === undefined || acc === null) return undefined;
    if (key === 'length' && (Array.isArray(acc) || typeof acc === 'string')) return acc.length;
    return Object.prototype.hasOwnProperty.call(acc, key) ? acc[key] : undefined;
  }, source);
}

interface Ctx {
  data: Record<string, any>;
  prev: Record<string, any>;
  params: Record<string, any>;
  opts: MutationOptions;
  item?: Record<string, any>;
}

function scopeOf(c: Ctx): Record<string, unknown> {
  return { ...(c.opts.extra || {}), ...c.data, params: c.params, prev: c.prev, ...(c.item ? { item: c.item } : {}) };
}

function resolve(value: unknown, c: Ctx): unknown {
  if (typeof value !== 'string') return value;
  const now = c.opts.now ?? new Date();
  // 旧写法
  if (value.startsWith('$params.')) return c.params[value.slice(8)];
  if (value === '$now') return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  if (value === '$today') return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  if (value === '$nowMs') return now.getTime();
  if (value.startsWith('$pick.')) {
    const list = getPath(c.data, value.slice(6));
    if (!Array.isArray(list) || list.length === 0) throw new Error(`字段 ${value.slice(6)} 没有可抽取的内容`);
    return list[Math.floor(Math.random() * list.length)];
  }
  if (value.startsWith('$data.')) return getPath(c.data, value.slice(6));
  // 表达式模板
  if (!value.includes('{{')) return value;
  const whole = value.match(WHOLE_TPL);
  try {
    if (whole && !whole[1].includes('}}')) return evalExpr(whole[1].trim(), scopeOf(c), c.opts);
  } catch (e) {
    throw new Error(`表达式出错：${(e as Error).message}`);
  }
  return renderTemplate(value, scopeOf(c), c.opts, '');
}

function findById(list: any[], id: unknown): any {
  return list.find((item) => item && String(item.id) === String(id));
}

/** remove / update 里 { "$where": "表达式" } 表示按条件匹配多条 */
function whereOf(spec: unknown): string | null {
  return spec && typeof spec === 'object' && !Array.isArray(spec) && typeof (spec as any).$where === 'string'
    ? (spec as any).$where
    : null;
}

function test(where: string, c: Ctx, item: any): boolean {
  try {
    return !!evalExpr(where, scopeOf({ ...c, item }), c.opts);
  } catch (e) {
    throw new Error(`条件出错：${(e as Error).message}`);
  }
}

export function applyMutation(
  data: Record<string, any>,
  mutation: Mutation,
  params: Record<string, unknown> = {},
  opts: MutationOptions = {},
): Record<string, any> {
  const result = structuredClone(data || {});
  const c: Ctx = { data: result, prev: structuredClone(data || {}), params: (params || {}) as Record<string, any>, opts };
  const uid = opts.uid ?? defaultUid;

  for (const [field, value] of Object.entries(mutation.set || {})) {
    result[field] = resolve(value, c);
  }

  for (const [field, value] of Object.entries(mutation.increment || {})) {
    const delta = Number(resolve(value, c));
    if (!Number.isFinite(delta)) throw new Error(`字段 ${field} 的增量不是数字`);
    const base = Number(result[field] ?? 0);
    if (!Number.isFinite(base)) throw new Error(`字段 ${field} 当前值不是数字`);
    result[field] = Math.round((base + delta) * 100) / 100;
  }

  for (const [field, template] of Object.entries(mutation.append || {})) {
    const list = result[field];
    if (!Array.isArray(list)) throw new Error(`字段 ${field} 不是数组，无法追加`);
    const item: Record<string, any> = {};
    for (const [key, value] of Object.entries(template || {})) item[key] = resolve(value, c);
    if (item.id === undefined || item.id === null || item.id === '') item.id = uid();
    list.push(item);
    if (list.length > MAX_ITEMS) list.splice(0, list.length - MAX_ITEMS);
  }

  for (const [field, spec] of Object.entries(mutation.update || {})) {
    const list = result[field];
    if (!Array.isArray(list)) throw new Error(`字段 ${field} 不是数组，无法修改`);
    const where = whereOf(spec);
    const targets = where ? list.filter((item) => test(where, c, item)) : [findById(list, c.params.id)].filter(Boolean);
    if (!where && !targets.length) throw new Error(`未找到 id 为 ${String(c.params.id)} 的条目`);
    for (const item of targets) {
      const ic = { ...c, item: { ...item } };
      for (const [key, value] of Object.entries(spec || {})) {
        if (key === '$where' || key === 'id') continue;
        item[key] = resolve(value, ic);
      }
    }
  }

  for (const [field, key] of Object.entries(mutation.toggleItem || {})) {
    const list = result[field];
    if (!Array.isArray(list)) throw new Error(`字段 ${field} 不是数组，无法勾选`);
    const target = findById(list, c.params.id);
    if (!target) throw new Error(`未找到 id 为 ${String(c.params.id)} 的条目`);
    target[key] = !target[key];
  }

  for (const [field, spec] of Object.entries(mutation.remove || {})) {
    const list = result[field];
    if (!Array.isArray(list)) throw new Error(`字段 ${field} 不是数组，无法删除`);
    const where = whereOf(spec);
    if (where) {
      result[field] = list.filter((item) => !test(where, c, item));
    } else {
      const id = spec === true ? c.params.id : resolve(spec, c);
      if (!findById(list, id)) throw new Error(`未找到 id 为 ${String(id)} 的条目`);
      result[field] = list.filter((item) => !(item && String(item.id) === String(id)));
    }
  }

  return result;
}

/** 执行一个动作：先看 when 条件，再改数据 */
export function applyAction(
  data: Record<string, any>,
  action: Pick<ActionDef, 'mutation' | 'when' | 'whenFail'>,
  params: Record<string, unknown> = {},
  opts: MutationOptions = {},
): Record<string, any> {
  if (action.when) {
    let ok: unknown;
    try {
      ok = evalExpr(action.when, { ...(opts.extra || {}), ...data, params }, opts);
    } catch (e) {
      throw new Error(e instanceof ExprError ? `条件写错了：${e.message}` : (e as Error).message);
    }
    if (!ok) {
      throw new Error(action.whenFail ? String(renderTemplate(action.whenFail, { ...data, params }, opts, '')) : '现在还不能执行这个动作');
    }
  }
  return applyMutation(data, action.mutation, params, opts);
}

/** 本周期的标识：day → 2026-12-06；week → 那周周一的日期；month → 2026-12 */
export function periodKey(every: 'day' | 'week' | 'month', now: Date): string {
  const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (every === 'month') return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  if (every === 'week') {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return ymd(d);
  }
  return ymd(now);
}
