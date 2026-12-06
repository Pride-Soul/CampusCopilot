import type { PluginDef } from '../../shared/types';
import { deriveCampus } from './derive';

/**
 * 按 provider 的 adapter 名称合并派生字段（原始字段保留）。
 * 目前只有学校包使用 campus 适配器。
 */
export function withDerived(
  def: PluginDef | undefined,
  data: Record<string, any>,
  now: Date,
): Record<string, any> {
  if (!def || !def.adapter) return data;
  if (def.adapter === 'campus') return deriveCampus(data, now);
  return data;
}
