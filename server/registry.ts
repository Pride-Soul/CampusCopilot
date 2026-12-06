import fs from 'node:fs';
import path from 'node:path';
import type { PluginDef, PluginsPayload, Preset } from '../shared/types';
import { withDerived } from './campus/index';
import { checkExpr, evalExpr, rootNames, templateExprs } from '../shared/expr';
import { withComputed } from '../shared/computed';

type LoadError = { file: string; errors: string[] };

const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const BLOCK_TYPES = ['metric', 'countdown', 'progress', 'list', 'form', 'chart', 'action_button', 'sketch'];
const MUTATION_KEYS = ['set', 'increment', 'append', 'update', 'toggleItem', 'remove'];
const RESET_EVERY = ['day', 'week', 'month'];
const LEGACY_VALUE = /^\$(params\.|data\.|pick\.|now$|today$|nowMs$)/;
/** 表达式里总能用的名字（mutation 里） */
const MUTATION_NAMES = ['params', 'prev', 'item', 'period'];
const INPUT_TYPES = ['text', 'number', 'date', 'select'];

let pluginList: PluginDef[] = [];
let providerList: PluginDef[] = [];
let presetList: Preset[] = [];
let errors: LoadError[] = [];
let byId = new Map<string, PluginDef>();
let providerByKey = new Map<string, PluginDef>();
let knownProviderKeys = new Set<string>();
/** 本次加载里所有普通插件（含还没校验的），给 reads 校验用 */
let pluginCandidates = new Map<string, PluginDef>();

function isObject(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function listJson(dir: string): string[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

function getPath(source: any, pathText: string): any {
  if (!pathText) return undefined;
  return pathText.split('.').reduce((acc, key) => {
    if (acc === undefined || acc === null) return undefined;
    if (key === 'length' && (Array.isArray(acc) || typeof acc === 'string')) return acc.length;
    return acc[key];
  }, source);
}

function buildContext(def: PluginDef, deps: string[]): Record<string, any> {
  const data = isObject(def.initialData) ? def.initialData : {};
  const ctx: Record<string, any> = { ...data };
  const now = new Date();
  for (const dep of deps) {
    if (typeof dep !== 'string') continue;
    const provider = providerByKey.get(dep);
    if (provider && isObject(provider.initialData)) {
      ctx[dep] = withDerived(provider, structuredClone(provider.initialData), now);
    }
  }
  for (const [alias, id] of Object.entries(isObject(def.reads) ? def.reads : {})) {
    const target = pluginCandidates.get(String(id));
    if (target && isObject(target.initialData)) ctx[alias] = withComputed(target, structuredClone(target.initialData), {}, { now });
  }
  const depData = Object.fromEntries(Object.entries(ctx).filter(([k]) => !(k in data)));
  return { ...withComputed(def, data, depData, { now }), ...depData };
}

/** 检查一段表达式：语法对不对、引用的顶层字段在不在 */
function checkOneExpr(at: string, src: string, names: Set<string>, errs: string[]): void {
  const syntax = checkExpr(src);
  if (syntax) {
    errs.push(`${at}：${syntax}`);
    return;
  }
  const missing = rootNames(src).filter((n) => !names.has(n));
  if (missing.length) errs.push(`${at}：表达式「${src}」引用了不存在的字段 ${missing.join('、')}`);
}

/** 递归检查对象里所有字符串中的 {{ }} */
function checkTemplates(at: string, value: unknown, names: Set<string>, errs: string[]): void {
  if (typeof value === 'string') {
    for (const src of templateExprs(value)) checkOneExpr(at, src, names, errs);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => checkTemplates(`${at}[${i}]`, v, names, errs));
  } else if (isObject(value)) {
    for (const [k, v] of Object.entries(value)) checkTemplates(`${at}.${k}`, v, names, errs);
  }
}

/** list / chart 的 source：字段名，或返回数组的表达式 */
function sourceArray(ctx: Record<string, any>, source: string): unknown {
  const direct = getPath(ctx, source);
  if (Array.isArray(direct) || checkExpr(source)) return direct;
  try {
    return evalExpr(source.replace(/^\{\{([\s\S]*)\}\}$/, '$1'), ctx);
  } catch {
    return undefined;
  }
}

function checkMutation(
  at: string,
  mutation: any,
  data: Record<string, any>,
  names: Set<string>,
  errs: string[],
): void {
  if (!isObject(mutation)) {
    errs.push(`${at} 必须是对象`);
    return;
  }
  const keys = Object.keys(mutation);
  if (keys.length === 0) errs.push(`${at} 至少要包含一种操作`);
  for (const key of keys) {
    if (!MUTATION_KEYS.includes(key)) errs.push(`${at} 含不支持的操作 "${key}"（可用：${MUTATION_KEYS.join(' / ')}）`);
    else if (!isObject(mutation[key])) errs.push(`${at}.${key} 必须是对象`);
  }
  const checkValue = (where: string, value: unknown) => {
    if (typeof value === 'string' && LEGACY_VALUE.test(value)) return;
    checkTemplates(where, value, names, errs);
  };
  const arrayField = (op: string, field: string) => {
    if (!Array.isArray(data[field])) errs.push(`${at}.${op}.${field} 对应的字段不是数组`);
  };
  for (const [field, value] of Object.entries(mutation.set || {})) checkValue(`${at}.set.${field}`, value);
  for (const [field, value] of Object.entries(mutation.increment || {})) {
    if (typeof value !== 'number' && typeof value !== 'string') {
      errs.push(`${at}.increment.${field} 必须是数字或表达式`);
    } else if (field in data && typeof data[field] !== 'number') {
      errs.push(`${at}.increment.${field} 对应的字段不是数字`);
    }
    checkValue(`${at}.increment.${field}`, value);
  }
  for (const [field, value] of Object.entries(mutation.append || {})) {
    arrayField('append', field);
    if (!isObject(value)) errs.push(`${at}.append.${field} 的元素模板必须是对象`);
    else for (const [k, v] of Object.entries(value)) checkValue(`${at}.append.${field}.${k}`, v);
  }
  for (const [field, value] of Object.entries(mutation.update || {})) {
    arrayField('update', field);
    if (!isObject(value)) {
      errs.push(`${at}.update.${field} 必须是对象（要改的字段 → 值）`);
      continue;
    }
    for (const [k, v] of Object.entries(value)) {
      if (k === '$where') {
        if (typeof v !== 'string') errs.push(`${at}.update.${field}.$where 必须是表达式字符串`);
        else checkOneExpr(`${at}.update.${field}.$where`, v, names, errs);
      } else checkValue(`${at}.update.${field}.${k}`, v);
    }
  }
  for (const [field, value] of Object.entries(mutation.toggleItem || {})) {
    arrayField('toggleItem', field);
    if (typeof value !== 'string') errs.push(`${at}.toggleItem.${field} 必须是布尔字段名`);
  }
  for (const [field, value] of Object.entries(mutation.remove || {})) {
    arrayField('remove', field);
    if (isObject(value)) {
      if (typeof value.$where !== 'string') errs.push(`${at}.remove.${field} 写对象时只能是 { "$where": "表达式" }`);
      else checkOneExpr(`${at}.remove.${field}.$where`, value.$where, names, errs);
    } else if (value !== true && typeof value !== 'string' && typeof value !== 'number') {
      errs.push(`${at}.remove.${field} 必须是 true、id 或 { "$where": "表达式" }`);
    } else checkValue(`${at}.remove.${field}`, value);
  }
}

function checkBlock(
  block: any,
  index: number,
  actionNames: Set<string>,
  ctx: Record<string, any>,
  errs: string[],
): void {
  const at = `views.card.blocks[${index}]`;
  if (!isObject(block)) {
    errs.push(`${at} 必须是对象`);
    return;
  }
  if (!BLOCK_TYPES.includes(block.type)) {
    errs.push(`${at}.type 必须是 ${BLOCK_TYPES.join(' / ')} 之一`);
    return;
  }
  const checkAction = (name: unknown, field: string) => {
    if (name === undefined) return;
    if (typeof name !== 'string' || !actionNames.has(name)) {
      errs.push(`${at}：${field} "${String(name)}" 未在 actions 中定义`);
    }
  };

  switch (block.type) {
    case 'metric':
      if (!nonEmpty(block.label) || !nonEmpty(block.value)) errs.push(`${at}（metric）缺少 label 或 value`);
      break;
    case 'countdown':
      if (block.minutes === undefined || block.minutes === null
        || (typeof block.minutes === 'string' && !block.minutes.trim())) {
        errs.push(`${at}（countdown）缺少 minutes`);
      }
      break;
    case 'progress':
      if (block.current === undefined || block.max === undefined) errs.push(`${at}（progress）缺少 current 或 max`);
      break;
    case 'list':
      if (!nonEmpty(block.source)) errs.push(`${at}（list）缺少 source`);
      else if (!Array.isArray(sourceArray(ctx, block.source))) errs.push(`${at}.source "${block.source}" 找不到数组`);
      checkAction(block.itemAction, 'action');
      break;
    case 'chart':
      if (!nonEmpty(block.source)) errs.push(`${at}（chart）缺少 source`);
      else if (!Array.isArray(sourceArray(ctx, block.source))) errs.push(`${at}.source "${block.source}" 找不到数组`);
      if (!nonEmpty(block.xField) || !nonEmpty(block.yField)) errs.push(`${at}（chart）缺少 xField 或 yField`);
      break;
    case 'form': {
      checkAction(block.action, 'action');
      if (!Array.isArray(block.fields) || block.fields.length === 0) {
        errs.push(`${at}（form）缺少 fields`);
      } else {
        block.fields.forEach((field: any, fieldIndex: number) => {
          const fieldAt = `${at}.fields[${fieldIndex}]`;
          if (!isObject(field)) {
            errs.push(`${fieldAt} 必须是对象`);
            return;
          }
          if (!nonEmpty(field.name) || !nonEmpty(field.label)) errs.push(`${fieldAt} 缺少 name 或 label`);
          if (!INPUT_TYPES.includes(field.inputType)) errs.push(`${fieldAt}.inputType 不合法`);
        });
      }
      break;
    }
    case 'action_button':
      checkAction(block.action, 'action');
      if (!nonEmpty(block.label)) errs.push(`${at}（action_button）缺少 label`);
      break;
    case 'sketch':
      checkAction(block.action, 'action');
      break;
  }
  checkTemplates(at, block, new Set(Object.keys(ctx)), errs);
}

/**
 * 校验插件定义，返回中文错误列表；空数组表示合法。
 */
export function validatePlugin(def: unknown): string[] {
  const errs: string[] = [];
  if (!isObject(def)) return ['插件定义必须是 JSON 对象'];

  if (typeof def.id !== 'string' || !ID_RE.test(def.id)) {
    errs.push('id 必须是小写字母、数字和短横线组成的字符串，如 water-tracker');
  }
  if (def.type !== 'plugin' && def.type !== 'provider') errs.push('type 必须是 "plugin" 或 "provider"');
  if (!nonEmpty(def.name)) errs.push('name 必须是非空字符串');
  if (!nonEmpty(def.description)) errs.push('description 必须是非空字符串');
  if (!isObject(def.initialData)) errs.push('initialData 必须是对象');

  const deps: string[] = Array.isArray(def.dependsOn) ? def.dependsOn : [];
  if (def.dependsOn !== undefined && !Array.isArray(def.dependsOn)) errs.push('dependsOn 必须是字符串数组');
  for (const dep of deps) {
    if (typeof dep !== 'string') errs.push('dependsOn 的每一项必须是字符串');
    else if (!knownProviderKeys.has(dep)) errs.push(`dependsOn 中的 "${dep}" 不是已加载的能力或 provider id`);
  }

  // reads：别名 → 别的插件 id
  const aliases: string[] = [];
  if (def.reads !== undefined) {
    if (!isObject(def.reads)) errs.push('reads 必须是对象（别名 → 插件 id）');
    else {
      for (const [alias, id] of Object.entries(def.reads)) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) errs.push(`reads.${alias}：别名只能用英文字母、数字和下划线`);
        else if (isObject(def.initialData) && alias in def.initialData) errs.push(`reads.${alias}：别名和 initialData 里的字段重名`);
        else if (deps.includes(alias)) errs.push(`reads.${alias}：别名和 dependsOn 重名`);
        if (typeof id !== 'string' || !pluginCandidates.has(id)) errs.push(`reads.${alias}："${String(id)}" 不是已安装的插件 id`);
        else if (id === def.id) errs.push(`reads.${alias}：不需要读自己`);
        aliases.push(alias);
      }
    }
  }
  /** 表达式能引用的「别人的数据」名字 */
  const scopeNames = [...deps, ...aliases];

  const data = isObject(def.initialData) ? def.initialData : {};

  const computedNames: string[] = [];
  if (def.computed !== undefined) {
    if (!isObject(def.computed)) errs.push('computed 必须是对象（字段名 → 表达式）');
    else {
      for (const [key, src] of Object.entries(def.computed)) {
        const at = `computed.${key}`;
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) errs.push(`${at}：字段名只能用英文字母、数字和下划线`);
        else if (key in data) errs.push(`${at}：和 initialData 里的字段重名`);
        if (typeof src !== 'string' || !src.trim()) {
          errs.push(`${at} 必须是表达式字符串`);
          continue;
        }
        const expr = src.trim().replace(/^\{\{([\s\S]*)\}\}$/, '$1');
        checkOneExpr(at, expr, new Set([...Object.keys(data), ...computedNames, ...scopeNames]), errs);
        computedNames.push(key);
      }
    }
  }

  if (def.resets !== undefined) {
    if (!Array.isArray(def.resets)) errs.push('resets 必须是数组');
    else def.resets.forEach((reset: any, index: number) => {
      const at = `resets[${index}]`;
      if (!isObject(reset)) {
        errs.push(`${at} 必须是对象`);
        return;
      }
      if (!RESET_EVERY.includes(reset.every)) errs.push(`${at}.every 必须是 day / week / month 之一`);
      checkMutation(`${at}.mutation`, reset.mutation, data, new Set([...Object.keys(data), ...computedNames, ...scopeNames, ...MUTATION_NAMES]), errs);
    });
  }

  const actionNames = new Set<string>();
  const actions = Array.isArray(def.actions) ? def.actions : [];
  if (def.actions !== undefined && !Array.isArray(def.actions)) errs.push('actions 必须是数组');

  actions.forEach((action: any, index: number) => {
    const at = `actions[${index}]`;
    if (!isObject(action)) {
      errs.push(`${at} 必须是对象`);
      return;
    }
    if (typeof action.name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(action.name)) {
      errs.push(`${at}.name 必须以英文字母开头`);
    } else if (actionNames.has(action.name)) {
      errs.push(`${at}.name "${action.name}" 重复`);
    } else {
      actionNames.add(action.name);
    }
    if (!nonEmpty(action.label)) errs.push(`${at}.label 必须是非空字符串`);
    const names = new Set([...Object.keys(data), ...computedNames, ...scopeNames, ...MUTATION_NAMES]);
    checkMutation(`${at}.mutation`, action.mutation, data, names, errs);
    if (action.when !== undefined) {
      if (typeof action.when !== 'string') errs.push(`${at}.when 必须是表达式字符串`);
      else checkOneExpr(`${at}.when`, action.when, names, errs);
    }
    if (action.whenFail !== undefined && typeof action.whenFail !== 'string') errs.push(`${at}.whenFail 必须是字符串`);
  });

  if (def.triggers !== undefined) {
    if (!Array.isArray(def.triggers)) errs.push('triggers 必须是数组');
    else if (def.triggers.length > 8) errs.push('triggers 最多 8 条');
    else {
      const names = new Set([...Object.keys(data), ...computedNames, ...scopeNames, 'event']);
      def.triggers.forEach((t: any, index: number) => {
        const at = `triggers[${index}]`;
        if (!isObject(t) || !isObject(t.on)) {
          errs.push(`${at} 必须是对象，并且有 on`);
          return;
        }
        const kinds = ['time', 'event', 'when'].filter((k) => t.on[k] !== undefined);
        if (kinds.length !== 1) errs.push(`${at}.on 必须且只能写 time / event / when 其中一个`);
        if (t.on.time !== undefined) {
          const m = typeof t.on.time === 'string' && t.on.time.match(/^(\d{1,2}):(\d{2})$/);
          if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) errs.push(`${at}.on.time 必须是 HH:mm，如 "21:30"`);
        }
        if (t.on.days !== undefined) {
          const ok = t.on.days === 'weekdays' || t.on.days === 'weekends'
            || (Array.isArray(t.on.days) && t.on.days.length > 0 && t.on.days.every((d: unknown) => Number.isInteger(d) && (d as number) >= 1 && (d as number) <= 7));
          if (!ok) errs.push(`${at}.on.days 必须是 1–7 的数组（1=周一），或 "weekdays" / "weekends"`);
          if (t.on.time === undefined) errs.push(`${at}.on.days 只能和 time 一起用`);
        }
        if (t.on.event !== undefined && !nonEmpty(t.on.event)) errs.push(`${at}.on.event 必须是事件名，如 "expense.addExpense"`);
        if (t.on.when !== undefined) {
          if (!nonEmpty(t.on.when)) errs.push(`${at}.on.when 必须是表达式`);
          else checkOneExpr(`${at}.on.when`, t.on.when, names, errs);
        }
        if (t.notify === undefined && t.action === undefined) errs.push(`${at} 至少要有 notify 或 action`);
        if (t.notify !== undefined) {
          if (!nonEmpty(t.notify)) errs.push(`${at}.notify 必须是非空字符串`);
          else checkTemplates(`${at}.notify`, t.notify, names, errs);
        }
        for (const field of ['action', 'suggestAction']) {
          if (t[field] !== undefined && !actionNames.has(t[field])) errs.push(`${at}.${field} "${String(t[field])}" 不是本插件的动作`);
        }
        if (t.params !== undefined) {
          if (!isObject(t.params)) errs.push(`${at}.params 必须是对象`);
          else checkTemplates(`${at}.params`, t.params, names, errs);
        }
        if (t.once !== undefined && !RESET_EVERY.includes(t.once)) errs.push(`${at}.once 必须是 day / week / month 之一`);
      });
    }
  }

  if (def.type === 'plugin') {
    const blocks = def.views?.card?.blocks;
    if (!Array.isArray(blocks) || blocks.length < 1 || blocks.length > 6) {
      errs.push('views.card.blocks 必须是 1–6 个积木');
    } else {
      const ctx = buildContext(def as PluginDef, deps);
      blocks.forEach((block: unknown, index: number) => checkBlock(block, index, actionNames, ctx, errs));
    }
    const quick = def.views?.mobile?.quickAction;
    if (quick !== undefined && !actionNames.has(quick)) {
      errs.push(`views.mobile.quickAction "${String(quick)}" 未在 actions 中定义`);
    }
    const primary = def.views?.wear?.primaryAction;
    if (primary !== undefined && !actionNames.has(primary)) {
      errs.push(`views.wear.primaryAction "${String(primary)}" 未在 actions 中定义`);
    }
    const compose = def.views?.wear?.composeAction;
    if (compose !== undefined && !actionNames.has(compose)) {
      errs.push(`views.wear.composeAction "${String(compose)}" 未在 actions 中定义`);
    }
    if (def.views?.wear && !nonEmpty(def.views.wear.summary)) {
      errs.push('views.wear.summary 必须是非空字符串');
    } else if (def.views?.wear) {
      checkTemplates('views.wear.summary', def.views.wear.summary, new Set(Object.keys(buildContext(def as PluginDef, deps))), errs);
    }
  }

  return errs;
}

function validatePreset(def: unknown): string[] {
  if (!isObject(def)) return ['预设必须是 JSON 对象'];
  const errs: string[] = [];
  if (!nonEmpty(def.id)) errs.push('id 必须是非空字符串');
  if (!nonEmpty(def.name)) errs.push('name 必须是非空字符串');
  if (!nonEmpty(def.description)) errs.push('description 必须是非空字符串');
  if (!Array.isArray(def.plugins) || def.plugins.some((id: unknown) => typeof id !== 'string')) {
    errs.push('plugins 必须是字符串数组');
  }
  return errs;
}

/**
 * 扫描 plugins/、plugins/generated/、presets/，坏的 JSON 只记录 errors，不抛出。
 */
export function loadAll(): void {
  pluginList = [];
  providerList = [];
  presetList = [];
  errors = [];
  byId = new Map();
  providerByKey = new Map();
  knownProviderKeys = new Set();

  const root = process.cwd();
  const locations = [
    { dir: path.join(root, 'plugins'), label: 'plugins' },
    { dir: path.join(root, 'plugins', 'generated'), label: 'plugins/generated' },
  ];
  const candidates: { file: string; def: any }[] = [];

  for (const location of locations) {
    for (const name of listJson(location.dir)) {
      const file = `${location.label}/${name}`;
      let def: any;
      try {
        def = JSON.parse(fs.readFileSync(path.join(location.dir, name), 'utf8'));
      } catch (error) {
        errors.push({ file, errors: [`JSON 解析失败：${(error as Error).message}`] });
        continue;
      }
      const prefix = name.replace(/\.plugin\.json$|\.provider\.json$/, '');
      if (prefix === name) {
        errors.push({ file, errors: ['文件名必须为 <id>.plugin.json 或 <id>.provider.json'] });
        continue;
      }
      candidates.push({ file, def });
    }
  }

  pluginCandidates = new Map();
  for (const { def } of candidates) {
    if (isObject(def) && def.type === 'plugin' && typeof def.id === 'string') pluginCandidates.set(def.id, def as PluginDef);
  }

  // 先登记 provider 能力，供 dependsOn 与模板路径校验
  for (const { def } of candidates) {
    if (!isObject(def) || def.type !== 'provider') continue;
    if (typeof def.provides === 'string') {
      knownProviderKeys.add(def.provides);
      if (!providerByKey.has(def.provides)) providerByKey.set(def.provides, def as PluginDef);
    }
    if (typeof def.id === 'string') {
      knownProviderKeys.add(def.id);
      if (!providerByKey.has(def.id)) providerByKey.set(def.id, def as PluginDef);
    }
  }

  for (const { file, def } of candidates) {
    if (!isObject(def)) {
      errors.push({ file, errors: ['插件定义必须是 JSON 对象'] });
      continue;
    }
    const prefix = file.split('/').pop()!.replace(/\.plugin\.json$|\.provider\.json$/, '');
    if (def.id !== prefix) {
      errors.push({ file, errors: [`id "${String(def.id)}" 与文件名前缀 "${prefix}" 不一致`] });
      continue;
    }
    const errs = validatePlugin(def);
    if (errs.length) {
      errors.push({ file, errors: errs });
      continue;
    }
    if (byId.has(def.id)) {
      errors.push({ file, errors: [`插件 id "${def.id}" 重复`] });
      continue;
    }
    byId.set(def.id, def as PluginDef);
    if (def.type === 'provider') providerList.push(def as PluginDef);
    else pluginList.push(def as PluginDef);
  }

  const pluginIds = new Set(pluginList.map((plugin) => plugin.id));
  for (const name of listJson(path.join(root, 'presets'))) {
    const file = `presets/${name}`;
    let def: any;
    try {
      def = JSON.parse(fs.readFileSync(path.join(root, 'presets', name), 'utf8'));
    } catch (error) {
      errors.push({ file, errors: [`JSON 解析失败：${(error as Error).message}`] });
      continue;
    }
    const errs = validatePreset(def);
    if (errs.length) {
      errors.push({ file, errors: errs });
      continue;
    }
    const missing = def.plugins.filter((id: string) => !pluginIds.has(id));
    if (missing.length) {
      errors.push({ file, errors: missing.map((id: string) => `插件 "${id}" 不存在，已跳过`) });
    }
    presetList.push({ ...def, plugins: def.plugins.filter((id: string) => pluginIds.has(id)) } as Preset);
  }
}

export function getPluginsPayload(): PluginsPayload {
  return { plugins: pluginList, providers: providerList, presets: presetList, errors };
}

export function getPlugin(id: string): PluginDef | undefined {
  return byId.get(id);
}
