/**
 * 插件表达式：一门很小的、安全的表达式语言，服务端和前端共用。
 *
 * - 不用 eval / new Function；只认下面这些语法和白名单函数，读不到原型链。
 * - 用在 {{ }} 模板、computed 计算字段、mutation 的值、动作的 when 条件里。
 *
 * 语法：数字、'字符串'、true/false/null、字段路径 a.b.0.c、a[expr]、
 *       + - * / %、== != < <= > >=、&& || ??、!、三元 ? :、函数调用 fn(a, b)。
 * 找不到的字段得到 undefined，不报错；语法错误抛 ExprError。
 */

export class ExprError extends Error {}

type Node =
  | { k: 'lit'; v: unknown }
  | { k: 'id'; name: string }
  | { k: 'mem'; obj: Node; key: Node }
  | { k: 'call'; fn: string; args: Node[] }
  | { k: 'un'; op: string; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'cond'; c: Node; a: Node; b: Node }
  | { k: 'arr'; items: Node[] };

type Tok = { t: 'num' | 'str' | 'id' | 'op'; v: string };

const OPS = ['===', '!==', '==', '!=', '<=', '>=', '&&', '||', '??', '<', '>', '+', '-', '*', '/', '%', '!', '?', ':', '.', ',', '(', ')', '[', ']'];
const ID_START = /[\p{L}_$]/u;
const ID_PART = /[\p{L}\p{N}_$]/u;

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9]/.test(src[j])) j++;
      // 小数点后必须跟数字，否则是成员访问（items.0.title）
      if (src[j] === '.' && /[0-9]/.test(src[j + 1] ?? '') && out[out.length - 1]?.v !== '.') {
        j++;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
      }
      out.push({ t: 'num', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) j++;
        s += src[j++];
      }
      if (j >= src.length) throw new ExprError(`字符串没有结束引号：${src}`);
      out.push({ t: 'str', v: s });
      i = j + 1;
      continue;
    }
    if (ID_START.test(c)) {
      let j = i + 1;
      while (j < src.length && ID_PART.test(src[j])) j++;
      out.push({ t: 'id', v: src.slice(i, j) });
      i = j;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new ExprError(`表达式里有不认识的字符「${c}」`);
    out.push({ t: 'op', v: op === '===' ? '==' : op === '!==' ? '!=' : op });
    i += op.length;
  }
  return out;
}

function parse(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === 'op' && peek().v === v;
  const eat = (v: string) => {
    if (!isOp(v)) throw new ExprError(`表达式「${src}」这里缺少「${v}」`);
    p++;
  };

  const binary = (ops: string[], next: () => Node) => (): Node => {
    let a = next();
    while (peek()?.t === 'op' && ops.includes(peek().v)) {
      const op = toks[p++].v;
      a = { k: 'bin', op, a, b: next() };
    }
    return a;
  };

  const primary = (): Node => {
    const tk = toks[p++];
    if (!tk) throw new ExprError(`表达式「${src}」没写完`);
    if (tk.t === 'num') return { k: 'lit', v: Number(tk.v) };
    if (tk.t === 'str') return { k: 'lit', v: tk.v };
    if (tk.t === 'id') {
      if (tk.v === 'true') return { k: 'lit', v: true };
      if (tk.v === 'false') return { k: 'lit', v: false };
      if (tk.v === 'null') return { k: 'lit', v: null };
      if (isOp('(')) {
        if (!Object.prototype.hasOwnProperty.call(FUNCS, tk.v)) throw new ExprError(`没有函数 ${tk.v}()`);
        p++;
        const args: Node[] = [];
        if (!isOp(')')) {
          do args.push(expr());
          while (isOp(',') && ++p);
        }
        eat(')');
        return { k: 'call', fn: tk.v, args };
      }
      return { k: 'id', name: tk.v };
    }
    if (tk.v === '(') {
      const e = expr();
      eat(')');
      return e;
    }
    if (tk.v === '[') {
      const items: Node[] = [];
      if (!isOp(']')) {
        do items.push(expr());
        while (isOp(',') && ++p);
      }
      eat(']');
      return { k: 'arr', items };
    }
    throw new ExprError(`表达式「${src}」里「${tk.v}」的位置不对`);
  };

  const postfix = (): Node => {
    let n = primary();
    for (;;) {
      if (isOp('.')) {
        p++;
        const tk = toks[p++];
        if (!tk || (tk.t !== 'id' && tk.t !== 'num')) throw new ExprError(`表达式「${src}」的「.」后面要跟字段名`);
        n = { k: 'mem', obj: n, key: { k: 'lit', v: tk.v } };
      } else if (isOp('[')) {
        p++;
        const key = expr();
        eat(']');
        n = { k: 'mem', obj: n, key };
      } else return n;
    }
  };

  const unary = (): Node => {
    if (isOp('!') || isOp('-')) {
      const op = toks[p++].v;
      return { k: 'un', op, a: unary() };
    }
    return postfix();
  };

  const mul = binary(['*', '/', '%'], unary);
  const add = binary(['+', '-'], mul);
  const cmp = binary(['<', '<=', '>', '>='], add);
  const eq = binary(['==', '!='], cmp);
  const and = binary(['&&'], eq);
  const or = binary(['||', '??'], and);
  function expr(): Node {
    const c = or();
    if (!isOp('?')) return c;
    p++;
    const a = expr();
    eat(':');
    return { k: 'cond', c, a, b: expr() };
  }

  const root = expr();
  if (p < toks.length) throw new ExprError(`表达式「${src}」多了「${toks[p].v}」`);
  return root;
}

/* ---------- 求值 ---------- */

const BLOCKED = new Set(['__proto__', 'prototype', 'constructor']);

function member(obj: unknown, key: unknown): unknown {
  if (obj === null || obj === undefined) return undefined;
  const k = String(key);
  if (BLOCKED.has(k)) return undefined;
  if (k === 'length' && (Array.isArray(obj) || typeof obj === 'string')) return obj.length;
  if (typeof obj === 'string') return /^\d+$/.test(k) ? obj[Number(k)] : undefined;
  if (typeof obj !== 'object') return undefined;
  return Object.prototype.hasOwnProperty.call(obj, k) ? (obj as any)[k] : undefined;
}

export interface EvalOptions {
  /** 计算日期用的「现在」，服务端可传 DEMO_NOW */
  now?: Date;
}

type Scope = Record<string, unknown>;

function evaluate(n: Node, scope: Scope, opts: EvalOptions): unknown {
  switch (n.k) {
    case 'lit':
      return n.v;
    case 'id':
      return member(scope, n.name);
    case 'arr':
      return n.items.map((x) => evaluate(x, scope, opts));
    case 'mem':
      return member(evaluate(n.obj, scope, opts), evaluate(n.key, scope, opts));
    case 'call':
      return FUNCS[n.fn](opts, ...n.args.map((x) => evaluate(x, scope, opts)));
    case 'un': {
      const a = evaluate(n.a, scope, opts);
      return n.op === '!' ? !a : -Number(a);
    }
    case 'cond':
      return evaluate(n.c, scope, opts) ? evaluate(n.a, scope, opts) : evaluate(n.b, scope, opts);
    case 'bin': {
      if (n.op === '&&') return evaluate(n.a, scope, opts) && evaluate(n.b, scope, opts);
      if (n.op === '||') return evaluate(n.a, scope, opts) || evaluate(n.b, scope, opts);
      if (n.op === '??') return evaluate(n.a, scope, opts) ?? evaluate(n.b, scope, opts);
      const a = evaluate(n.a, scope, opts);
      const b = evaluate(n.b, scope, opts);
      switch (n.op) {
        case '+':
          // 两边都是数字（或像数字）就相加，否则拼字符串
          return typeof a === 'string' || typeof b === 'string'
            ? isNumeric(a) && isNumeric(b)
              ? Number(a) + Number(b)
              : `${a ?? ''}${b ?? ''}`
            : Number(a ?? 0) + Number(b ?? 0);
        case '-':
          return Number(a ?? 0) - Number(b ?? 0);
        case '*':
          return Number(a) * Number(b);
        case '/':
          return Number(b) === 0 ? null : Number(a) / Number(b);
        case '%':
          return Number(b) === 0 ? null : Number(a) % Number(b);
        case '==':
          return loose(a, b);
        case '!=':
          return !loose(a, b);
        case '<':
          return (a as any) < (b as any);
        case '<=':
          return (a as any) <= (b as any);
        case '>':
          return (a as any) > (b as any);
        case '>=':
          return (a as any) >= (b as any);
      }
    }
  }
  return undefined;
}

const isNumeric = (v: unknown) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));
const loose = (a: unknown, b: unknown) => (isNumeric(a) && isNumeric(b) ? Number(a) === Number(b) : a === b || (a == null && b == null));

/* ---------- 白名单函数 ---------- */

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nowOf = (o: EvalOptions) => o.now ?? new Date();
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const nums = (arr: any[], field?: unknown) =>
  arr.map((x) => Number(field === undefined ? x : member(x, field))).filter((x) => Number.isFinite(x));
const parseDate = (v: unknown): Date | null => {
  if (v instanceof Date) return v;
  if (typeof v === 'number') return new Date(v);
  if (typeof v !== 'string') return null;
  const m = v.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
const dayDiff = (from: Date, to: Date) =>
  Math.round((new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime()
    - new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()) / 86400000);

/** filter / count / where 的条件：(item, field, op, value) */
function match(item: unknown, field: unknown, op: unknown, value: unknown, argc: number): boolean {
  const v = member(item, field);
  if (argc <= 2) return !!v;
  if (argc === 3) return loose(v, op);
  switch (op) {
    case '==': return loose(v, value);
    case '!=': return !loose(v, value);
    case '>': return (v as any) > (value as any);
    case '>=': return (v as any) >= (value as any);
    case '<': return (v as any) < (value as any);
    case '<=': return (v as any) <= (value as any);
    case 'contains': return String(v ?? '').includes(String(value ?? ''));
    default: throw new ExprError(`where 不支持比较符 ${String(op)}`);
  }
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

type Fn = (o: EvalOptions, ...a: any[]) => unknown;

/** 函数说明同时用于生成器提示词，改这里记得同步 server/ai/prompts/generate.md */
export const FUNCS: Record<string, Fn> = Object.assign(Object.create(null), {
  // 数字
  round: (_o, x, d = 0) => {
    const f = 10 ** Number(d);
    return Math.round(Number(x) * f) / f;
  },
  floor: (_o, x) => Math.floor(Number(x)),
  ceil: (_o, x) => Math.ceil(Number(x)),
  abs: (_o, x) => Math.abs(Number(x)),
  clamp: (_o, x, lo, hi) => Math.min(Number(hi), Math.max(Number(lo), Number(x))),
  min: (_o, ...a) => (Array.isArray(a[0]) ? (nums(a[0], a[1]).length ? Math.min(...nums(a[0], a[1])) : null) : Math.min(...a.map(Number))),
  max: (_o, ...a) => (Array.isArray(a[0]) ? (nums(a[0], a[1]).length ? Math.max(...nums(a[0], a[1])) : null) : Math.max(...a.map(Number))),
  pct: (_o, a, b) => (Number(b) ? Math.round((Number(a) / Number(b)) * 100) : 0),
  fixed: (_o, x, d = 1) => (Number.isFinite(Number(x)) ? Number(x).toFixed(Number(d)) : null),
  num: (_o, x) => (isNumeric(x) ? Number(x) : 0),
  str: (_o, x) => (x === undefined || x === null ? '' : String(x)),
  // 列表
  len: (_o, x) => (Array.isArray(x) || typeof x === 'string' ? x.length : 0),
  count: (_o, arr, ...c) => (c.length ? list(arr).filter((x) => match(x, c[0], c[1], c[2], c.length + 1)).length : list(arr).length),
  sum: (_o, arr, field) => Math.round(nums(list(arr), field).reduce((s, x) => s + x, 0) * 100) / 100,
  avg: (_o, arr, field) => {
    const n = nums(list(arr), field);
    return n.length ? Math.round((n.reduce((s, x) => s + x, 0) / n.length) * 100) / 100 : null;
  },
  filter: (_o, arr, ...c) => list(arr).filter((x) => match(x, c[0], c[1], c[2], c.length + 1)),
  where: (_o, arr, ...c) => list(arr).filter((x) => match(x, c[0], c[1], c[2], c.length + 1)),
  map: (_o, arr, field) => list(arr).map((x) => member(x, field)),
  sort: (_o, arr, field, dir = 'asc') => {
    const s = [...list(arr)].sort((a, b) => {
      const x = field === undefined ? a : member(a, field);
      const y = field === undefined ? b : member(b, field);
      return isNumeric(x) && isNumeric(y) ? Number(x) - Number(y) : String(x ?? '').localeCompare(String(y ?? ''), 'zh');
    });
    return dir === 'desc' ? s.reverse() : s;
  },
  first: (_o, arr) => list(arr)[0],
  last: (_o, arr) => list(arr)[list(arr).length - 1],
  take: (_o, arr, n) => list(arr).slice(0, Number(n)),
  unique: (_o, arr) => [...new Set(list(arr))],
  join: (_o, arr, sep = '、') => list(arr).join(String(sep)),
  includes: (_o, x, v) => (Array.isArray(x) ? x.some((i) => loose(i, v)) : String(x ?? '').includes(String(v))),
  pick: (_o, arr) => {
    const a = list(arr);
    return a.length ? a[Math.floor(Math.random() * a.length)] : null;
  },
  // 日期
  today: (o) => ymd(nowOf(o)),
  now: (o) => {
    const d = nowOf(o);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  },
  nowMs: (o) => nowOf(o).getTime(),
  hour: (o) => nowOf(o).getHours(),
  weekday: (o, date) => WEEKDAYS[(parseDate(date) ?? nowOf(o)).getDay()],
  addDays: (o, date, n) => {
    const d = new Date(parseDate(date) ?? nowOf(o));
    d.setDate(d.getDate() + Number(n));
    return ymd(d);
  },
  daysUntil: (o, date) => {
    const d = parseDate(date);
    return d ? dayDiff(nowOf(o), d) : null;
  },
  daysSince: (o, date) => {
    const d = parseDate(date);
    return d ? dayDiff(d, nowOf(o)) : null;
  },
  isToday: (o, date) => {
    const d = parseDate(date);
    return !!d && dayDiff(nowOf(o), d) === 0;
  },
  // 条件
  if: (_o, c, a, b) => (c ? a : b),
} satisfies Record<string, Fn>);

/* ---------- 对外接口 ---------- */

const cache = new Map<string, Node>();

function compile(src: string): Node {
  let n = cache.get(src);
  if (!n) {
    n = parse(src);
    if (cache.size > 2000) cache.clear();
    cache.set(src, n);
  }
  return n;
}

/** 检查语法，返回错误信息；没问题返回 null */
export function checkExpr(src: string): string | null {
  try {
    compile(src);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export function evalExpr(src: string, scope: Scope, opts: EvalOptions = {}): unknown {
  return evaluate(compile(src), scope, opts);
}

/** 表达式里直接引用的顶层名字（不含函数名），用来检查字段是否存在 */
export function rootNames(src: string): string[] {
  const out = new Set<string>();
  const walk = (n: Node) => {
    switch (n.k) {
      case 'id': out.add(n.name); break;
      case 'mem': walk(n.obj); if (n.key.k !== 'lit') walk(n.key); break;
      case 'call': n.args.forEach(walk); break;
      case 'un': walk(n.a); break;
      case 'bin': walk(n.a); walk(n.b); break;
      case 'cond': walk(n.c); walk(n.a); walk(n.b); break;
      case 'arr': n.items.forEach(walk); break;
    }
  };
  walk(compile(src));
  return [...out];
}

/* ---------- 模板 {{ }} ---------- */

export const WHOLE_TPL = /^\s*\{\{([\s\S]+?)\}\}\s*$/;
export const PART_TPL = /\{\{([\s\S]+?)\}\}/g;

/** 取出字符串里所有 {{ }} 中的表达式 */
export function templateExprs(tpl: string): string[] {
  return [...tpl.matchAll(PART_TPL)].map((m) => m[1].trim());
}

const blank = (v: unknown) => v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v));

/**
 * 解析模板：整串就是一个 {{x}} 时返回原始值（数字、数组）；否则做字符串替换。
 * 算不出来（字段缺失、出错）时显示 fallback。
 */
export function renderTemplate(tpl: unknown, scope: Scope, opts: EvalOptions = {}, fallback: unknown = '—'): unknown {
  if (typeof tpl !== 'string') return tpl;
  const safe = (src: string) => {
    try {
      const v = evalExpr(src.trim(), scope, opts);
      return blank(v) ? fallback : v;
    } catch {
      return fallback;
    }
  };
  const whole = tpl.match(WHOLE_TPL);
  if (whole && !whole[1].includes('}}')) return safe(whole[1]);
  return tpl.replace(PART_TPL, (_m, src: string) => {
    const v = safe(src);
    return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
  });
}
