import OpenAI from 'openai';

type Msg = { role: 'system' | 'user' | 'assistant'; content: string };

let client: OpenAI | null = null;
let jsonUnsupported = false; // 接口报过一次 400 后，后续调用直接走普通模式

/** 调用 OpenAI 兼容接口（DeepSeek / 通义 / 豆包等），返回纯文本 */
export async function callLLM(
  messages: Msg[],
  opts: { json?: boolean; temperature?: number; maxTokens?: number; timeoutMs?: number } = {},
): Promise<string> {
  if (!process.env.AI_API_KEY || !process.env.AI_MODEL) {
    throw new Error('未配置 AI_API_KEY / AI_MODEL，请先在 .env 中填写');
  }
  client ??= new OpenAI({
    baseURL: process.env.AI_BASE_URL,
    apiKey: process.env.AI_API_KEY,
    maxRetries: 1,
  });
  const wantJson = !!opts.json && process.env.AI_JSON_MODE !== 'false' && !jsonUnsupported;
  const run = (json: boolean) =>
    client!.chat.completions.create(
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
    res = await run(wantJson);
  } catch (e: any) {
    if (!wantJson || e?.status !== 400) throw e;
    console.warn('[llm] 接口不支持 JSON 模式，改为普通模式重试');
    jsonUnsupported = true;
    res = await run(false);
  }
  console.log(`[llm] ${process.env.AI_MODEL} ${Date.now() - started}ms`);
  return res.choices[0]?.message?.content || '';
}
