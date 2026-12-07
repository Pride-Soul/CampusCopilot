/**
 * AI 接口配置：网页里手动填的优先，没填就用 .env。
 * 手动填的保存在 server/data/ai-config.json（已加入 .gitignore，文件权限 600），所有连到这台电脑的设备共用。
 * 密钥只进不出：接口只返回打码后的样子。
 */
import fs from 'node:fs';
import path from 'node:path';

export interface AiConfig {
  apiKey: string;
  baseURL: string;
  model: string;
  modelDeep: string;
  jsonMode: boolean;
}

export type AiConfigSource = 'saved' | 'env' | 'none';

const FILE = path.resolve(process.cwd(), 'server/data/ai-config.json');
const DEFAULT_BASE = 'https://api.deepseek.com';

let saved: Partial<AiConfig> | null | undefined;

function readSaved(): Partial<AiConfig> | null {
  if (saved !== undefined) return saved;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    saved = raw && typeof raw.apiKey === 'string' && raw.apiKey ? raw : null;
  } catch {
    saved = null;
  }
  return saved;
}

function fromEnv(): AiConfig {
  return {
    apiKey: process.env.AI_API_KEY || '',
    baseURL: process.env.AI_BASE_URL || DEFAULT_BASE,
    model: process.env.AI_MODEL || '',
    modelDeep: process.env.AI_MODEL_DEEP || '',
    jsonMode: process.env.AI_JSON_MODE !== 'false',
  };
}

/** 当前生效的配置：手动填过 Key 就整套用手动的（没填的项回落到 .env） */
export function getAiConfig(): AiConfig {
  const env = fromEnv();
  const s = readSaved();
  if (!s) return env;
  return {
    apiKey: s.apiKey!,
    baseURL: s.baseURL || env.baseURL,
    model: s.model || env.model,
    modelDeep: s.modelDeep ?? '',
    jsonMode: s.jsonMode ?? env.jsonMode,
  };
}

export function aiConfigSource(): AiConfigSource {
  if (readSaved()) return 'saved';
  return process.env.AI_API_KEY ? 'env' : 'none';
}

/** sk-abc…wxyz */
export function maskKey(key: string): string {
  if (!key) return '';
  return key.length <= 10 ? `${key.slice(0, 2)}…` : `${key.slice(0, 5)}…${key.slice(-4)}`;
}

/** 校验并整理用户填的配置；apiKey 留空表示沿用当前的 Key */
export function normalizeInput(input: any, current = getAiConfig()): AiConfig {
  const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const apiKey = str(input?.apiKey, 400) || current.apiKey;
  const baseURL = (str(input?.baseURL) || current.baseURL || DEFAULT_BASE).replace(/\/+$/, '');
  const model = str(input?.model, 120);
  if (!apiKey) throw new Error('请填写 API Key');
  if (/\s/.test(apiKey)) throw new Error('API Key 里不能有空格或换行');
  if (!/^https?:\/\/[^\s/]+/.test(baseURL)) throw new Error('接口地址要以 http:// 或 https:// 开头');
  if (!model) throw new Error('请填写模型名');
  return {
    apiKey,
    baseURL,
    model,
    modelDeep: str(input?.modelDeep, 120),
    jsonMode: input?.jsonMode !== false,
  };
}

export function saveAiConfig(cfg: AiConfig): void {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(cfg, null, 2), { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(FILE, 0o600);
  } catch {
    // Windows 等不支持时忽略
  }
  saved = cfg;
}

export function clearAiConfig(): void {
  try {
    fs.unlinkSync(FILE);
  } catch {
    // 本来就没有
  }
  saved = null;
}

/** 给前端看的样子：不含明文 Key */
export function publicAiConfig() {
  const cfg = getAiConfig();
  return {
    source: aiConfigSource(),
    configured: Boolean(cfg.apiKey && cfg.model),
    keyMasked: maskKey(cfg.apiKey),
    baseURL: cfg.baseURL,
    model: cfg.model,
    modelDeep: cfg.modelDeep,
    jsonMode: cfg.jsonMode,
  };
}

/** 把接口报错翻成人话 */
export function explainAiError(e: any): string {
  const status = e?.status;
  const msg = String(e?.message || e || '');
  if (status === 401 || status === 403) return 'API Key 不对，或者没有权限（401/403）';
  if (status === 402) return '账户余额不足（402）';
  if (status === 400) return `请求被拒绝（400）：${msg.replace(/^400\s*/, '').replace(/\s*\(request_id:[^)]*\)/, '').slice(0, 160)}`;
  if (status === 404) return '模型名或接口地址不对（404）';
  if (status === 429) return '请求太频繁或额度用完了（429）';
  if (status >= 500) return `模型服务暂时出错（${status}），稍后再试`;
  if (/timeout|timed out/i.test(msg)) return '连接超时：检查接口地址和网络';
  if (/ENOTFOUND|ECONNREFUSED|fetch failed|Connection error/i.test(msg)) return '连不上接口地址：检查地址拼写和网络';
  return msg || '未知错误';
}
