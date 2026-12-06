/** 从半截 JSON 里增量读取 reply 字符串，供流式展示（只认第一个 reply 字段） */
export function partialReply(text: string): string {
  const m = text.match(/"reply"\s*:\s*"/);
  if (!m || m.index === undefined) return '';
  let i = m.index + m[0].length;
  let out = '';
  while (i < text.length) {
    const ch = text[i];
    if (ch === '"') break;
    if (ch === '\\') {
      const next = text[i + 1];
      if (next === undefined) break;
      if (next === 'u') {
        const hex = text.slice(i + 2, i + 6);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
        out += String.fromCharCode(parseInt(hex, 16));
        i += 6;
        continue;
      }
      const map: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '"': '"', '\\': '\\', '/': '/' };
      out += map[next] ?? next;
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}
