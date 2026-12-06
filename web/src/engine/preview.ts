/**
 * 预览数据源：后端未就绪时，用 fixtures 在浏览器里跑通同一套界面。
 * 动作执行用 shared/mutation.ts，和服务端同一份实现；仅用于预览，不替代服务端。
 */
import type { ActivityItem, AppState, Device, PluginsPayload, Presence } from '../../../shared/types';
import { extraOf, viewState } from '../../../shared/viewState';
import { sameValue, type PhoneSyncRequest, type PhoneSyncResult, type SyncBaseline } from '../../../shared/phoneSync';
import { FIXTURE_PLUGINS, FIXTURE_PRESETS, FIXTURE_PROVIDERS, buildFixtureState } from './fixtures';
import { applyAction, applyMutation, periodKey } from '../../../shared/mutation';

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
  importProviderData(id: string, data: Record<string, unknown>): void;
  refresh(): void;
  syncRequest(server: string): PhoneSyncRequest;
  applySync(server: string, request: PhoneSyncRequest, response: PhoneSyncResult): void;
}

const KEY = 'lifeos.preview.state';

interface LocalBoardOptions {
  plugins: PluginsPayload;
  initialState(): AppState;
}

interface LocalRecord {
  state: AppState;
  marks: Record<string, string>;
  baselines: Record<string, SyncBaseline>;
}

const PHONE_KEY = 'campuscopilot.phone.state';

function loadState(key: string): Partial<LocalRecord> {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const saved = JSON.parse(raw);
    return key === PHONE_KEY ? saved : { state: saved };
  } catch {
    return {};
  }
}

export function createPreviewStore(device: Device, local?: LocalBoardOptions): PreviewStore {
  const plugins = local?.plugins ??
    { plugins: FIXTURE_PLUGINS, providers: FIXTURE_PROVIDERS, presets: FIXTURE_PRESETS, errors: [] };
  const getDef = (id: string) => [...plugins.plugins, ...plugins.providers].find(def => def.id === id);
  const presence: Presence = { total: 1, pc: device === 'pc' ? 1 : 0, mobile: device === 'mobile' ? 1 : 0, watch: device === 'watch' ? 1 : 0 };
  const key = local ? PHONE_KEY : KEY;
  const loaded = loadState(key);
  const initial = local?.initialState ?? buildFixtureState;
  const defaults = initial();
  let state = loaded.state ?? defaults;
  if (local && loaded.state) {
    const saved = loaded.state;
    state = {
      ...saved,
      data: Object.fromEntries(Object.entries(defaults.data).map(([id, value]) =>
        [id, { ...value, ...saved.data[id] }])),
    };
  }
  let marks = loaded.marks ?? {};
  let baselines = loaded.baselines ?? {};
  let toasts: ActivityItem[] = [];
  const seen = new Set(state.activity.map((a) => a.id));
  const displayState = () => local ? viewState(state, getDef, new Date()) : state;
  let snapshot: PreviewSnapshot = { plugins, state: displayState(), presence, toasts };
  const subs = new Set<() => void>();
  const commit = () => {
    try {
      window.localStorage.setItem(key, JSON.stringify(local ? { state, marks, baselines } : state));
    } catch {
      if (local) {
        const saved = loadState(key);
        state = saved.state ?? initial();
        marks = saved.marks ?? {};
        baselines = saved.baselines ?? {};
        throw new Error('手机存储写入失败，请释放空间后重试');
      }
    }
    snapshot = { plugins, state: displayState(), presence, toasts };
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
  if (!local) window.addEventListener('storage', (e) => {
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
      const p = plugins.plugins.find((x) => x.id === pluginId);
      const def = p?.actions?.find((a) => a.name === action);
      if (!p || !def) throw new Error(`插件 ${pluginId} 没有动作 ${action}`);
      const args: Record<string, unknown> = { ...params };
      for (const [k, d] of Object.entries(def.params ?? {})) {
        if (args[k] === undefined && d.default !== undefined) args[k] = d.default;
        if (args[k] !== undefined && d.type === 'number') args[k] = Number(args[k]);
      }
      const extra = local ? extraOf(p, displayState().data, state.layout) : undefined;
      bump({ data: { ...state.data, [pluginId]: applyAction(state.data[pluginId] ?? {}, def, args, { extra }) } });
      push({ kind: 'action', source: device, text: `${p.name} · ${def.label}`, pluginId });
      if (def.emits) {
        for (const sub of plugins.plugins) {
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
      const pr = plugins.presets.find((p) => p.id === id);
      if (!pr) throw new Error('预设不存在');
      bump({
        layout: {
          ...state.layout,
          presetId: id,
          cards: pr.plugins.filter((pid) => plugins.plugins.some((x) => x.id === pid)),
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
      const provider = plugins.providers.find((p) => p.id === providerId);
      if (!provider) throw new Error('学校包不存在');
      bump({ layout: { ...state.layout, bindings: { ...state.layout.bindings, campus: providerId } } });
      push({ kind: 'system', source: 'system', text: `已更换学校：${provider.name}` });
      commit();
    },
    importProviderData(id, patch) {
      const def = getDef(id);
      if (def?.type !== 'provider' || def.provides === 'campus' && id !== state.layout.bindings.campus) {
        throw new Error('请先切换到对应学校，再导入数据');
      }
      if (Object.keys(patch).some(field => !Object.hasOwn(def.initialData, field))) {
        throw new Error('包含不支持的导入字段');
      }
      bump({ data: { ...state.data, [id]: { ...state.data[id], ...patch } } });
      commit();
    },
    refresh() {
      if (!local) return;
      const now = new Date();
      let data = state.data;
      let nextMarks = marks;
      for (const def of plugins.plugins) {
        def.resets?.forEach((reset, i) => {
          const key = `${def.id}#${i}`;
          const today = periodKey(reset.every, now);
          const last = marks[key];
          if (last === today) return;
          if (last !== undefined && data[def.id]) {
            const extra = extraOf(def, viewState({ ...state, data }, getDef, now).data, state.layout);
            data = { ...data, [def.id]: applyMutation(data[def.id], reset.mutation, { period: last }, {
              now, extra: { ...extra, period: last },
            }) };
          }
          nextMarks = { ...nextMarks, [key]: today };
        });
      }
      if (data !== state.data) bump({ data });
      if (nextMarks !== marks) {
        marks = nextMarks;
        commit();
      } else {
        snapshot = { ...snapshot, state: displayState() };
        subs.forEach((f) => f());
      }
    },
    syncRequest(server) {
      return { data: state.data, baseline: baselines[server] ?? {}, school: state.layout.bindings.campus };
    },
    applySync(server, request, response) {
      const data = { ...state.data };
      const baseline = { ...baselines[server] };
      for (const [id, fields] of Object.entries(response.baseline)) {
        if (!Object.hasOwn(data, id)) continue;
        const prior = { ...baseline[id] };
        const updated = { ...data[id] };
        for (const [field, pair] of Object.entries(fields)) {
          if (!Object.hasOwn(updated, field)) continue;
          const sent = request.data[id]?.[field];
          if (sameValue(updated[field], sent)) updated[field] = pair.local;
          else if (!sameValue(pair.local, sent)) continue;
          prior[field] = pair;
        }
        data[id] = updated;
        baseline[id] = prior;
      }
      baselines = { ...baselines, [server]: baseline };
      bump({ data });
      commit();
    },
    reset() {
      state = initial();
      marks = {};
      toasts = [];
      seen.clear();
      state.activity.forEach((a) => seen.add(a.id));
      commit();
    },
  };
}
