import { randomUUID } from 'node:crypto';
import type { Mutation } from '../shared/types';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function getPath(source: any, path: string): any {
  if (!path) return undefined;
  return path.split('.').reduce((acc, key) => {
    if (acc === undefined || acc === null) return undefined;
    if (key === 'length' && (Array.isArray(acc) || typeof acc === 'string')) return acc.length;
    return acc[key];
  }, source);
}

function resolve(value: unknown, data: Record<string, any>, params: Record<string, any>): unknown {
  if (typeof value !== 'string') return value;
  if (value.startsWith('$params.')) return params[value.slice('$params.'.length)];
  if (value === '$now') {
    const now = new Date();
    return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  }
  if (value === '$today') {
    const now = new Date();
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }
  if (value === '$nowMs') {
    return Date.now();
  }
  if (value.startsWith('$pick.')) {
    const field = value.slice('$pick.'.length);
    const list = data[field];
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error(`字段 ${field} 没有可抽取的内容`);
    }
    return list[Math.floor(Math.random() * list.length)];
  }
  if (value.startsWith('$data.')) {
    return getPath(data, value.slice('$data.'.length));
  }
  return value;
}

/**
 * 声明式 mutation 引擎（纯函数）：set → increment → append → toggleItem。
 * 返回新的数据对象，不修改入参。
 */
export function applyMutation(
  data: Record<string, any>,
  mutation: Mutation,
  params: Record<string, unknown>,
): Record<string, any> {
  const result = structuredClone(data || {});
  const input = params || {};

  for (const [field, value] of Object.entries(mutation.set || {})) {
    result[field] = resolve(value, result, input);
  }

  for (const [field, value] of Object.entries(mutation.increment || {})) {
    const delta = Number(resolve(value, result, input));
    if (!Number.isFinite(delta)) {
      throw new Error(`字段 ${field} 的增量不是数字`);
    }
    const base = Number(result[field] ?? 0);
    if (!Number.isFinite(base)) {
      throw new Error(`字段 ${field} 当前值不是数字`);
    }
    result[field] = Math.round((base + delta) * 100) / 100;
  }

  for (const [field, template] of Object.entries(mutation.append || {})) {
    const list = result[field];
    if (!Array.isArray(list)) {
      throw new Error(`字段 ${field} 不是数组，无法追加`);
    }
    const item: Record<string, any> = {};
    for (const [key, value] of Object.entries(template || {})) {
      item[key] = resolve(value, result, input);
    }
    if (item.id === undefined || item.id === null || item.id === '') {
      item.id = randomUUID();
    }
    list.push(item);
    if (list.length > 200) list.splice(0, list.length - 200);
    result[field] = list;
  }

  for (const [field, key] of Object.entries(mutation.toggleItem || {})) {
    const list = result[field];
    if (!Array.isArray(list)) {
      throw new Error(`字段 ${field} 不是数组，无法勾选`);
    }
    const target = list.find((item) => item && String(item.id) === String(input.id));
    if (!target) {
      throw new Error(`未找到 id 为 ${String(input.id)} 的条目`);
    }
    target[key] = !target[key];
  }

  return result;
}
