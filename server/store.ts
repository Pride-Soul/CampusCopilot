import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ActionDef, ActivityItem, AppState, Device, PluginDef } from '../shared/types';
import { applyMutation } from './mutation';
import { getPlugin, getPluginsPayload, loadAll, validatePlugin } from './registry';
import { withDerived } from './campus/index';
import { broadcast } from './bus';

const STORE_FILE = path.resolve(process.cwd(), 'server/data/store.json');
const GENERATED_DIR = path.resolve(process.cwd(), 'plugins/generated');

let state: AppState | null = null;

function isObject(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepClone<T>(value: T): T {
  return structuredClone(value);
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function timeText(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function getNow(): Date {
  const demo = process.env.DEMO_NOW;
  if (demo) {
    const parsed = new Date(demo);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function save(): void {
  if (!state) return;
  try {
    fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
    fs.writeFileSync(STORE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (error) {
    console.error('[保存状态失败]', error);
  }
}

function normalizeLoaded(raw: any): AppState {
  return {
    version: typeof raw.version === 'number' ? raw.version : Date.now(),
    data: isObject(raw.data) ? raw.data : {},
    layout: {
      presetId: typeof raw.layout?.presetId === 'string' ? raw.layout.presetId : null,
      cards: Array.isArray(raw.layout?.cards) ? raw.layout.cards.filter((id: unknown) => typeof id === 'string') : [],
      bindings: isObject(raw.layout?.bindings) ? raw.layout.bindings : {},
    },
    activity: Array.isArray(raw.activity) ? raw.activity.slice(-30) : [],
  };
}

function buildInitialState(previousVersion: number): AppState {
  const payload = getPluginsPayload();
  const presetId = process.env.DEFAULT_PRESET || 'minimal-life';
  const preset = payload.presets.find((item) => item.id === presetId) || payload.presets[0];
  const pluginIds = new Set(payload.plugins.map((plugin) => plugin.id));
  const cards = preset
    ? preset.plugins.filter((id) => pluginIds.has(id))
    : payload.plugins.map((plugin) => plugin.id);

  const schoolId = process.env.DEFAULT_SCHOOL || 'hzau-core';
  const school = payload.providers.find((provider) => provider.id === schoolId && provider.provides === 'campus')
    || payload.providers.find((provider) => provider.provides === 'campus');

  return {
    version: Math.max(Date.now(), previousVersion + 1),
    data: {},
    layout: {
      presetId: preset ? preset.id : null,
      cards,
      bindings: school ? { campus: school.id } : {},
    },
    activity: [],
  };
}

function isSchoolProvider(def: PluginDef | undefined): boolean {
  return !!def && def.type === 'provider' && def.provides === 'campus';
}

/**
 * 学校包是基础数据包：同一时间只能有一个生效。
 * 生效学校由 layout.bindings.campus 指定，缺失时回退 DEFAULT_SCHOOL。
 */
function activeSchoolId(payload = getPluginsPayload()): string | null {
  const schools = payload.providers.filter(isSchoolProvider);
  const bound = state?.layout?.bindings?.campus;
  if (bound && schools.some((provider) => provider.id === bound)) return bound;
  const preferred = process.env.DEFAULT_SCHOOL || 'hzau-core';
  const school = schools.find((provider) => provider.id === preferred) || schools[0];
  return school ? school.id : null;
}

function ensurePluginData(): void {
  if (!state) return;
  const payload = getPluginsPayload();
  const activeSchool = activeSchoolId(payload);
  let changed = false;

  // 绑定始终指向当前唯一生效的学校包
  if (activeSchool && state.layout.bindings.campus !== activeSchool) {
    state.layout.bindings = { ...state.layout.bindings, campus: activeSchool };
    changed = true;
  }

  // 未生效的学校包不保留数据，避免多个学校包同时存在
  for (const provider of payload.providers) {
    if (isSchoolProvider(provider) && provider.id !== activeSchool && state.data[provider.id]) {
      delete state.data[provider.id];
      changed = true;
    }
  }

  for (const def of [...payload.plugins, ...payload.providers]) {
    if (isSchoolProvider(def) && def.id !== activeSchool) continue;
    if (!state.data[def.id]) {
      state.data[def.id] = deepClone(def.initialData) as Record<string, any>;
      changed = true;
    }
  }
  if (changed) save();
}

function ensureInit(): AppState {
  if (state) return state;
  try {
    const raw = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    if (isObject(raw) && isObject(raw.data) && isObject(raw.layout)) {
      state = normalizeLoaded(raw);
      ensurePluginData();
      return state;
    }
  } catch {
    // 文件不存在或损坏，按 initialData 重建
  }
  state = buildInitialState(0);
  ensurePluginData();
  save();
  return state;
}

export function getState(): AppState {
  const base = ensureInit();
  ensurePluginData();
  const now = getNow();
  const data: Record<string, any> = {};
  for (const [id, value] of Object.entries(base.data)) {
    data[id] = withDerived(getPlugin(id), value, now);
  }
  return { ...base, data };
}

function resolveParams(action: ActionDef, input: Record<string, unknown>): Record<string, any> {
  const result: Record<string, any> = { ...(input || {}) };
  for (const [name, def] of Object.entries(action.params || {})) {
    if (result[name] === undefined && def.default !== undefined) result[name] = def.default;
    if (result[name] === undefined) continue;
    if (def.type === 'number') {
      const value = Number(result[name]);
      if (!Number.isFinite(value)) throw new Error(`参数 ${name} 必须是数字`);
      result[name] = value;
    } else if (def.type === 'boolean') {
      result[name] = result[name] === true || result[name] === 'true';
    } else {
      result[name] = String(result[name]);
    }
  }
  return result;
}

export function runAction(
  pluginId: string,
  actionName: string,
  params: Record<string, unknown> = {},
  source: Device = 'pc',
): AppState {
  const base = ensureInit();
  const def = getPlugin(pluginId);
  if (!def) throw new Error(`插件 ${pluginId} 不存在`);
  if (def.type !== 'plugin') throw new Error(`${def.name} 不提供动作`);
  const action = (def.actions || []).find((item) => item.name === actionName);
  if (!action) throw new Error(`插件 ${def.name} 没有动作 ${actionName}`);

  const resolved = resolveParams(action, params || {});
  const nextData = applyMutation(base.data[pluginId] || {}, action.mutation, resolved);

  const activities: ActivityItem[] = [{
    id: randomUUID(),
    time: timeText(new Date()),
    kind: 'action',
    source: source || 'pc',
    text: `${def.name} · ${action.label}`,
    pluginId,
  }];

  if (action.emits) {
    for (const subscriber of getPluginsPayload().plugins) {
      for (const subscription of subscriber.subscriptions || []) {
        if (subscription.event !== action.emits) continue;
        let suggestAction: ActivityItem['suggestAction'];
        if (subscription.suggestAction) {
          const target = (subscriber.actions || []).find((item) => item.name === subscription.suggestAction);
          suggestAction = {
            pluginId: subscriber.id,
            action: subscription.suggestAction,
            label: target ? target.label : subscription.suggestAction,
          };
        }
        activities.push({
          id: randomUUID(),
          time: timeText(new Date()),
          kind: 'notify',
          source: 'system',
          text: subscription.notify,
          pluginId: subscriber.id,
          suggestAction,
        });
      }
    }
  }

  state = {
    ...base,
    version: base.version + 1,
    data: { ...base.data, [pluginId]: nextData },
    activity: [...base.activity, ...activities].slice(-30),
  };
  save();

  for (const activity of activities) broadcast('toast', activity);
  const snapshot = getState();
  broadcast('state', snapshot);
  return snapshot;
}

export function setLayout(
  input: { presetId?: string; cards?: string[]; bindings?: Record<string, string> },
  _source?: Device,
): AppState {
  const base = ensureInit();
  const payload = getPluginsPayload();
  const layout = { ...base.layout, bindings: { ...base.layout.bindings } };

  if (typeof input.presetId === 'string') {
    const preset = payload.presets.find((item) => item.id === input.presetId);
    if (!preset) throw new Error(`预设 ${input.presetId} 不存在`);
    const pluginIds = new Set(payload.plugins.map((plugin) => plugin.id));
    layout.presetId = preset.id;
    layout.cards = preset.plugins.filter((id) => pluginIds.has(id));
  }
  if (Array.isArray(input.cards)) {
    const pluginIds = new Set(payload.plugins.map((plugin) => plugin.id));
    layout.cards = input.cards.filter((id) => typeof id === 'string' && pluginIds.has(id));
  }
  if (isObject(input.bindings)) {
    for (const [capability, providerId] of Object.entries(input.bindings)) {
      const provider = payload.providers.find((item) => item.id === providerId && item.provides === capability);
      if (!provider) throw new Error(`找不到提供能力 ${capability} 的学校包 ${providerId}`);
      layout.bindings[capability] = provider.id;
    }
  }

  state = { ...base, version: base.version + 1, layout };
  save();
  const snapshot = getState();
  broadcast('state', snapshot);
  return snapshot;
}

export function importProviderData(
  providerId: string,
  patch: Record<string, unknown>,
  _source?: Device,
): AppState {
  const base = ensureInit();
  const def = getPlugin(providerId);
  if (!def) throw new Error(`学校包 ${providerId} 不存在`);
  if (def.type !== 'provider') throw new Error(`${def.name} 不是学校包`);
  if (isSchoolProvider(def) && def.id !== activeSchoolId()) {
    throw new Error(`请先切换到「${def.name}」再导入数据`);
  }
  if (!isObject(patch)) throw new Error('导入数据必须是对象');

  const allowed = new Set(Object.keys(def.initialData));
  const unknown = Object.keys(patch).filter((key) => !allowed.has(key));
  if (unknown.length) throw new Error(`不支持导入字段：${unknown.join('、')}`);

  const current = deepClone(base.data[providerId] || {});
  state = {
    ...base,
    version: base.version + 1,
    data: { ...base.data, [providerId]: { ...current, ...deepClone(patch) } },
  };
  save();
  const snapshot = getState();
  broadcast('state', snapshot);
  return snapshot;
}

export function resetAll(): AppState {
  const previous = ensureInit();
  try {
    for (const name of fs.readdirSync(GENERATED_DIR)) {
      if (name.endsWith('.json')) fs.unlinkSync(path.join(GENERATED_DIR, name));
    }
  } catch {
    // 目录不存在时忽略
  }
  loadAll();
  state = buildInitialState(previous.version);
  ensurePluginData();
  save();
  broadcast('plugins', getPluginsPayload());
  const snapshot = getState();
  broadcast('state', snapshot);
  return snapshot;
}

export function installGeneratedPlugin(def: PluginDef): PluginDef {
  ensureInit();
  const errors = validatePlugin(def);
  if (errors.length) throw new Error(errors.join('；'));

  const finalDef: PluginDef = deepClone(def);
  finalDef.author = 'ai';
  const baseId = finalDef.id;
  let suffix = 2;
  let id = baseId;
  while (getPlugin(id)) {
    id = `${baseId}-${suffix}`;
    suffix += 1;
  }
  finalDef.id = id;

  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(GENERATED_DIR, `${id}.plugin.json`),
    JSON.stringify(finalDef, null, 2),
    'utf8',
  );
  loadAll();
  ensurePluginData();

  const base = state!;
  const activity: ActivityItem = {
    id: randomUUID(),
    time: timeText(new Date()),
    kind: 'system',
    source: 'ai',
    text: `✨ AI 新插件「${finalDef.name}」已上线`,
    pluginId: id,
  };
  state = {
    ...base,
    version: base.version + 1,
    layout: { ...base.layout, cards: [...base.layout.cards, id] },
    activity: [...base.activity, activity].slice(-30),
  };
  save();

  broadcast('plugins', getPluginsPayload());
  broadcast('toast', activity);
  broadcast('state', getState());
  return finalDef;
}
