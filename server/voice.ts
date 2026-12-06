const AUDIO_LIMIT = 4 * 1024 * 1024;

/**
 * 转发到客户提供的语音转写服务：请求 {audio, format} → 响应 {text}。
 * 20 秒超时，音频上限 4MB。
 */
export async function transcribe(audio: string, format: string): Promise<string> {
  const url = process.env.VOICE_ASR_URL;
  if (!url) {
    throw new Error('未配置语音转写服务（VOICE_ASR_URL）');
  }
  if (typeof audio !== 'string' || !audio) {
    throw new Error('缺少音频数据');
  }
  if (Buffer.byteLength(audio, 'base64') > AUDIO_LIMIT) {
    throw new Error('音频超过 4MB 上限');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio, format }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`语音转写服务返回 ${response.status}`);
    }
    const data = (await response.json()) as { text?: unknown };
    if (!data || typeof data.text !== 'string') {
      throw new Error('语音转写服务返回格式不正确');
    }
    return data.text;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('语音转写超时，请稍后再试');
    }
    throw error instanceof Error ? error : new Error('语音转写失败');
  } finally {
    clearTimeout(timer);
  }
}
