import fs from 'node:fs';
import path from 'node:path';
import type { PluginDef, PluginsPayload, Preset } from '../shared/types';
import { isObject, nonEmpty, validatePluginIn } from '../shared/pluginValidate';

type LoadError = { file: string; errors: string[] };

let pluginList: PluginDef[] = [];
let providerList: PluginDef[] = [];
let presetList: Preset[] = [];
let errors: LoadError[] = [];
let byId = new Map<string, PluginDef>();
let providerByKey = new Map<string, PluginDef>();
let knownProviderKeys = new Set<string>();
/** 本次加载里所有普通插件（含还没校验的），给 reads 校验用 */
let pluginCandidates = new Map<string, PluginDef>();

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

/** 校验插件定义（规则在 shared/pluginValidate.ts，手机 App 本地造插件也用同一份） */
export function validatePlugin(def: unknown): string[] {
  return validatePluginIn(def, { providerByKey, knownProviderKeys, pluginCandidates });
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
