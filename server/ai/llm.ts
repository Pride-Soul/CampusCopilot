import OpenAI from 'openai';

type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

let client: OpenAI | null = null;
let jsonUnsupported = false; // 接口报过一次 400 后，后续调用直接走普通模式

/** 复用同一个 OpenAI 客户端；缺少配置时抛中文错误 */
function ensureClient(): OpenAI {
  if (!process.env.AI_API_KEY || !process.env.AI_MODEL) {
    throw new Error('未配置 AI_API_KEY / AI_MODEL，请先在 .env 中填写');
  }
  client ??= new OpenAI({
    baseURL: process.env.AI_BASE_URL,
    apiKey: process.env.AI_API_KEY,
    maxRetries: 1,
  });
  return client;
}

/** JSON 模式是否启用（接口不支持过就永久降级） */
function wantJson(json?: boolean): boolean {
  return !!json && process.env.AI_JSON_MODE !== 'false' && !jsonUnsupported;
}

/** 调用 OpenAI 兼容接口（DeepSeek / 通义 / 豆包等），返回纯文本 */
export async function callLLM(
  messages: Msg[],
  opts: { json?: boolean; temperature?: number; maxTokens?: number; timeoutMs?: number } = {},
): Promise<string> {
  const c = ensureClient();
  const useJson = wantJson(opts.json);
  const run = (json: boolean) =>
    c.chat.completions.create(
      {
        model: process.env.AI_MODEL!,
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
    jsonUnsupported = true;
    res = await run(false);
  }
  console.log(`[llm] ${process.env.AI_MODEL} ${Date.now() - started}ms`);
  return res.choices[0]?.message?.content || '';
}

/** 流式调用：按增量片段产出文本，JSON 模式降级逻辑与 callLLM 一致 */
export async function* callLLMStream(
  messages: Msg[],
  opts: { json?: boolean; temperature?: number; maxTokens?: number; timeoutMs?: number } = {},
): AsyncGenerator<string> {
  const c = ensureClient();
  const useJson = wantJson(opts.json);
  const started = Date.now();
  let yielded = false;

  async function* run(json: boolean): AsyncGenerator<string> {
    const stream = await c.chat.completions.create(
      {
        model: process.env.AI_MODEL!,
        messages,
        temperature: opts.temperature ?? 0.5,
        max_tokens: opts.maxTokens ?? 1200,
        stream: true,
        ...(json ? { response_format: { type: 'json_object' as const } } : {}),
      },
      { timeout: opts.timeoutMs ?? 60000 },
    );
    for await (const chunk of stream) {
      const piece = chunk.choices[0]?.delta?.content || '';
      if (piece) {
        yielded = true;
        yield piece;
      }
    }
  }

  try {
    yield* run(useJson);
  } catch (e: any) {
    // 已经吐出内容后不能再换参数重试，避免重复片段
    if (!useJson || e?.status !== 400 || yielded) throw e;
    console.warn('[llm] 接口不支持 JSON 模式，改为普通模式重试（流式）');
    jsonUnsupported = true;
    yield* run(false);
  }
  console.log(`[llm:stream] ${process.env.AI_MODEL} ${Date.now() - started}ms`);
}
