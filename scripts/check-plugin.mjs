#!/usr/bin/env node
// 临时插件校验脚本（规则来源：SPEC.md 5.1–5.5、9.5）
// 用法：
//   node scripts/check-plugin.mjs                        # 校验 plugins/ 与 plugins/generated/ 下全部 JSON
//   node scripts/check-plugin.mjs plugins/todo.plugin.json
//   node scripts/check-plugin.mjs plugins/my.plugin.json plugins/hzau-core.provider.json
// 退出码：0 = 全部通过；1 = 有文件未通过。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const ROOT = process.cwd();
const DIRS = ['plugins', 'plugins/generated'];
const ACTION_KEYS = ['set', 'increment', 'append', 'toggleItem'];
const BLOCK_TYPES = ['metric', 'countdown', 'progress', 'list', 'form', 'chart', 'action_button', 'sketch'];
const REQUIRED = {
  metric: ['label', 'value'],
  countdown: ['minutes'],
  progress: ['current', 'max'],
  list: ['source'],
  form: ['action', 'fields'],
  chart: ['source', 'xField', 'yField'],
  action_button: ['action', 'label'],
  sketch: ['action'],
};
const FORM_INPUTS = ['text', 'number', 'date', 'select'];
// 适配器运行时才生成的字段（校验时 initialData 里没有）
const DERIVED = new Set([
  'week', 'weekLabel', 'dateLabel', 'courseDayLabel', 'todayCourses', 'todayCount',
  'nextCourseText', 'gpa', 'totalCredits', 'upcomingExams', 'examCount', 'nextExamText',
  'sportsCourse', 'sportsScore', 'sportsItems', 'runningCount', 'runningTarget',
]);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isNonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;

function readJson(file) {
  try {
    return { def: JSON.parse(readFileSync(file, 'utf8')) };
  } catch (e) {
    return { error: `JSON 解析失败：${e.message}` };
  }
}

function scanFiles() {
  const files = [];
  for (const dir of DIRS) {
    const abs = join(ROOT, dir);
    if (!existsSync(abs)) continue;
    for (const name of readdirSync(abs)) {
      if (name.endsWith('.json')) files.push(join(abs, name));
    }
  }
  return files;
}

function buildContext(defs) {
  const providers = new Map();
  const capabilities = new Map();
  for (const def of defs) {
    if (!isObj(def) || def.type !== 'provider' || typeof def.id !== 'string') continue;
    providers.set(def.id, def);
    if (typeof def.provides === 'string') capabilities.set(def.provides, def);
  }
  return { providers, capabilities };
}

function resolvePath(obj, path) {
  let cur = obj;
  for (const key of String(path).split('.')) {
    if (cur === null || cur === undefined) return undefined;
    if (key === 'length') {
      if (Array.isArray(cur) || typeof cur === 'string') { cur = cur.length; continue; }
      return undefined;
    }
    if (Array.isArray(cur) && /^\d+$/.test(key)) { cur = cur[Number(key)]; continue; }
    if (typeof cur !== 'object') return undefined;
    cur = cur[key];
  }
  return cur;
}

function isDerivedPath(path, ctx) {
  const [dep, field] = String(path).split('.');
  const provider = ctx.capabilities.get(dep);
  if (!provider || provider.adapter !== 'campus') return false;
  return DERIVED.has(field);
}

function buildDataContext(def, ctx) {
  const data = { ...(isObj(def.initialData) ? def.initialData : {}) };
  for (const dep of Array.isArray(def.dependsOn) ? def.dependsOn : []) {
    if (typeof dep !== 'string') continue;
    const provider = ctx.capabilities.get(dep) || ctx.providers.get(dep);
    if (provider) data[dep] = isObj(provider.initialData) ? provider.initialData : {};
  }
  return data;
}

function collectTemplates(value, out) {
  if (typeof value === 'string') {
    for (const m of value.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)) out.push(m[1].trim());
  } else if (Array.isArray(value)) {
    value.forEach((v) => collectTemplates(v, out));
  } else if (isObj(value)) {
    Object.values(value).forEach((v) => collectTemplates(v, out));
  }
}

function validate(def, ctx, file) {
  const errors = [];
  const warnings = [];
  const push = (m) => errors.push(m);
  const warn = (m) => warnings.push(m);

  if (!isObj(def)) {
    push('顶层必须是一个 JSON 对象');
    return { errors, warnings };
  }

  if (typeof def.id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(def.id)) {
    push('id 必须由小写字母、数字、短横线组成，如 water-tracker');
  }
  if (def.type !== 'plugin' && def.type !== 'provider') push('type 必须是 "plugin" 或 "provider"');
  if (!isNonEmpty(def.name)) push('name 必须是非空字符串');
  if (!isNonEmpty(def.description)) push('description 必须是非空字符串');
  if (!isObj(def.initialData)) push('initialData 必须是对象');

  if (file) {
    const name = basename(file);
    const prefix = name.split('.')[0];
    if (typeof def.id === 'string' && prefix !== def.id) {
      push(`id "${def.id}" 与文件名前缀 "${prefix}" 不一致`);
    }
    if (name.endsWith('.provider.json') && def.type !== 'provider') warn('文件名是 .provider.json，但 type 不是 "provider"');
    if (name.endsWith('.plugin.json') && def.type !== 'plugin') warn('文件名是 .plugin.json，但 type 不是 "plugin"');
  }

  for (const dep of Array.isArray(def.dependsOn) ? def.dependsOn : []) {
    if (typeof dep !== 'string') { push('dependsOn 的每一项都必须是字符串'); continue; }
    if (!ctx.capabilities.has(dep) && !ctx.providers.has(dep)) {
      push(`dependsOn 中的 "${dep}" 没有对应的已加载 provider（能力名或 provider id）`);
    }
  }

  if (def.type === 'provider' && !isNonEmpty(def.provides)) warn('provider 没有声明 provides，插件无法通过能力名依赖它');

  const data = isObj(def.initialData) ? def.initialData : {};
  const actionNames = new Set();
  const actions = Array.isArray(def.actions) ? def.actions : [];
  actions.forEach((a, i) => {
    const at = `actions[${i}]`;
    if (!isObj(a)) { push(`${at} 必须是对象`); return; }
    if (typeof a.name !== 'string' || !/^[A-Za-z][A-Za-z0-9]*$/.test(a.name)) {
      push(`${at}.name "${a.name}" 必须是英文字母开头的驼峰名`);
    } else if (actionNames.has(a.name)) {
      push(`${at}.name "${a.name}" 重复`);
    } else {
      actionNames.add(a.name);
    }
    if (!isNonEmpty(a.label)) push(`${at}.label 必须是非空字符串`);
    if (!isObj(a.mutation)) { push(`${at}.mutation 必须是对象`); return; }

    const keys = Object.keys(a.mutation);
    if (!keys.length) push(`${at}.mutation 至少包含一种操作`);
    for (const k of keys) {
      if (!ACTION_KEYS.includes(k)) push(`${at}.mutation 含未知操作 "${k}"，只能是 ${ACTION_KEYS.join(' / ')}`);
    }
    if (isObj(a.mutation.increment)) {
      for (const f of Object.keys(a.mutation.increment)) {
        if (f in data && typeof data[f] !== 'number') push(`${at}.mutation.increment."${f}" 在 initialData 中不是数字`);
      }
    }
    for (const op of ['append', 'toggleItem']) {
      if (!isObj(a.mutation[op])) continue;
      for (const f of Object.keys(a.mutation[op])) {
        if (!Array.isArray(data[f])) push(`${at}.mutation.${op}."${f}" 在 initialData 中不是数组`);
        else if (op === 'toggleItem' && data[f].some((item) => !isObj(item) || typeof item.id !== 'string')) {
          warn(`${at}.mutation.toggleItem."${f}" 的元素缺少字符串 id，运行时按 id 定位会失败`);
        }
      }
    }
  });

  if (def.type === 'plugin') {
    const blocks = def.views && def.views.card && def.views.card.blocks;
    if (!Array.isArray(blocks) || blocks.length < 1 || blocks.length > 6) {
      push('views.card.blocks 必须是 1–6 个积木的数组');
    } else {
      const dataCtx = buildDataContext(def, ctx);
      blocks.forEach((b, i) => {
        const at = `views.card.blocks[${i}]`;
        if (!isObj(b)) { push(`${at} 必须是对象`); return; }
        if (!BLOCK_TYPES.includes(b.type)) {
          push(`${at}.type "${b.type}" 不是已支持的积木类型`);
          return;
        }
        for (const f of REQUIRED[b.type]) {
          if (b[f] === undefined || b[f] === null) push(`${at} 缺少必填字段 "${f}"`);
        }
        if (b.type === 'form') {
          if (!Array.isArray(b.fields) || !b.fields.length) {
            push(`${at}.fields 必须是非空数组`);
          } else {
            b.fields.forEach((f, j) => {
              if (!isObj(f)) { push(`${at}.fields[${j}] 必须是对象`); return; }
              if (!isNonEmpty(f.name)) push(`${at}.fields[${j}].name 必须是非空字符串`);
              if (!isNonEmpty(f.label)) push(`${at}.fields[${j}].label 必须是非空字符串`);
              if (!FORM_INPUTS.includes(f.inputType)) push(`${at}.fields[${j}].inputType "${f.inputType}" 不合法`);
            });
          }
        }
        for (const refKey of ['action', 'itemAction']) {
          if (typeof b[refKey] === 'string' && !actionNames.has(b[refKey])) {
            push(`${at}：${refKey} "${b[refKey]}" 未在 actions 中定义`);
          }
        }
        if ((b.type === 'list' || b.type === 'chart') && typeof b.source === 'string') {
          const value = resolvePath(dataCtx, b.source);
          if (Array.isArray(value)) return;
          if (isDerivedPath(b.source, ctx)) {
            warn(`${at}.source "${b.source}" 是适配器派生字段，运行时才生成，这里按通过处理`);
          } else {
            push(`${at}.source "${b.source}" 在本插件数据或依赖数据里找不到数组`);
          }
        }
      });
    }

    const quick = def.views && def.views.mobile && def.views.mobile.quickAction;
    const primary = def.views && def.views.wear && def.views.wear.primaryAction;
    const compose = def.views && def.views.wear && def.views.wear.composeAction;
    if (typeof quick === 'string' && !actionNames.has(quick)) push(`views.mobile.quickAction "${quick}" 未在 actions 中定义`);
    if (typeof primary === 'string' && !actionNames.has(primary)) push(`views.wear.primaryAction "${primary}" 未在 actions 中定义`);
    if (typeof compose === 'string' && !actionNames.has(compose)) push(`views.wear.composeAction "${compose}" 未在 actions 中定义`);

    const dataCtx = buildDataContext(def, ctx);
    const templates = [];
    collectTemplates(def.views, templates);
    const seen = new Set();
    for (const path of templates) {
      if (seen.has(path)) continue;
      seen.add(path);
      if (resolvePath(dataCtx, path) !== undefined) continue;
      if (isDerivedPath(path, ctx)) continue;
      warn(`模板 {{${path}}} 在初始数据或依赖数据里找不到，运行时会显示 "—"`);
    }
  }

  return { errors, warnings };
}

const argv = process.argv.slice(2).filter((a) => !a.startsWith('--'));
let files = argv.map((a) => resolve(ROOT, a));
if (!files.length) files = scanFiles();
if (!files.length) {
  console.log('没有找到插件文件：请在项目根目录运行，或用参数指定 plugins/xxx.plugin.json');
  process.exit(0);
}

const parsed = files.map((file) => ({ file, ...readJson(file) }));
const ctx = buildContext(parsed.map((p) => p.def).filter(Boolean));

let failed = 0;
for (const item of parsed) {
  const rel = item.file.startsWith(ROOT) ? item.file.slice(ROOT.length + 1) : item.file;
  if (!item.def) {
    failed++;
    console.log(`✗ ${rel}`);
    console.log(`  - ${item.error}`);
    continue;
  }
  const { errors, warnings } = validate(item.def, ctx, item.file);
  if (errors.length) failed++;
  const mark = errors.length ? '✗' : '✓';
  console.log(`${mark} ${rel}  (${item.def.id || '?'}, ${item.def.type || '?'})`);
  errors.forEach((e) => console.log(`  ✗ ${e}`));
  warnings.forEach((w) => console.log(`  ! ${w}`));
}

console.log(`\n共 ${parsed.length} 个文件，${failed} 个未通过。`);
process.exit(failed ? 1 : 0);
