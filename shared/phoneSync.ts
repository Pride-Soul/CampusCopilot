import type { PluginDef } from './types';

export type PluginData = Record<string, Record<string, unknown>>;
export type SyncBaseline = Record<string, Record<string, { local: unknown; remote: unknown }>>;
export interface PhoneSyncRequest {
  data: PluginData;
  baseline: SyncBaseline;
  school?: string;
}
export interface PhoneSyncResult {
  baseline: SyncBaseline;
  conflicts: string[];
}

export function phoneInitialData(def: PluginDef): Record<string, unknown> {
  const original = structuredClone(def.initialData);
  switch (def.id) {
    case 'hzau-core':
      return { ...original, courses: [], scores: [], exams: [], sports: { courses: [] } };
    case 'todo':
      return { ...original, items: [] };
    case 'expense':
      return { ...original, monthTotal: 0, records: [] };
    case 'water-tracker':
      return { ...original, todayMl: 0 };
    case 'canteen-review':
      return { ...original, reviews: [] };
    default:
      return original;
  }
}

export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
      a.every((value, index) => sameValue(value, b[index]));
  }
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every(key => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
}
