/**
 * 小组件网格：支持「编辑布局」——拖动卡片排序、拖右下角或点尺寸按钮调整大小。
 * - 顺序通过 board.setCards 保存（实时后端 / 预览数据源都支持）。
 * - 尺寸是本机偏好，存 localStorage，不影响其他设备。
 * - 编辑模式下卡片内容不可点，避免拖动时误触按钮；长按卡片也能进入编辑模式。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import type { PluginsPayload } from '../../../shared/types';
import { PluginRenderer } from '../engine/PluginRenderer';
import ErrorBoundary from './ErrorBoundary';

type Plugin = PluginsPayload['plugins'][number];
type Size = '1x1' | '2x1' | '2x2' | '4x1';

const SIZES: Size[] = ['1x1', '2x1', '2x2', '4x1'];
const SIZE_LABEL: Record<Size, string> = { '1x1': '小', '2x1': '中', '2x2': '大', '4x1': '通栏' };
const SIZE_KEY = 'lifeos.cardSizes';
const LONG_PRESS_MS = 450;

function loadSizes(): Record<string, Size> {
  try {
    const raw = JSON.parse(localStorage.getItem(SIZE_KEY) ?? '{}') as Record<string, string>;
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => SIZES.includes(v as Size))) as Record<string, Size>;
  } catch {
    return {};
  }
}

function defaultSize(plugin: Plugin): Size {
  const raw = plugin.views?.card?.size ?? '2x1';
  return SIZES.includes(raw as Size) ? (raw as Size) : '2x1';
}

/** 把拖出来的列数 / 行数吸附到允许的尺寸 */
function snapSize(cols: number, rows: number, maxCols: number): Size {
  if (cols <= 1) return '1x1';
  if (maxCols >= 4 && cols >= 3) return '4x1';
  return rows >= 2 ? '2x2' : '2x1';
}

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

interface Props {
  ids: string[];
  byId(id: string): Plugin | undefined;
  newIds: string[];
  onAction(pluginId: string, action: string, params?: Record<string, unknown>): void;
  onReorder(ids: string[]): void;
}

interface DragState {
  id: string;
  pointerId: number;
  /** 指针相对卡片左上角的位置 */
  grabX: number;
  grabY: number;
  x: number;
  y: number;
  /** 上一次触发换位的卡片，指针离开它之前不再和它换，避免大小不同的卡片来回抖 */
  lastOver: string | null;
}

interface ResizeState {
  id: string;
  pointerId: number;
  startW: number;
  startH: number;
  startX: number;
  startY: number;
  rowH: number;
}

export default function WidgetGrid({ ids, byId, newIds, onAction, onReorder }: Props) {
  const [editing, setEditing] = useState(false);
  const [order, setOrder] = useState(ids);
  const [sizes, setSizes] = useState<Record<string, Size>>(loadSizes);
  const [dragId, setDragId] = useState<string | null>(null);
  const [resizeId, setResizeId] = useState<string | null>(null);

  const gridRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<DragState | null>(null);
  const resize = useRef<ResizeState | null>(null);
  const lastRects = useRef(new Map<string, { left: number; top: number }>());
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);

  // 外部顺序变化（增删插件、其他设备同步）时，非拖动状态下跟随
  const idsKey = ids.join('|');
  useEffect(() => {
    if (!drag.current) setOrder(idsKey ? idsKey.split('|') : []);
  }, [idsKey]);

  useEffect(() => {
    localStorage.setItem(SIZE_KEY, JSON.stringify(sizes));
  }, [sizes]);

  useEffect(() => {
    if (!editing) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setEditing(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing]);

  const cols = () => {
    const grid = gridRef.current;
    if (!grid) return 2;
    return getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  };

  /** 被拖动的卡片跟随指针：用 offsetLeft/Top（不含 transform）算出相对布局位置的偏移 */
  const placeDragged = useCallback(() => {
    const d = drag.current;
    const grid = gridRef.current;
    const el = d && cellRefs.current.get(d.id);
    if (!d || !grid || !el) return;
    const g = grid.getBoundingClientRect();
    const dx = d.x - g.left - d.grabX - el.offsetLeft;
    const dy = d.y - g.top - d.grabY - el.offsetTop;
    el.style.transition = 'none';
    el.style.transform = `translate(${dx}px, ${dy}px) scale(1.03)`;
  }, []);

  // FLIP：顺序或尺寸变了之后，让其他卡片从旧位置平滑移到新位置
  useLayoutEffect(() => {
    const animate = !reduceMotion();
    const next = new Map<string, { left: number; top: number }>();
    cellRefs.current.forEach((el, id) => {
      const rect = { left: el.offsetLeft, top: el.offsetTop };
      next.set(id, rect);
      if (id === drag.current?.id) return;
      const prev = lastRects.current.get(id);
      if (!animate || !prev || (prev.left === rect.left && prev.top === rect.top)) return;
      el.style.transition = 'none';
      el.style.transform = `translate(${prev.left - rect.left}px, ${prev.top - rect.top}px)`;
      void el.offsetWidth;
      el.style.transition = '';
      el.style.transform = '';
    });
    lastRects.current = next;
    placeDragged();
  }, [order, sizes, editing, placeDragged]);

  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };

  const onCellPointerDown = (id: string) => (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (!editing) {
      // 长按进入编辑模式
      cancelPress();
      press.current = {
        x: e.clientX,
        y: e.clientY,
        timer: window.setTimeout(() => {
          press.current = null;
          setEditing(true);
          navigator.vibrate?.(10);
        }, LONG_PRESS_MS),
      };
      return;
    }
    if ((e.target as HTMLElement).closest('[data-no-drag]')) return;
    const el = cellRefs.current.get(id);
    if (!el) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    el.setPointerCapture(e.pointerId);
    drag.current = { id, pointerId: e.pointerId, grabX: e.clientX - r.left, grabY: e.clientY - r.top, x: e.clientX, y: e.clientY, lastOver: null };
    setDragId(id);
    placeDragged();
  };

  const onCellPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 8) cancelPress();
    const d = drag.current;
    const grid = gridRef.current;
    if (!d || e.pointerId !== d.pointerId || !grid) return;
    d.x = e.clientX;
    d.y = e.clientY;
    placeDragged();

    // 命中测试用布局位置（offset*），不受 FLIP 动画中的 transform 影响
    const g = grid.getBoundingClientRect();
    const px = e.clientX - g.left;
    const py = e.clientY - g.top;
    let over: string | null = null;
    cellRefs.current.forEach((el, id) => {
      if (id === d.id) return;
      if (px >= el.offsetLeft && px <= el.offsetLeft + el.offsetWidth && py >= el.offsetTop && py <= el.offsetTop + el.offsetHeight) over = id;
    });
    if (over === d.lastOver) return;
    d.lastOver = over;
    if (!over) return;
    const target = over;
    setOrder((prev) => {
      const from = prev.indexOf(d.id);
      const to = prev.indexOf(target);
      if (from < 0 || to < 0) return prev;
      const next = [...prev];
      next.splice(from, 1);
      next.splice(to, 0, d.id);
      return next;
    });
  };

  const endDrag = (e: RPointerEvent<HTMLDivElement>) => {
    cancelPress();
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    const el = cellRefs.current.get(d.id);
    drag.current = null;
    setDragId(null);
    if (el) {
      // 从指针位置落回格子
      el.style.transition = '';
      el.style.transform = '';
    }
    setOrder((cur) => {
      if (cur.join() !== ids.join()) onReorder(cur);
      return cur;
    });
  };

  const onResizeDown = (id: string) => (e: RPointerEvent<HTMLButtonElement>) => {
    const el = cellRefs.current.get(id);
    const plugin = byId(id);
    if (!el || !plugin) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const size = sizes[id] ?? defaultSize(plugin);
    const rows = size === '2x2' && cols() >= 4 ? 2 : 1;
    const gap = parseFloat(getComputedStyle(gridRef.current!).rowGap) || 0;
    resize.current = {
      id,
      pointerId: e.pointerId,
      startW: el.offsetWidth,
      startH: el.offsetHeight,
      startX: e.clientX,
      startY: e.clientY,
      rowH: (el.offsetHeight - gap * (rows - 1)) / rows,
    };
    setResizeId(id);
  };

  const onResizeMove = (e: RPointerEvent<HTMLButtonElement>) => {
    const r = resize.current;
    const grid = gridRef.current;
    if (!r || e.pointerId !== r.pointerId || !grid) return;
    const n = cols();
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
    const unit = (grid.clientWidth + gap) / n;
    const w = r.startW + (e.clientX - r.startX);
    const h = r.startH + (e.clientY - r.startY);
    const c = Math.max(1, Math.min(n, Math.round((w + gap) / unit)));
    const rows = n >= 4 && h > r.rowH * 1.5 + gap ? 2 : 1;
    const size = snapSize(c, rows, n);
    setSizes((prev) => (prev[r.id] === size ? prev : { ...prev, [r.id]: size }));
  };

  const onResizeUp = (e: RPointerEvent<HTMLButtonElement>) => {
    if (resize.current?.pointerId !== e.pointerId) return;
    resize.current = null;
    setResizeId(null);
  };

  const cycleSize = (id: string, current: Size) => {
    const next = SIZES[(SIZES.indexOf(current) + 1) % SIZES.length];
    setSizes((prev) => ({ ...prev, [id]: next }));
  };

  /** 键盘：编辑模式下用方向键移动卡片 */
  const onCellKey = (id: string) => (e: KeyboardEvent<HTMLDivElement>) => {
    if (!editing) return;
    const delta = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
    if (!delta) return;
    e.preventDefault();
    const from = order.indexOf(id);
    const to = from + delta;
    if (to < 0 || to >= order.length) return;
    const next = [...order];
    next.splice(from, 1);
    next.splice(to, 0, id);
    setOrder(next);
    onReorder(next);
    requestAnimationFrame(() => cellRefs.current.get(id)?.focus());
  };

  return (
    <>
      <div className="m3-section-head">
        <h2 className="m3-section-title">小组件</h2>
        <div className="m3-section-actions">
          {editing ? (
            <button type="button" className="m3-link-btn is-muted" onClick={() => setSizes({})}>
              恢复默认尺寸
            </button>
          ) : (
            <button type="button" className="m3-link-btn" onClick={() => { window.location.hash = 'plugins'; }}>
              添加
            </button>
          )}
          {ids.length ? (
            <button
              type="button"
              className={`m3-edit-toggle${editing ? ' is-on' : ''}`}
              aria-pressed={editing}
              onClick={() => setEditing((v) => !v)}
            >
              <span className="material-symbols-rounded" aria-hidden="true">{editing ? 'check' : 'dashboard_customize'}</span>
              {editing ? '完成' : '编辑布局'}
            </button>
          ) : null}
        </div>
      </div>
      {editing ? <p className="m3-edit-hint">拖动卡片调整顺序，拖右下角或点尺寸按钮调整大小。按 Esc 或「完成」退出。</p> : null}

      <div ref={gridRef} className={`m3-grid${editing ? ' is-editing' : ''}${dragId ? ' is-dragging' : ''}`}>
        {order.map((id) => {
          const plugin = byId(id);
          if (!plugin) return null;
          const size = sizes[id] ?? defaultSize(plugin);
          return (
            <div
              key={id}
              ref={(el) => {
                if (el) cellRefs.current.set(id, el);
                else cellRefs.current.delete(id);
              }}
              className={`m3-cell size-${size}${dragId === id ? ' is-lifted' : ''}${resizeId === id ? ' is-resizing' : ''}`}
              tabIndex={editing ? 0 : undefined}
              aria-label={editing ? `${plugin.name}，${SIZE_LABEL[size]}尺寸。方向键移动位置` : undefined}
              onPointerDown={onCellPointerDown(id)}
              onPointerMove={onCellPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={onCellKey(id)}
              onContextMenu={(e) => { if (press.current || editing) e.preventDefault(); }}
            >
              <div className="m3-cell-body" inert={editing || undefined}>
                <ErrorBoundary fallback="插件加载失败">
                  <PluginRenderer plugin={plugin} isNew={newIds.includes(id)} onAction={onAction} />
                </ErrorBoundary>
              </div>
              {editing ? (
                <>
                  <span className="m3-cell-grip material-symbols-rounded" aria-hidden="true">drag_indicator</span>
                  <button
                    type="button"
                    data-no-drag
                    className="m3-cell-size"
                    title="切换尺寸"
                    onClick={() => cycleSize(id, size)}
                  >
                    {SIZE_LABEL[size]}
                  </button>
                  <button
                    type="button"
                    data-no-drag
                    className="m3-cell-resize"
                    aria-label="拖动调整大小"
                    onPointerDown={onResizeDown(id)}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeUp}
                    onPointerCancel={onResizeUp}
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M14 6v8H6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </>
              ) : null}
            </div>
          );
        })}
      </div>
    </>
  );
}
