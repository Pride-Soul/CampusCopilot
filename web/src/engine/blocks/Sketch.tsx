/**
 * sketch 积木：图片 + 笔刷圈画，支持多页。
 * - 电脑用鼠标、手机 / 平板直接手指画，笔迹按 0~1 归一化坐标保存，换设备也能对齐。
 * - 图片压缩成长边 1200px 的 JPEG 再写入插件数据，避免把状态撑爆。
 * - 页面与笔迹都通过插件的 action 保存，所以所有设备实时同步。
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as RPointerEvent } from 'react';
import type { Block } from '../../../../shared/types';
import { getPath } from '../template';
import {
  MAX_IMAGE_CHARS, MAX_PAGES, PALETTE, PEN_WIDTH, cssColor, drawStroke,
  parsePages, parseStrokes, shrinkImage, type NotePage, type Stroke,
} from './sketch-utils';
import type { BlockProps } from './types';

type SketchBlock = Extract<Block, { type: 'sketch' }>;
type Tool = 'pen' | 'eraser';

export default function Sketch({ block, ctx, onAction }: BlockProps) {
  const b = block as SketchBlock;
  const pagesField = b.pagesField ?? 'pages';
  const currentField = b.currentField ?? 'current';
  const imageField = b.imageField ?? 'image';
  const strokesField = b.strokesField ?? 'strokes';

  const rawPages = getPath(ctx, pagesField);
  const pages = useMemo(() => parsePages(rawPages), [rawPages]);
  const savedCurrent = String(getPath(ctx, currentField) ?? '');
  const rawImage = getPath(ctx, imageField);
  const image = typeof rawImage === 'string' ? rawImage : '';
  const rawStrokes = getPath(ctx, strokesField);
  const strokesText = typeof rawStrokes === 'string' ? rawStrokes : JSON.stringify(rawStrokes ?? []);
  const currentId = savedCurrent || pages[0]?.id || '';

  const [strokes, setStrokes] = useState<Stroke[]>(() => parseStrokes(strokesText));
  const [tool, setTool] = useState<Tool>('pen');
  const [colorIndex, setColorIndex] = useState(0);
  const [ratio, setRatio] = useState(4 / 3);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef<Stroke | null>(null);
  const sent = useRef(strokesText);
  const paintRef = useRef<() => void>(() => {});

  // 其他设备 / 其他页改了数据时跟随；自己刚保存的文本不会被当成外部变化
  useEffect(() => {
    if (strokesText === sent.current) return;
    sent.current = strokesText;
    setStrokes(parseStrokes(strokesText));
  }, [strokesText]);

  useEffect(() => {
    if (!image) setRatio(4 / 3);
  }, [image]);

  const paintAll = () => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    strokes.forEach((stroke) => drawStroke(g, stroke, w, h));
  };
  paintRef.current = paintAll;

  useEffect(() => {
    paintAll();
  }, [strokes, ratio, image]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => paintRef.current());
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  const persist = (nextPages: NotePage[], nextCurrent: string, nextImage: string, nextStrokes: Stroke[]) => {
    const text = JSON.stringify(nextStrokes);
    sent.current = text;
    setStrokes(nextStrokes);
    onAction(b.action, {
      [pagesField]: JSON.stringify(nextPages),
      [currentField]: nextCurrent,
      [imageField]: nextImage,
      [strokesField]: text,
    });
  };

  /** 把当前页的最新图片和笔迹写回页面列表 */
  const withCurrentPage = (list: NotePage[], nextImage: string, nextStrokes: Stroke[]): NotePage[] => {
    const text = JSON.stringify(nextStrokes);
    return list.map((page) => (page.id === currentId ? { ...page, image: nextImage, strokes: text } : page));
  };

  const commitStrokes = (next: Stroke[]) => persist(withCurrentPage(pages, image, next), currentId, image, next);

  const switchPage = (id: string) => {
    const target = pages.find((page) => page.id === id);
    if (!target || id === currentId) return;
    persist(withCurrentPage(pages, image, strokes), id, target.image, parseStrokes(target.strokes));
    setErr('');
  };

  const addPage = () => {
    if (pages.length >= MAX_PAGES) {
      setErr(`最多 ${MAX_PAGES} 页，先删一页再新建`);
      return;
    }
    const id = `p${Date.now().toString(36)}`;
    const saved = withCurrentPage(pages, image, strokes);
    const next = [...saved, { id, title: `第 ${saved.length + 1} 页`, image: '', strokes: '[]' }];
    persist(next, id, '', []);
    setRatio(4 / 3);
    setErr('');
  };

  const clearPage = () => {
    persist(withCurrentPage(pages, '', []), currentId, '', []);
    setRatio(4 / 3);
    setErr('');
  };

  const removePage = () => {
    if (pages.length <= 1) return;
    const rest = pages.filter((page) => page.id !== currentId);
    const target = rest[0];
    persist(rest, target.id, target.image, parseStrokes(target.strokes));
    setErr('');
  };

  const pointOf = (e: RPointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = stageRef.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return [x, y];
  };

  const onDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    // 阻止冒泡：否则小组件会把它当成「长按进入布局编辑」
    e.stopPropagation();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const point = pointOf(e);

    if (tool === 'eraser') {
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      const next = strokes.filter((stroke) =>
        !stroke.points.some(([x, y]) => Math.hypot((x - point[0]) * w, (y - point[1]) * h) < 16));
      if (next.length !== strokes.length) commitStrokes(next);
      return;
    }

    live.current = {
      color: cssColor(PALETTE[colorIndex].name, PALETTE[colorIndex].fallback),
      width: PEN_WIDTH,
      points: [point],
    };
    paintAll();
    const g = canvas.getContext('2d');
    if (!g) return;
    const w = stage.clientWidth;
    g.beginPath();
    g.arc(point[0] * w, point[1] * stage.clientHeight, Math.max(1, PEN_WIDTH * w) / 2, 0, Math.PI * 2);
    g.fillStyle = live.current.color;
    g.fill();
  };

  const onMove = (e: RPointerEvent<HTMLCanvasElement>) => {
    const stroke = live.current;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stroke || !stage || !canvas) return;
    const g = canvas.getContext('2d');
    if (!g) return;
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    const point = pointOf(e);
    const prev = stroke.points[stroke.points.length - 1];
    if (Math.hypot((point[0] - prev[0]) * w, (point[1] - prev[1]) * h) < 2) return;
    stroke.points.push(point);
    g.strokeStyle = stroke.color;
    g.lineWidth = Math.max(1, stroke.width * w);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(prev[0] * w, prev[1] * h);
    g.lineTo(point[0] * w, point[1] * h);
    g.stroke();
  };

  const onUp = (e: RPointerEvent<HTMLCanvasElement>) => {
    const stroke = live.current;
    if (!stroke) return;
    live.current = null;
    if (canvasRef.current?.hasPointerCapture(e.pointerId)) canvasRef.current.releasePointerCapture(e.pointerId);
    commitStrokes([...strokes, stroke]);
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErr('');
    setBusy(true);
    try {
      const url = await shrinkImage(file);
      if (url.length > MAX_IMAGE_CHARS) throw new Error('图片太大，请换一张更小的图片');
      // 换图相当于换一张纸，之前的笔迹一并清掉，避免比例变化后笔迹错位
      persist(withCurrentPage(pages, url, []), currentId, url, []);
    } catch (error) {
      setErr(error instanceof Error ? error.message : '插入图片失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="m3-sketch">
      <div className="m3-sketch-tabs">
        {pages.map((page) => (
          <button
            key={page.id}
            type="button"
            className={page.id === currentId ? 'm3-sketch-tab is-on' : 'm3-sketch-tab'}
            onClick={() => switchPage(page.id)}
          >
            {page.title}
          </button>
        ))}
        <button type="button" className="m3-sketch-tab is-add" onClick={addPage}>
          <span className="material-symbols-rounded" aria-hidden="true">add</span>新页
        </button>
      </div>

      <div
        ref={stageRef}
        className="m3-sketch-stage"
        style={{ aspectRatio: String(ratio) }}
        data-empty={image ? undefined : 'true'}
      >
        {image ? (
          <img
            className="m3-sketch-img"
            src={image}
            alt="笔记图片"
            draggable={false}
            onLoad={(e) => {
              const el = e.currentTarget;
              if (el.naturalWidth && el.naturalHeight) setRatio(el.naturalWidth / el.naturalHeight);
            }}
            onError={() => setErr('图片加载失败，可以重新插入一张')}
          />
        ) : (
          <div className="m3-sketch-placeholder">
            <span className="material-symbols-rounded" aria-hidden="true">add_photo_alternate</span>
            插入图片，用画笔圈出重点
          </div>
        )}
        <canvas
          ref={canvasRef}
          className="m3-sketch-canvas"
          aria-label="笔刷画板"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onContextMenu={(e) => e.preventDefault()}
        />
      </div>

      <div className="m3-sketch-bar">
        <label className="m3-sketch-btn">
          <span className="material-symbols-rounded" aria-hidden="true">add_photo_alternate</span>
          {busy ? '处理中' : image ? '换图' : '图片'}
          <input type="file" accept="image/*" hidden disabled={busy} onChange={onFile} />
        </label>
        <button type="button" className={tool === 'pen' ? 'm3-sketch-btn is-on' : 'm3-sketch-btn'} onClick={() => setTool('pen')}>
          <span className="material-symbols-rounded" aria-hidden="true">edit</span>画笔
        </button>
        <button type="button" className={tool === 'eraser' ? 'm3-sketch-btn is-on' : 'm3-sketch-btn'} onClick={() => setTool('eraser')}>
          <span className="material-symbols-rounded" aria-hidden="true">ink_eraser</span>橡皮
        </button>
        {PALETTE.map((color, i) => (
          <button
            key={color.name}
            type="button"
            className={i === colorIndex ? 'm3-sketch-dot is-on' : 'm3-sketch-dot'}
            style={{ background: `var(${color.name})` }}
            aria-label={`第 ${i + 1} 种笔色`}
            onClick={() => {
              setColorIndex(i);
              setTool('pen');
            }}
          />
        ))}
        <span className="m3-sketch-gap" />
        <button type="button" className="m3-sketch-btn" disabled={!strokes.length} onClick={() => commitStrokes(strokes.slice(0, -1))}>
          撤销
        </button>
        <button type="button" className="m3-sketch-btn" disabled={!strokes.length && !image} onClick={clearPage}>
          清空
        </button>
        <button type="button" className="m3-sketch-btn is-danger" disabled={pages.length <= 1} onClick={removePage}>
          删页
        </button>
      </div>
      {err ? <p className="m3-sketch-error">{err}</p> : null}
    </div>
  );
}
