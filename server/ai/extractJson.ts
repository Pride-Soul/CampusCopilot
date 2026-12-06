/** 从模型输出里提取 JSON：去代码块 → 截取首尾大括号 → 解析 → 去尾随逗号再解析 */
export function extractJson(text: string): any {
  let s = String(text || '').replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('模型输出里没有 JSON');
  s = s.slice(a, b + 1);
  try {
    return JSON.parse(s);
  } catch {
    return JSON.parse(s.replace(/,\s*([}\]])/g, '$1'));
  }
}
