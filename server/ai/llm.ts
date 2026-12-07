import OpenAI from 'openai';
import { getAiConfig } from './config';

type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

let client: OpenAI | null = null;
let clientKey = '';
const jsonUnsupported = new Set<string>(); // 某个模型报过一次 400 后，它的后续调用直接走普通模式

export const NOT_CONFIGURED = '还没有配置 AI：在「账号与设置 → AI 模型」里填入 API Key，或写在 .env 里';

/** 复用 OpenAI 客户端；Key 或地址改了就换一个。缺少配置时抛中文错误 */
function ensureClient(): OpenAI {
  const cfg = getAiConfig();
  if (!cfg.apiKey || !cfg.model) throw new Error(NOT_CONFIGURED);
  const key = `${cfg.baseURL}|${cfg.apiKey}`;
  if (!client || clientKey !== key) {
    client = new OpenAI({ baseURL: cfg.baseURL, apiKey: cfg.apiKey, maxRetries: 1 });
    clientKey = key;
  }
  return client;
}

/** 拉取接口支持的模型列表（OpenAI 兼容的 GET /models），设置页用来选模型 */
export async function listModels(cfg: { apiKey: string; baseURL: string }): Promise<string[]> {
  const c = new OpenAI({ baseURL: cfg.baseURL, apiKey: cfg.apiKey, maxRetries: 0 });
  const page = await c.models.list({ timeout: 15000 });
  return page.data.map((m) => m.id).sort().slice(0, 200);
}

/** 用一份临时配置试连一次（设置页的「测试连接」） */
export async function pingLLM(cfg: { apiKey: string; baseURL: string; model: string }): Promise<string> {
  const c = new OpenAI({ baseURL: cfg.baseURL, apiKey: cfg.apiKey, maxRetries: 0 });
  const res = await c.chat.completions.create(
    { model: cfg.model, messages: [{ role: 'user', content: '只回复两个字：在的' }], max_tokens: 10, temperature: 0 },
    { timeout: 20000 },
  );
  return res.choices[0]?.message?.content?.trim() || '';
}

/** JSON 模式是否启用（某个模型的接口不支持过，就对该模型永久降级） */
function wantJson(model: string, json?: boolean): boolean {
  return !!json && getAiConfig().jsonMode && !jsonUnsupported.has(model);
}

type LLMOpts = { json?: boolean; temperature?: number; maxTokens?: number; timeoutMs?: number; model?: string };

/** 调用 OpenAI 兼容接口（DeepSeek / 通义 / 豆包等），返回纯文本 */
export async function callLLM(messages: Msg[], opts: LLMOpts = {}): Promise<string> {
  const c = ensureClient();
  const model = opts.model || getAiConfig().model;
  const useJson = wantJson(model, opts.json);
  const run = (json: boolean) =>
    c.chat.completions.create(
      {
        model,
        messages,
        temperature: opts.temperature ?? 0.5,
        max_tokens: opts.maxTokens ?? 1200,
        ...(json ? { response_format: { type: 'json_object' as const } } : {}),
      },
      { timeout: opts.timeoutMs ?? 30000 },
    );

  const started = Date.now();
  let res;
  try {
    res = await run(useJson);
  } catch (e: any) {
    if (!useJson || e?.status !== 400) throw e;
    console.warn('[llm] 接口不支持 JSON 模式，改为普通模式重试');
    jsonUnsupported.add(model);
    res = await run(false);
  }
  let text = res.choices[0]?.message?.content || '';
  // DeepSeek 的 JSON 模式偶尔只回一串空白就结束，换普通模式再要一次（提示词里本来就要求输出 JSON）
  if (useJson && !text.trim()) {
    console.warn('[llm] JSON 模式返回空内容，改为普通模式重试');
    res = await run(false);
    text = res.choices[0]?.message?.content || '';
  }
  console.log(`[llm] ${model} ${Date.now() - started}ms`);
  return text;
}

/** 流式调用：按增量片段产出文本，JSON 模式降级逻辑与 callLLM 一致 */
export async function* callLLMStream(messages: Msg[], opts: LLMOpts = {}): AsyncGenerator<string> {
  const c = ensureClient();
  const model = opts.model || getAiConfig().model;
  const useJson = wantJson(model, opts.json);
  const started = Date.now();
  let yielded = false;

  async function* run(json: boolean): AsyncGenerator<string> {
    const stream = await c.chat.completions.create(
      {
        model,
        messages,
        temperature: opts.temperature ?? 0.5,
        max_tokens: opts.maxTokens ?? 1200,
        stream: true,
        ...(json ? { response_format: { type: 'json_object' as const } } : {}),
      },
      { timeout: opts.timeoutMs ?? 60000 },
    );
    // 开头的空白先攒着：等出现真正的字再一起吐，这样「只有空白」的回复还能换参数重试
    let pending = '';
    for await (const chunk of stream) {
      const piece = chunk.choices[0]?.delta?.content || '';
      if (!piece) continue;
      if (yielded) {
        yield piece;
        continue;
      }
      pending += piece;
      if (pending.trim()) {
        yielded = true;
        yield pending;
        pending = '';
      }
    }
  }

  try {
    yield* run(useJson);
  } catch (e: any) {
    // 已经吐出内容后不能再换参数重试，避免重复片段
    if (!useJson || e?.status !== 400 || yielded) throw e;
    console.warn('[llm] 接口不支持 JSON 模式，改为普通模式重试（流式）');
    jsonUnsupported.add(model);
    yield* run(false);
  }
  // DeepSeek 的 JSON 模式偶尔只回一串空白就结束，换普通模式再要一次（提示词里本来就要求输出 JSON）
  if (useJson && !yielded) {
    console.warn('[llm] JSON 模式返回空内容，改为普通模式重试（流式）');
    yield* run(false);
  }
  console.log(`[llm:stream] ${model} ${Date.now() - started}ms`);
}
