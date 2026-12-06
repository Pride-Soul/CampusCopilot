import fs from 'node:fs';
import path from 'node:path';
import type { PluginDef, PluginsPayload, Preset } from '../shared/types';
import { withDerived } from './campus/index';

type LoadError = { file: string; errors: string[] };

const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const BLOCK_TYPES = ['metric', 'countdown', 'progress', 'list', 'form', 'chart', 'action_button'];
const MUTATION_KEYS = ['set', 'increment', 'append', 'toggleItem'];
const INPUT_TYPES = ['text', 'number', 'date', 'select'];

let pluginList: PluginDef[] = [];
let providerList: PluginDef[] = [];
let presetList: Preset[] = [];
let errors: LoadError[] = [];
let byId = new Map<string, PluginDef>();
let providerByKey = new Map<string, PluginDef>();
let knownProviderKeys = new Set<string>();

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
  return ctx;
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
      else if (!Array.isArray(getPath(ctx, block.source))) errs.push(`${at}.source "${block.source}" 找不到数组`);
      checkAction(block.itemAction, 'action');
      break;
    case 'chart':
      if (!nonEmpty(block.source)) errs.push(`${at}（chart）缺少 source`);
      else if (!Array.isArray(getPath(ctx, block.source))) errs.push(`${at}.source "${block.source}" 找不到数组`);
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
  }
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

  const data = isObject(def.initialData) ? def.initialData : {};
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
    if (!isObject(action.mutation)) {
      errs.push(`${at}.mutation 必须是对象`);
      return;
    }
    const keys = Object.keys(action.mutation);
    if (keys.length === 0) errs.push(`${at}.mutation 至少要包含一种操作`);
    for (const key of keys) {
      if (!MUTATION_KEYS.includes(key)) errs.push(`${at}.mutation 含不支持的操作 "${key}"`);
    }
    for (const [field, value] of Object.entries(action.mutation.increment || {})) {
      if (typeof value !== 'number' && typeof value !== 'string') {
        errs.push(`${at}.mutation.increment.${field} 必须是数字或表达式`);
      } else if (field in data && typeof data[field] !== 'number') {
        errs.push(`${at}.mutation.increment.${field} 对应的字段不是数字`);
      }
    }
    for (const [field, value] of Object.entries(action.mutation.append || {})) {
      if (!Array.isArray(data[field])) errs.push(`${at}.mutation.append.${field} 对应的字段不是数组`);
      if (!isObject(value)) errs.push(`${at}.mutation.append.${field} 的元素模板必须是对象`);
    }
    for (const [field, value] of Object.entries(action.mutation.toggleItem || {})) {
      if (!Array.isArray(data[field])) errs.push(`${at}.mutation.toggleItem.${field} 对应的字段不是数组`);
      if (typeof value !== 'string') errs.push(`${at}.mutation.toggleItem.${field} 必须是布尔字段名`);
    }
  });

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
    if (def.views?.wear && !nonEmpty(def.views.wear.summary)) {
      errs.push('views.wear.summary 必须是非空字符串');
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
