import type { AppState, PluginDef } from './types';
import { withComputed } from './computed';
import { withDerived } from '../server/campus/index';

export function extraOf(def: PluginDef, view: Record<string, any>, layout: AppState['layout']): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const dep of def.dependsOn || []) {
    const providerId = layout.bindings[dep] ?? dep;
    if (view[providerId]) out[dep] = view[providerId];
  }
  for (const [alias, id] of Object.entries(def.reads || {})) {
    if (view[id]) out[alias] = view[id];
  }
  return out;
}

export function viewState(base: AppState, getDef: (id: string) => PluginDef | undefined, now: Date): AppState {
  const data: Record<string, any> = {};
  for (const [id, value] of Object.entries(base.data)) {
    data[id] = withDerived(getDef(id), value, now);
  }
  // 第一遍：只看自己和 provider；第二遍：有 reads 的插件用别人算好的数据再算一次
  const raw = { ...data };
  for (const [id, value] of Object.entries(raw)) {
    const def = getDef(id);
    if (def?.computed) data[id] = withComputed(def, value, extraOf({ ...def, reads: undefined }, raw, base.layout), { now });
  }
  const firstPass = { ...data };
  for (const [id, value] of Object.entries(raw)) {
    const def = getDef(id);
    if (def?.computed && def.reads) data[id] = withComputed(def, value, extraOf(def, firstPass, base.layout), { now });
  }
  return { ...base, data };
}
