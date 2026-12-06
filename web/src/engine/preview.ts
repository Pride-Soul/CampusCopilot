/**
 * 预览数据源：后端未就绪时，用 fixtures 在浏览器里跑通同一套界面。
 * 动作执行用 shared/mutation.ts，和服务端同一份实现；仅用于预览，不替代服务端。
 */
import type { ActivityItem, AppState, Device, PluginsPayload, Presence } from '../../../shared/types';
import { FIXTURE_PLUGINS, FIXTURE_PRESETS, FIXTURE_PROVIDERS, buildFixtureState } from './fixtures';
import { applyAction } from '../../../shared/mutation';

const pad = (n: number) => String(n).padStart(2, '0');
const nowTime = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const nowClock = () => `${nowTime()}:${pad(new Date().getSeconds())}`;
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export interface PreviewSnapshot {
  plugins: PluginsPayload;
  state: AppState;
  presence: Presence;
  toasts: ActivityItem[];
}

export interface PreviewStore {
  subscribe(fn: () => void): () => void;
  getSnapshot(): PreviewSnapshot;
  dismissToast(id: string): void;
  runAction(pluginId: string, action: string, params?: Record<string, unknown>): void;
  setPreset(id: string): void;
  setCards(cards: string[]): void;
  setSchool(providerId: string): void;
  reset(): void;
}

const KEY = 'lifeos.preview.state';

function loadState(): AppState | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as AppState) : null;
  } catch {
    return null;
  }
}

export function createPreviewStore(device: Device): PreviewStore {
  const plugins: PluginsPayload = { plugins: FIXTURE_PLUGINS, providers: FIXTURE_PROVIDERS, presets: FIXTURE_PRESETS, errors: [] };
  const presence: Presence = { total: 1, pc: device === 'pc' ? 1 : 0, mobile: device === 'mobile' ? 1 : 0, watch: device === 'watch' ? 1 : 0 };
  let state = loadState() ?? buildFixtureState();
  let toasts: ActivityItem[] = [];
  const seen = new Set(state.activity.map((a) => a.id));
  let snapshot: PreviewSnapshot = { plugins, state, presence, toasts };
  const subs = new Set<() => void>();
  const commit = () => {
    snapshot = { plugins, state, presence, toasts };
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* 无痕模式等场景写不进去，忽略 */
    }
    subs.forEach((f) => f());
  };
  const bump = (patch: Partial<AppState>) => {
    state = { ...state, version: Math.max(Date.now(), state.version + 1), ...patch };
  };
  const toast = (a: ActivityItem) => {
    seen.add(a.id);
    toasts = [...toasts.slice(-2), a];
    window.setTimeout(() => {
      toasts = toasts.filter((t) => t.id !== a.id);
      commit();
    }, 4000);
  };
  const push = (item: Omit<ActivityItem, 'id' | 'time'>) => {
    const a: ActivityItem = { id: uid(), time: nowClock(), ...item };
    state = { ...state, activity: [...state.activity, a].slice(-30) };
    toast(a);
  };

  // 其他标签页改了数据：采纳更新的状态，并把新增的活动弹成 Toast（手表端据此震动并跳到提醒页）
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return;
    try {
      const next = JSON.parse(e.newValue) as AppState;
      if (next.version <= state.version) return;
      state = next;
      next.activity.filter((a) => !seen.has(a.id)).forEach(toast);
      commit();
    } catch {
      /* 忽略坏数据 */
    }
  });

  return {
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    getSnapshot: () => snapshot,
    dismissToast(id) {
      toasts = toasts.filter((t) => t.id !== id);
      commit();
    },
    runAction(pluginId, action, params = {}) {
      const p = FIXTURE_PLUGINS.find((x) => x.id === pluginId);
      const def = p?.actions?.find((a) => a.name === action);
      if (!p || !def) throw new Error(`插件 ${pluginId} 没有动作 ${action}`);
      const args: Record<string, unknown> = { ...params };
      for (const [k, d] of Object.entries(def.params ?? {})) {
        if (args[k] === undefined && d.default !== undefined) args[k] = d.default;
        if (args[k] !== undefined && d.type === 'number') args[k] = Number(args[k]);
      }
      bump({ data: { ...state.data, [pluginId]: applyAction(state.data[pluginId] ?? {}, def, args) } });
      push({ kind: 'action', source: device, text: `${p.name} · ${def.label}`, pluginId });
      if (def.emits) {
        for (const sub of FIXTURE_PLUGINS) {
          for (const s of sub.subscriptions ?? []) {
            if (s.event !== def.emits) continue;
            const act = s.suggestAction ? sub.actions?.find((a) => a.name === s.suggestAction) : undefined;
            push({
              kind: 'notify',
              source: 'system',
              text: s.notify,
              pluginId: sub.id,
              suggestAction: act ? { pluginId: sub.id, action: act.name, label: act.label } : undefined,
            });
          }
        }
      }
      commit();
    },
    setPreset(id) {
      const pr = FIXTURE_PRESETS.find((p) => p.id === id);
      if (!pr) throw new Error('预设不存在');
      bump({
        layout: {
          ...state.layout,
          presetId: id,
          cards: pr.plugins.filter((pid) => FIXTURE_PLUGINS.some((x) => x.id === pid)),
        },
      });
      push({ kind: 'system', source: 'system', text: `已切换到「${pr.name}」` });
      commit();
    },
    setCards(cards) {
      bump({ layout: { ...state.layout, cards } });
      commit();
    },
    setSchool(providerId) {
      const provider = FIXTURE_PROVIDERS.find((p) => p.id === providerId);
      if (!provider) throw new Error('学校包不存在');
      bump({ layout: { ...state.layout, bindings: { ...state.layout.bindings, campus: providerId } } });
      push({ kind: 'system', source: 'system', text: `已更换学校：${provider.name}` });
      commit();
    },
    reset() {
      state = buildFixtureState();
      toasts = [];
      seen.clear();
      state.activity.forEach((a) => seen.add(a.id));
      commit();
    },
  };
}
