/**
 * 插件自动化（triggers）：定时、事件、条件三种触发，结果是推送提醒和/或执行本插件的动作。
 *
 * - 定时：每 30 秒检查一次，到点后 15 分钟内补触发（服务刚好重启也不会错过），每天最多一次。
 * - 事件：每次执行动作都会发出「插件id.动作名」，动作写了 emits 的再发一个自定义事件名。
 * - 条件：数据变化后和每次定时检查时重新求值，从不成立变成成立才触发（边沿），第一次见到只记录不触发。
 * - 连锁：自动执行的动作也会发事件，最多连锁 3 层，避免规则互相触发死循环。
 * 触发进度存在 store 的 marks 里（auto:插件id#序号），重启不丢。
 */
import type { ActivityItem, PluginDef, TriggerDef } from '../shared/types';
import { evalExpr, renderTemplate } from '../shared/expr';
import { periodKey } from '../shared/mutation';
import { getPluginsPayload } from './registry';
import { extraOf, getMark, getNow, getState, onActionRun, pushActivities, runAction, setMarks, type ActionRunEvent } from './store';

const MAX_DEPTH = 3;
const LATE_MINUTES = 15;

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

type EventInfo = { name: string; plugin: string; action: string; params: Record<string, unknown> };

/** 只有看板上的插件才会自动运行 */
function activePlugins(): PluginDef[] {
  const cards = new Set(getState().layout.cards);
  return getPluginsPayload().plugins.filter((p) => cards.has(p.id) && p.triggers?.length);
}

function scopeOf(def: PluginDef, event?: EventInfo): Record<string, unknown> {
  const s = getState();
  return { ...extraOf(def, s.data, s.layout), ...(s.data[def.id] || {}), ...(event ? { event } : {}) };
}

function dayMatches(days: TriggerDef['on']['days'], now: Date): boolean {
  if (!days) return true;
  const d = now.getDay() === 0 ? 7 : now.getDay();
  if (days === 'weekdays') return d <= 5;
  if (days === 'weekends') return d >= 6;
  return Array.isArray(days) && days.map(Number).includes(d);
}

/** once 限流：本周期已经触发过就跳过 */
function onceBlocked(key: string, t: TriggerDef, now: Date): boolean {
  return !!t.once && getMark(`${key}:once`) === periodKey(t.once, now);
}

function fire(def: PluginDef, index: number, t: TriggerDef, reason: string, depth: number, event?: EventInfo): void {
  const key = `auto:${def.id}#${index}`;
  const now = getNow();
  if (onceBlocked(key, t, now)) return;
  if (t.once) setMarks({ [`${key}:once`]: periodKey(t.once, now) });

  if (t.action && depth < MAX_DEPTH) {
    const scope = scopeOf(def, event);
    const params: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(t.params || {})) params[k] = renderTemplate(v, scope, { now }, null);
    try {
      runAction(def.id, t.action, params, 'system', { depth: depth + 1, auto: reason });
    } catch (error) {
      // 条件不满足（when）等属于正常情况，不打扰用户
      console.warn(`[自动化] ${def.id} · ${t.action} 未执行：${(error as Error).message}`);
    }
  }

  if (t.notify) {
    const scope = scopeOf(def, event);
    const text = String(renderTemplate(t.notify, scope, { now }, '—')).trim();
    let suggestAction: ActivityItem['suggestAction'];
    if (t.suggestAction) {
      const a = def.actions?.find((x) => x.name === t.suggestAction);
      if (a) suggestAction = { pluginId: def.id, action: a.name, label: a.label };
    }
    if (text) pushActivities([{ kind: 'notify', source: 'system', text, pluginId: def.id, suggestAction }]);
  }
}

/** 条件触发：从不成立 → 成立的那一刻 */
function checkConditions(depth: number): void {
  for (const def of activePlugins()) {
    def.triggers!.forEach((t, i) => {
      if (!t.on.when) return;
      const key = `auto:${def.id}#${i}`;
      let ok = false;
      try {
        ok = !!evalExpr(t.on.when, scopeOf(def), { now: getNow() });
      } catch {
        ok = false;
      }
      const last = getMark(key);
      const nowState = ok ? '1' : '0';
      if (last === nowState) return;
      setMarks({ [key]: nowState });
      if (ok && last !== undefined) fire(def, i, t, '条件满足', depth);
    });
  }
}

function checkTimes(): void {
  const now = getNow();
  const today = ymd(now);
  const minutes = now.getHours() * 60 + now.getMinutes();
  for (const def of activePlugins()) {
    def.triggers!.forEach((t, i) => {
      const m = t.on.time?.match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return;
      const key = `auto:${def.id}#${i}`;
      if (getMark(key) === today) return;
      const at = Number(m[1]) * 60 + Number(m[2]);
      if (minutes < at) return;
      // 记下今天已处理；超过补触发窗口的就不再补
      setMarks({ [key]: today });
      if (minutes - at <= LATE_MINUTES && dayMatches(t.on.days, now)) fire(def, i, t, `定时 ${t.on.time}`, 0);
    });
  }
}

function onEvent(ev: ActionRunEvent): void {
  const names = [`${ev.pluginId}.${ev.action}`, ev.emits].filter(Boolean) as string[];
  for (const def of activePlugins()) {
    def.triggers!.forEach((t, i) => {
      if (!t.on.event || !names.includes(t.on.event)) return;
      // 自己的动作触发自己的同一个动作会死循环，跳过
      if (def.id === ev.pluginId && t.action === ev.action) return;
      fire(def, i, t, `因为 ${t.on.event}`, ev.depth, {
        name: t.on.event,
        plugin: ev.pluginId,
        action: ev.action,
        params: ev.params,
      });
    });
  }
  checkConditions(ev.depth);
}

/** 立即检查一次定时和条件（测试用） */
export function tickAutomation(): void {
  checkTimes();
  checkConditions(0);
}

let started = false;

export function startAutomation(): void {
  if (started) return;
  started = true;
  onActionRun(onEvent);
  const tick = () => {
    try {
      checkTimes();
      checkConditions(0);
    } catch (error) {
      console.error('[自动化检查失败]', error);
    }
  };
  tick();
  setInterval(tick, 30_000).unref?.();
}
