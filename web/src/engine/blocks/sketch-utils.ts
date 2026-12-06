/**
 * sketch 积木的纯函数：页面 / 笔迹解析、图片压缩、Canvas 绘制。
 */
export type Stroke = { color: string; width: number; points: [number, number][] };
export type NotePage = { id: string; title: string; image: string; strokes: string };

export const PALETTE = [
  { name: '--md-primary', fallback: '#24624F' },
  { name: '--md-tertiary', fallback: '#8A5A00' },
  { name: '--md-error', fallback: '#BA1A1A' },
];
export const PEN_WIDTH = 0.008;
export const MAX_IMAGE_CHARS = 800000;
export const MAX_PAGES = 4;

function isObj(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function parseStrokes(raw: unknown): Stroke[] {
  const list = parseJson(raw);
  if (!Array.isArray(list)) return [];
  return list
    .filter(isObj)
    .map((stroke) => ({
      color: typeof stroke.color === 'string' ? stroke.color : PALETTE[0].fallback,
      width: Number(stroke.width) > 0 ? Number(stroke.width) : PEN_WIDTH,
      points: Array.isArray(stroke.points)
        ? stroke.points
          .filter((point: unknown) => Array.isArray(point) && point.length >= 2)
          .map((point: any) => [Number(point[0]), Number(point[1])] as [number, number])
          .filter((point: [number, number]) => Number.isFinite(point[0]) && Number.isFinite(point[1]))
        : [],
    }))
    .filter((stroke) => stroke.points.length > 0);
}

export function parsePages(raw: unknown): NotePage[] {
  const list = parseJson(raw);
  if (!Array.isArray(list)) return [];
  return list
    .filter(isObj)
    .map((page) => ({
      id: String(page.id ?? ''),
      title: typeof page.title === 'string' && page.title ? page.title : '未命名页',
      image: typeof page.image === 'string' ? page.image : '',
      strokes: typeof page.strokes === 'string' ? page.strokes : '[]',
    }))
    .filter((page) => page.id);
}

export function cssColor(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

/** 长边压到 1200px；小图且体积小的话保持原格式（PNG 透明不被破坏） */
export async function shrinkImage(file: File): Promise<string> {
  const url = await readAsDataUrl(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = document.createElement('img');
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('无法识别这张图片'));
    el.src = url;
  });
  const max = 1200;
  const longest = Math.max(img.naturalWidth, img.naturalHeight) || max;
  const scale = Math.min(1, max / longest);
  if (scale === 1 && url.length <= 600000) return url;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const g = canvas.getContext('2d');
  if (!g) return url;
  g.fillStyle = '#FFFFFF';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

export function drawStroke(g: CanvasRenderingContext2D, stroke: Stroke, w: number, h: number): void {
  const width = Math.max(1, stroke.width * w);
  g.strokeStyle = stroke.color;
  g.fillStyle = stroke.color;
  g.lineWidth = width;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (stroke.points.length === 1) {
    const [x, y] = stroke.points[0];
    g.beginPath();
    g.arc(x * w, y * h, width / 2, 0, Math.PI * 2);
    g.fill();
    return;
  }
  g.beginPath();
  stroke.points.forEach(([x, y], i) => {
    if (i === 0) g.moveTo(x * w, y * h);
    else g.lineTo(x * w, y * h);
  });
  g.stroke();
}
