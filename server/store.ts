import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ActionDef, ActivityItem, AppState, Device, PluginDef } from '../shared/types';
import { applyAction, applyMutation, periodKey } from './mutation';
import { extraOf, viewState } from '../shared/viewState';
import { phoneInitialData, sameValue, type PhoneSyncResult } from '../shared/phoneSync';
export { extraOf } from '../shared/viewState';
import { getPlugin, getPluginsPayload, loadAll, validatePlugin } from './registry';
import { withDerived } from './campus/index';
import { broadcast } from './bus';

const STORE_FILE = path.resolve(process.cwd(), 'server/data/store.json');
const GENERATED_DIR = path.resolve(process.cwd(), 'plugins/generated');

let state: AppState | null = null;
/**
 * 周期重置、自动化的进度标记，跟 state 一起存盘但不下发给前端。
 * 如 `water-tracker#0` → 上次重置所在的周期，`auto:todo#1` → 上次触发的日期。
 */
let marks: Record<string, string> = {};

export function getMark(key: string): string | undefined {
  return marks[key];
}

export function setMarks(patch: Record<string, string>): void {
  let changed = false;
  for (const [k, v] of Object.entries(patch)) {
    if (marks[k] !== v) {
      marks[k] = v;
      changed = true;
    }
  }
  if (changed) save();
}

/* ---------- 动作执行后的监听（自动化用） ---------- */

export interface ActionRunEvent {
  pluginId: string;
  action: string;
  params: Record<string, unknown>;
  emits?: string;
  /** 自动化连锁触发的层数，防止无限循环 */
  depth: number;
}

const actionListeners: ((ev: ActionRunEvent) => void)[] = [];

export function onActionRun(fn: (ev: ActionRunEvent) => void): void {
  actionListeners.push(fn);
}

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

export function getNow(): Date {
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
    fs.writeFileSync(STORE_FILE, JSON.stringify({ ...state, marks }, null, 2), 'utf8');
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
  const presetId = process.env.DEFAULT_PRESET || 'hzau-student';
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
    } else if (def.type === 'plugin') {
      // 插件升级后新增的字段：用初始值补上，已有数据不动
      for (const [key, value] of Object.entries(def.initialData || {})) {
        if (!(key in state.data[def.id])) {
          state.data[def.id][key] = deepClone(value);
          changed = true;
        }
      }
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
      marks = isObject(raw.marks) ? raw.marks : isObject(raw.resetMarks) ? raw.resetMarks : {};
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

/** 插件依赖的数据（已合并派生字段），键为 dependsOn 里写的名字，如 { campus: {...} } */
function depsOf(def: PluginDef, data: Record<string, any>, layout: AppState['layout'], now: Date): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const dep of def.dependsOn || []) {
    const providerId = layout.bindings[dep] ?? dep;
    const raw = data[providerId];
    if (raw) out[dep] = withDerived(getPlugin(providerId), raw, now);
  }
  return out;
}

/**
 * 表达式能读到的「别人的数据」：dependsOn 的 provider + reads 声明的插件。
 * view 是 getState() 的 data（已含派生和计算字段）。
 */
/**
 * 周期重置：进入新的一天/周/月后第一次读写数据时执行一次。
 * 第一次见到某条规则只记下当前周期，不重置（避免一装上插件数据就被清空）。
 */
function applyResets(): boolean {
  const base = ensureInit();
  const now = getNow();
  let data = base.data;
  let changed = false;
  for (const def of getPluginsPayload().plugins) {
    (def.resets || []).forEach((reset, index) => {
      const key = `${def.id}#${index}`;
      const period = periodKey(reset.every, now);
      const last = marks[key];
      if (last === period) return;
      marks[key] = period;
      changed = true;
      if (last === undefined || !data[def.id]) return;
      try {
        const next = applyMutation(data[def.id], reset.mutation, { period: last }, {
          now,
          extra: { ...depsOf(def, data, base.layout, now), period: last },
        });
        data = { ...data, [def.id]: next };
      } catch (error) {
        console.error(`[周期重置失败] ${def.id}`, error);
      }
    });
  }
  if (!changed) return false;
  state = { ...base, version: data === base.data ? base.version : base.version + 1, data };
  save();
  return data !== base.data;
}

export function getState(): AppState {
  ensureInit();
  ensurePluginData();
  applyResets();
  const base = state!;
  const now = getNow();
  return viewState(base, getPlugin, now);
}

/** 过了零点没人操作时也要重置：每分钟看一眼，变了就推给所有设备 */
setInterval(() => {
  try {
    if (state && applyResets()) broadcast('state', getState());
  } catch (error) {
    console.error('[周期重置检查失败]', error);
  }
}, 60_000).unref?.();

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
  source: Device | 'system' = 'pc',
  meta: { depth?: number; auto?: string } = {},
): AppState {
  ensureInit();
  applyResets();
  const view = getState().data;
  const base = state!;
  const def = getPlugin(pluginId);
  if (!def) throw new Error(`插件 ${pluginId} 不存在`);
  if (def.type !== 'plugin') throw new Error(`${def.name} 不提供动作`);
  const action = (def.actions || []).find((item) => item.name === actionName);
  if (!action) throw new Error(`插件 ${def.name} 没有动作 ${actionName}`);

  const resolved = resolveParams(action, params || {});
  const now = getNow();
  const nextData = applyAction(base.data[pluginId] || {}, action, resolved, {
    now,
    extra: extraOf(def, view, base.layout),
  });

  const activities: ActivityItem[] = [{
    id: randomUUID(),
    time: timeText(new Date()),
    kind: 'action',
    source: source || 'pc',
    text: meta.auto ? `⚙️ ${def.name} · ${action.label}（${meta.auto}）` : `${def.name} · ${action.label}`,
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

  const ev: ActionRunEvent = { pluginId, action: actionName, params: resolved, emits: action.emits, depth: meta.depth ?? 0 };
  for (const fn of actionListeners) {
    try {
      fn(ev);
    } catch (error) {
      console.error('[自动化执行失败]', error);
    }
  }
  // 自动化可能又改了数据，返回最新的
  return getState();
}

/** 追加活动（提醒等），推给所有设备 */
export function pushActivities(items: Omit<ActivityItem, 'id' | 'time'>[]): void {
  if (!items.length) return;
  const base = ensureInit();
  const activities = items.map((item) => ({ id: randomUUID(), time: timeText(new Date()), ...item }) as ActivityItem);
  state = { ...base, version: base.version + 1, activity: [...base.activity, ...activities].slice(-30) };
  save();
  for (const activity of activities) broadcast('toast', activity);
  broadcast('state', getState());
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
  marks = {};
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

/**
 * 删除 AI 生成的插件：删定义文件、数据和首页卡片。内置插件只能移出首页，不能删。
 */
export function deleteGeneratedPlugin(id: string, source: Device = 'pc'): AppState {
  ensureInit();
  const def = getPlugin(id);
  if (!def || def.type !== 'plugin') throw new Error(`插件 "${id}" 不存在`);
  const file = path.join(GENERATED_DIR, `${id}.plugin.json`);
  if (def.author !== 'ai' || !fs.existsSync(file)) throw new Error('内置插件不能删除，可以在首页移出');
  fs.unlinkSync(file);
  loadAll();
  // 周期重置、自动化的进度标记也一起清掉
  marks = Object.fromEntries(Object.entries(marks).filter(([key]) => !key.startsWith(`${id}#`) && !key.startsWith(`auto:${id}#`)));

  const base = state!;
  const data = { ...base.data };
  delete data[id];
  const activity: ActivityItem = {
    id: randomUUID(),
    time: timeText(new Date()),
    kind: 'system',
    source,
    text: `🗑 已删除插件「${def.name}」`,
  };
  state = {
    ...base,
    data,
    version: base.version + 1,
    layout: { ...base.layout, cards: base.layout.cards.filter((card) => card !== id) },
    activity: [...base.activity, activity].slice(-30),
  };
  save();

  broadcast('plugins', getPluginsPayload());
  broadcast('toast', activity);
  const snapshot = getState();
  broadcast('state', snapshot);
  return snapshot;
}

export function syncPhoneData(input: unknown): PhoneSyncResult {
  if (!isObject(input) || !isObject(input.data) || !isObject(input.baseline)) {
    throw new Error('同步请求格式无效');
  }
  getState();
  const base = state!;
  const result: PhoneSyncResult = { baseline: {}, conflicts: [] };
  const next = { ...base.data };
  let changed = false;
  const { plugins, providers } = getPluginsPayload();
  for (const def of [...plugins, ...providers]) {
    const mobile = Object.hasOwn(input.data, def.id) ? input.data[def.id] : undefined;
    if (!isObject(mobile)) continue;
    if (isSchoolProvider(def) && (def.id !== input.school || def.id !== activeSchoolId())) {
      if (def.id === input.school) result.conflicts.push(`${def.name}（两端当前学校不同）`);
      continue;
    }
    const server = base.data[def.id];
    if (!server) continue;
    const updated = { ...server };
    const phoneDefaults = phoneInitialData(def);
    const saved = Object.hasOwn(input.baseline, def.id) && isObject(input.baseline[def.id])
      ? input.baseline[def.id] : {};
    const accepted: PhoneSyncResult['baseline'][string] = {};
    let pluginChanged = false;
    let conflict = false;
    for (const [field, initial] of Object.entries(def.initialData)) {
      if (!Object.hasOwn(mobile, field)) continue;
      const local = mobile[field];
      const remote = Object.hasOwn(server, field) ? server[field] : initial;
      const prior = Object.hasOwn(saved, field) && isObject(saved[field]) ? saved[field] : undefined;
      const localChanged = !sameValue(local, prior && Object.hasOwn(prior, 'local') ? prior.local : phoneDefaults[field]);
      const remoteChanged = !sameValue(remote, prior && Object.hasOwn(prior, 'remote') ? prior.remote : initial);

      if (localChanged && remoteChanged && !sameValue(local, remote)) {
        conflict = true;
        continue;
      }
      if (localChanged && !remoteChanged) {
        const compatible = Array.isArray(initial) ? Array.isArray(local) &&
          (!initial.length || !isObject(initial[0]) || local.every(isObject))
          : isObject(initial) ? isObject(local) : initial === null || typeof initial === typeof local;
        if (!compatible) throw new Error(`${def.name}数据格式不兼容`);
        updated[field] = local;
        pluginChanged = true;
      }
      accepted[field] = {
        local: remoteChanged ? remote : local,
        remote: localChanged ? local : remote,
      };
    }
    if (conflict) {
      result.conflicts.push(def.name);
      continue;
    }
    if (pluginChanged) {
      next[def.id] = updated;
      changed = true;
    }
    result.baseline[def.id] = accepted;
  }
  if (changed) {
    const staged = { ...base, data: next, version: base.version + 1 };
    const temp = `${STORE_FILE}.sync-${randomUUID()}`;
    try {
      fs.writeFileSync(temp, JSON.stringify({ ...staged, marks }, null, 2), 'utf8');
      fs.renameSync(temp, STORE_FILE);
    } catch (error) {
      try { fs.unlinkSync(temp); } catch { /* 文件未创建 */ }
      throw error;
    }
    state = staged;
    broadcast('state', getState());
  }
  return result;
}
