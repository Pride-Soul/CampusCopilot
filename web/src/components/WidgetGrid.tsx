/**
 * 小组件网格，交互仿照手机桌面小组件：
 * - 长按卡片：进入编辑模式并直接「拿起」它，不用松手就能拖。
 * - 拖动：卡片贴着手指走（抓哪儿就以哪儿为支点），按抓取点和速度产生轻微力矩倾斜；
 *   悬停片刻才换位，快速划过不会打乱顺序；拖出网格有橡皮筋阻尼；靠近屏幕上下边缘自动滚动。
 * - 调整大小：拖右下角，选框实时跟手，卡片本身吸附到最近的格子尺寸；松手后选框回弹贴合。
 * - 顺序通过 board.setCards 保存；尺寸是本机偏好，存 localStorage。
 * - 尺寸决定内容多少（小 = 核心数字，中 = 摘要，大 = 全部）；点标题栏打开完整详情。
 * - 编辑模式：左上角「−」移出首页，顶部分段选尺寸；「添加」就地弹出可添加的小组件。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as RPointerEvent } from 'react';
import type { PluginsPayload } from '../../../shared/types';
import { PluginRenderer, type Density } from '../engine/PluginRenderer';
import ErrorBoundary from './ErrorBoundary';

type Plugin = PluginsPayload['plugins'][number];
type Size = '1x1' | '2x1' | '2x2' | '4x1';

const SIZES: Size[] = ['1x1', '2x1', '2x2', '4x1'];
const SIZE_LABEL: Record<Size, string> = { '1x1': '小', '2x1': '中', '2x2': '大', '4x1': '通栏' };
const DENSITY: Record<Size, Density> = { '1x1': 'small', '2x1': 'medium', '2x2': 'full', '4x1': 'medium' };
/** 宽屏 4 列才有「通栏」；手机 2 列时它和「中」一样宽，不提供 */
const WIDE_QUERY = '(min-width: 768px)';
const SIZE_KEY = 'lifeos.cardSizes';

/** 手感参数 */
const LONG_PRESS_MS = 380; // 长按多久拿起
const PRESS_SLOP = 8; // 长按期间手指移动超过它，视为在滚动页面
const DRAG_SLOP = 4; // 编辑模式下移动超过它才开始拖，轻点不会误拖
const DWELL_MS = 110; // 在目标上停留多久才换位
const LIFT_SCALE = 0.05; // 拿起时放大
const MAX_TILT = 3; // 最大倾角（度），大卡片按宽度递减
const TILT_GAIN = 1.8; // 速度（px/ms）× 力臂 → 倾角
const RUBBER = 48; // 越界阻尼最多能拉出去的距离
const SLACK_X = 8; // 横向可以无阻力拖出网格多少
const SLACK_Y = 40; // 纵向可以无阻力拖出网格多少
const EDGE_SCROLL = 72; // 距视口边缘多近开始自动滚动
const SCROLL_SPEED = 16; // 自动滚动最大速度（px/帧）

function loadSizes(): Record<string, Size> {
  try {
    const raw = JSON.parse(localStorage.getItem(SIZE_KEY) ?? '{}') as Record<string, string>;
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => SIZES.includes(v as Size))) as Record<string, Size>;
  } catch {
    return {};
  }
}

function defaultSize(plugin: Plugin, wide: boolean): Size {
  const raw = plugin.views?.card?.size ?? '2x1';
  const size = SIZES.includes(raw as Size) ? (raw as Size) : '2x1';
  // 手机上默认收成「中」，少滑几屏；需要时再在编辑里调大
  return !wide && size === '2x2' ? '2x1' : size;
}

function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia?.(WIDE_QUERY).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(WIDE_QUERY);
    if (!mq) return;
    const sync = () => setWide(mq.matches);
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return wide;
}

/** 把拖出来的列数 / 行数吸附到允许的尺寸 */
function snapSize(cols: number, rows: number, maxCols: number): Size {
  if (cols <= 1) return '1x1';
  if (maxCols >= 4 && cols >= 3) return '4x1';
  return rows >= 2 ? '2x2' : '2x1';
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** iOS 式橡皮筋：越拉越费劲，最多拉出 RUBBER */
const rubber = (over: number) => Math.sign(over) * (1 - 1 / ((Math.abs(over) * 0.55) / RUBBER + 1)) * RUBBER;
const rubberClamp = (v: number, lo: number, hi: number) => (v < lo ? lo + rubber(v - lo) : v > hi ? hi + rubber(v - hi) : v);
const haptic = (ms = 8) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* 部分浏览器在无用户手势时会抛错 */
  }
};
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

function scrollParent(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return (document.scrollingElement as HTMLElement) ?? document.documentElement;
}

interface Props {
  ids: string[];
  byId(id: string): Plugin | undefined;
  newIds: string[];
  onAction(pluginId: string, action: string, params?: Record<string, unknown>): void;
  onReorder(ids: string[]): void;
  /** 还没放到首页的插件，供「添加」面板选择 */
  available: Plugin[];
  onAdd(id: string): void;
  onRemove(id: string): void;
}

interface DragState {
  id: string;
  pointerId: number;
  /** 按下时的位置，用来判断是否超过 slop */
  startX: number;
  startY: number;
  /** 已经拿起（超过 slop 或长按触发） */
  active: boolean;
  longPress: number;
  /** 抓取点在卡片内的位置（布局坐标）与卡片尺寸 */
  grabX: number;
  grabY: number;
  w: number;
  h: number;
  /** 最新指针位置与平滑后的速度（px/ms） */
  x: number;
  y: number;
  t: number;
  vx: number;
  vy: number;
  /** 卡片在网格内的目标左上角（含阻尼），每帧更新 */
  left: number;
  top: number;
  /** 倾角与拿起程度的弹簧状态 */
  angle: number;
  angleV: number;
  lift: number;
  liftV: number;
  frameT: number;
  raf: number;
  overId: string | null;
  overSince: number;
  /** 刚换过位的卡片，手指离开它之前不再换，避免大小不同的卡片来回抖 */
  swappedWith: string | null;
  scroller: HTMLElement | null;
}

interface ResizeState {
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  startW: number;
  startH: number;
  unit: number;
  gap: number;
  rowH: number;
  maxRows: number;
  maxW: number;
  size: Size;
}

export default function WidgetGrid({ ids, byId, newIds, onAction, onReorder, available, onAdd, onRemove }: Props) {
  const wide = useWide();
  const sizeOptions = wide ? SIZES : SIZES.filter((s) => s !== '4x1');
  const sizeOf = (id: string, plugin: Plugin): Size => {
    const saved = sizes[id];
    if (saved && sizeOptions.includes(saved)) return saved;
    if (saved === '4x1') return '2x1';
    return defaultSize(plugin, wide);
  };
  const [editing, setEditing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [order, setOrder] = useState(ids);
  const [sizes, setSizes] = useState<Record<string, Size>>(loadSizes);
  const [dragId, setDragId] = useState<string | null>(null);
  const [droppingId, setDroppingId] = useState<string | null>(null);
  const [resizeId, setResizeId] = useState<string | null>(null);

  const gridRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<DragState | null>(null);
  const resize = useRef<ResizeState | null>(null);
  const lastRects = useRef(new Map<string, { left: number; top: number }>());
  const orderRef = useRef(order);
  orderRef.current = order;
  const idsRef = useRef(ids);
  idsRef.current = ids;
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  // 外部顺序变化（增删插件、其他设备同步）时，非拖动状态下跟随
  const idsKey = ids.join('|');
  useEffect(() => {
    if (!drag.current?.active) setOrder(idsKey ? idsKey.split('|') : []);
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

  // 触屏上长按拿起后，浏览器可能还想把手势当滚动处理；拖动中拦掉 touchmove
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const stop = (e: TouchEvent) => {
      if (drag.current?.active || resize.current) e.preventDefault();
    };
    grid.addEventListener('touchmove', stop, { passive: false });
    return () => grid.removeEventListener('touchmove', stop);
  }, []);

  const cols = () => {
    const grid = gridRef.current;
    if (!grid) return 2;
    return getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  };

  /** 把拖动状态写到被拖卡片的 transform 上（以抓取点为支点旋转、放大） */
  const paint = useCallback((d: DragState) => {
    const el = cellRefs.current.get(d.id);
    if (!el) return;
    const dx = d.left - el.offsetLeft;
    const dy = d.top - el.offsetTop;
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0) rotate(${d.angle}deg) scale(${1 + LIFT_SCALE * d.lift})`;
  }, []);

  /** 每帧：位置（含阻尼）、自动滚动、倾角弹簧、悬停换位 */
  const tickRef = useRef<(now: number, loop?: boolean) => void>(() => {});
  tickRef.current = (now: number, loop = true) => {
    const d = drag.current;
    const grid = gridRef.current;
    if (!d?.active || !grid) return;
    const k = clamp((now - (d.frameT || now - 16.7)) / 16.7, 0, 3);
    d.frameT = now;

    // 手指停住后速度衰减，倾角随之回正
    if (now - d.t > 32) {
      d.vx *= Math.pow(0.78, k);
      d.vy *= Math.pow(0.78, k);
    }

    // 靠近视口上下边缘时自动滚动，越靠边越快
    const sc = d.scroller;
    if (sc) {
      const isRoot = sc === document.scrollingElement || sc === document.documentElement;
      const r = isRoot ? { top: 0, bottom: window.innerHeight } : sc.getBoundingClientRect();
      let v = 0;
      if (d.y < r.top + EDGE_SCROLL) v = -(r.top + EDGE_SCROLL - d.y) / EDGE_SCROLL;
      else if (d.y > r.bottom - EDGE_SCROLL) v = (d.y - (r.bottom - EDGE_SCROLL)) / EDGE_SCROLL;
      if (v) sc.scrollTop += clamp(v, -1, 1) * SCROLL_SPEED * k;
    }

    const g = grid.getBoundingClientRect();
    d.left = rubberClamp(d.x - g.left - d.grabX, -SLACK_X, grid.clientWidth - d.w + SLACK_X);
    d.top = rubberClamp(d.y - g.top - d.grabY, -SLACK_Y, Math.max(-SLACK_Y, grid.clientHeight - d.h + SLACK_Y));

    // 力矩：抓在卡片哪一侧、往哪边甩，决定往哪边歪；卡片越宽越「重」，歪得越少
    const motion = !reduceMotion();
    const lx = (d.w / 2 - d.grabX) / (d.w / 2);
    const ly = (d.h / 2 - d.grabY) / (d.h / 2);
    const maxDeg = MAX_TILT * Math.min(1, 240 / d.w);
    const target = motion ? clamp(TILT_GAIN * (d.vx * ly - d.vy * lx), -maxDeg, maxDeg) : 0;
    d.angleV = (d.angleV + (target - d.angle) * 0.22 * k) * Math.pow(0.68, k);
    d.angle += d.angleV * k;
    d.liftV = (d.liftV + (1 - d.lift) * 0.28 * k) * Math.pow(0.62, k);
    d.lift = motion ? d.lift + d.liftV * k : 1;
    paint(d);

    // 悬停换位：用手指位置对照其他卡片的布局位置（不受 FLIP 动画影响）
    const px = d.x - g.left;
    const py = d.y - g.top;
    let over: string | null = null;
    cellRefs.current.forEach((el, id) => {
      if (id !== d.id && px >= el.offsetLeft && px <= el.offsetLeft + el.offsetWidth && py >= el.offsetTop && py <= el.offsetTop + el.offsetHeight) over = id;
    });
    if (over !== d.overId) {
      d.overId = over;
      d.overSince = now;
      if (over !== d.swappedWith) d.swappedWith = null;
    }
    if (over && over !== d.swappedWith && now - d.overSince >= DWELL_MS) {
      const target = over;
      d.swappedWith = target;
      haptic(6);
      setOrder((prev) => {
        const from = prev.indexOf(d.id);
        const to = prev.indexOf(target);
        if (from < 0 || to < 0) return prev;
        const next = [...prev];
        next.splice(from, 1);
        next.splice(to, 0, d.id);
        return next;
      });
    }

    if (loop) d.raf = requestAnimationFrame((t) => tickRef.current(t));
  };

  // FLIP：顺序或尺寸变了之后，其他卡片从旧位置平滑滑到新位置；被拖卡片同一帧内重新对准手指
  useLayoutEffect(() => {
    const animate = !reduceMotion();
    const next = new Map<string, { left: number; top: number }>();
    const d = drag.current?.active ? drag.current : null;
    cellRefs.current.forEach((el, id) => {
      const rect = { left: el.offsetLeft, top: el.offsetTop };
      next.set(id, rect);
      if (id === d?.id) return;
      const prev = lastRects.current.get(id);
      if (!animate || !prev || (prev.left === rect.left && prev.top === rect.top)) return;
      el.style.transition = 'none';
      el.style.transform = `translate3d(${prev.left - rect.left}px, ${prev.top - rect.top}px, 0)`;
      void el.offsetWidth;
      el.style.transition = '';
      el.style.transform = '';
    });
    lastRects.current = next;
    if (d) paint(d);
  }, [order, sizes, editing, paint]);

  const pickUp = (d: DragState) => {
    const grid = gridRef.current;
    const el = cellRefs.current.get(d.id);
    if (!grid || !el) return;
    try {
      el.setPointerCapture(d.pointerId);
    } catch {
      /* 指针已经抬起 */
    }
    const g = grid.getBoundingClientRect();
    d.active = true;
    // 以拿起这一刻手指所在点为抓取点，卡片不会跳
    d.grabX = d.x - g.left - el.offsetLeft;
    d.grabY = d.y - g.top - el.offsetTop;
    d.w = el.offsetWidth;
    d.h = el.offsetHeight;
    d.left = el.offsetLeft;
    d.top = el.offsetTop;
    d.frameT = 0;
    d.scroller = scrollParent(grid);
    el.style.transition = 'none';
    el.style.transformOrigin = `${d.grabX}px ${d.grabY}px`;
    setDragId(d.id);
    setDroppingId(null);
    haptic(10);
    d.raf = requestAnimationFrame((t) => tickRef.current(t));
  };

  const onCellPointerDown = (id: string) => (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag.current?.active || resize.current) return;
    // 还没拿起的旧按压（比如丢了 pointerup）直接作废
    if (drag.current) window.clearTimeout(drag.current.longPress);
    if ((e.target as HTMLElement).closest('[data-no-drag]')) return;
    const d: DragState = {
      id, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, active: false, longPress: 0,
      grabX: 0, grabY: 0, w: 0, h: 0, x: e.clientX, y: e.clientY, t: performance.now(), vx: 0, vy: 0,
      left: 0, top: 0, angle: 0, angleV: 0, lift: 0, liftV: 0, frameT: 0, raf: 0,
      overId: null, overSince: 0, swappedWith: null, scroller: null,
    };
    drag.current = d;
    if (editing) {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* 指针已失效 */
      }
      return;
    }
    // 非编辑模式：长按进入编辑并直接拿起
    d.longPress = window.setTimeout(() => {
      if (drag.current !== d) return;
      setEditing(true);
      pickUp(d);
    }, LONG_PRESS_MS);
  };

  const onCellPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    // 用合并事件取最新点，高刷屏上也不丢精度
    const pts = e.nativeEvent.getCoalescedEvents?.() ?? [];
    const last = pts.length ? pts[pts.length - 1] : e.nativeEvent;
    const now = performance.now();
    const dt = Math.max(1, now - d.t);
    d.vx = d.vx * 0.55 + ((last.clientX - d.x) / dt) * 0.45;
    d.vy = d.vy * 0.55 + ((last.clientY - d.y) / dt) * 0.45;
    d.x = last.clientX;
    d.y = last.clientY;
    d.t = now;
    if (d.active) {
      // 指针事件本身就按帧对齐：收到就画，省掉等下一帧的延迟
      tickRef.current(now, false);
      return;
    }
    const dist = Math.hypot(d.x - d.startX, d.y - d.startY);
    if (editing) {
      if (dist > DRAG_SLOP) {
        pickUp(d);
        tickRef.current(now, false);
      }
    } else if (dist > PRESS_SLOP) {
      // 手指在动：是滚动，不是长按
      window.clearTimeout(d.longPress);
      drag.current = null;
    }
  };

  const endDrag = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    window.clearTimeout(d.longPress);
    drag.current = null;
    if (!d.active) return;
    cancelAnimationFrame(d.raf);
    const el = cellRefs.current.get(d.id);
    setDragId(null);
    if (el) {
      // 弹簧落回格子，倾角一起回正
      setDroppingId(d.id);
      el.style.transition = reduceMotion() ? 'none' : 'transform 460ms var(--md-spring)';
      el.style.transform = '';
      const done = () => {
        el.removeEventListener('transitionend', done);
        el.style.transition = '';
        el.style.transformOrigin = '';
        setDroppingId((cur) => (cur === d.id ? null : cur));
      };
      el.addEventListener('transitionend', done);
      window.setTimeout(done, 520);
    }
    const cur = orderRef.current;
    if (cur.join() !== idsRef.current.join()) onReorderRef.current(cur);
  };

  /* ---------- 调整大小：选框跟手，卡片吸附 ---------- */

  const onResizeDown = (id: string) => (e: RPointerEvent<HTMLButtonElement>) => {
    const el = cellRefs.current.get(id);
    const grid = gridRef.current;
    const plugin = byId(id);
    if (!el || !grid || !plugin || drag.current) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* 指针已失效 */
    }
    const n = cols();
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
    const size = sizeOf(id, plugin);
    const rows = size === '2x2' && n >= 4 ? 2 : 1;
    resize.current = {
      id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startW: el.offsetWidth,
      startH: el.offsetHeight,
      unit: (grid.clientWidth + gap) / n,
      gap,
      rowH: (el.offsetHeight - gap * (rows - 1)) / rows,
      maxRows: n >= 4 ? 2 : 1,
      // 允许拉到整行宽：靠右的卡片变宽后会像手机桌面一样换到下一行
      maxW: grid.clientWidth,
      size,
    };
    setResizeId(id);
    haptic(8);
  };

  // 选框出现时先贴合卡片当前大小
  useLayoutEffect(() => {
    const r = resize.current;
    const f = frameRef.current;
    if (!r || !f || r.id !== resizeId) return;
    f.style.transition = 'none';
    f.style.width = `${r.startW}px`;
    f.style.height = `${r.startH}px`;
  }, [resizeId]);

  const onResizeMove = (e: RPointerEvent<HTMLButtonElement>) => {
    const r = resize.current;
    const f = frameRef.current;
    if (!r || e.pointerId !== r.pointerId) return;
    const minW = r.unit - r.gap;
    const minH = Math.min(r.rowH, r.startH);
    const maxH = r.maxRows === 2 ? Math.max(r.startH, r.rowH * 2 + r.gap) : r.startH;
    const w = rubberClamp(r.startW + (e.clientX - r.startX), minW, Math.max(minW, r.maxW));
    const h = rubberClamp(r.startH + (e.clientY - r.startY), minH, maxH);
    if (f) {
      f.style.width = `${w}px`;
      f.style.height = `${h}px`;
    }
    const c = clamp(Math.round((w + r.gap) / r.unit), 1, cols());
    const rows = r.maxRows === 2 && h > r.rowH * 1.5 + r.gap / 2 ? 2 : 1;
    const size = snapSize(c, rows, cols());
    if (size !== r.size) {
      r.size = size;
      haptic(6);
      setSizes((prev) => ({ ...prev, [r.id]: size }));
    }
  };

  const onResizeUp = (e: RPointerEvent<HTMLButtonElement>) => {
    const r = resize.current;
    if (!r || r.pointerId !== e.pointerId) return;
    resize.current = null;
    const f = frameRef.current;
    const el = cellRefs.current.get(r.id);
    if (!f || !el || reduceMotion()) {
      setResizeId(null);
      return;
    }
    // 选框回弹贴合吸附后的卡片，再淡出
    f.style.transition = 'width 320ms var(--md-spring), height 320ms var(--md-spring), opacity 200ms var(--md-emphasized) 220ms';
    f.style.width = `${el.offsetWidth}px`;
    f.style.height = `${el.offsetHeight}px`;
    f.style.opacity = '0';
    window.setTimeout(() => setResizeId((cur) => (cur === r.id ? null : cur)), 440);
  };

  const chooseSize = (id: string, next: Size) => {
    haptic(6);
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
          ) : null}
          <button type="button" className="m3-link-btn" onClick={() => setAdding(true)}>
            <span className="material-symbols-rounded" aria-hidden="true">add</span>
            添加
          </button>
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
      {editing ? (
        <p className="m3-edit-hint">拖动排序 · 选「小 / 中 / 大」或拖右下角改大小 · 点「−」移出首页</p>
      ) : ids.length ? (
        <p className="m3-edit-hint is-quiet">长按卡片可直接拖动，点标题看详情</p>
      ) : null}

      <div
        ref={gridRef}
        className={`m3-grid${editing ? ' is-editing' : ''}${dragId ? ' is-dragging' : ''}${resizeId ? ' is-sizing' : ''}`}
      >
        {order.map((id, i) => {
          const plugin = byId(id);
          if (!plugin) return null;
          const size = sizeOf(id, plugin);
          return (
            <div
              key={id}
              ref={(el) => {
                if (el) cellRefs.current.set(id, el);
                else cellRefs.current.delete(id);
              }}
              data-plugin={id}
              className={`m3-cell size-${size}${dragId === id ? ' is-lifted' : ''}${droppingId === id ? ' is-dropping' : ''}${resizeId === id ? ' is-resizing' : ''}`}
              style={{ '--wiggle-delay': `${-((i * 97) % 280)}ms` } as CSSProperties}
              tabIndex={editing ? 0 : undefined}
              aria-label={editing ? `${plugin.name}，${SIZE_LABEL[size]}尺寸。方向键移动位置` : undefined}
              onPointerDown={onCellPointerDown(id)}
              onPointerMove={onCellPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={onCellKey(id)}
              onContextMenu={(e) => { if (drag.current || editing) e.preventDefault(); }}
            >
              <div className="m3-cell-body" inert={editing || undefined}>
                <ErrorBoundary fallback="插件加载失败">
                  <PluginRenderer
                    plugin={plugin}
                    isNew={newIds.includes(id)}
                    density={DENSITY[size]}
                    onExpand={() => setOpenId(id)}
                    onAction={onAction}
                  />
                </ErrorBoundary>
              </div>
              {editing ? (
                <>
                  <button
                    type="button"
                    data-no-drag
                    className="m3-cell-remove"
                    aria-label={`把${plugin.name}移出首页`}
                    onClick={() => {
                      haptic(8);
                      onRemove(id);
                    }}
                  >
                    <span className="material-symbols-rounded" aria-hidden="true">remove</span>
                  </button>
                  <div className="m3-cell-size" role="radiogroup" aria-label="尺寸" data-no-drag>
                    {sizeOptions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        role="radio"
                        aria-checked={s === size}
                        className="m3-cell-size-opt"
                        onClick={() => chooseSize(id, s)}
                      >
                        {SIZE_LABEL[s]}
                      </button>
                    ))}
                  </div>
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
                  {resizeId === id ? <div ref={frameRef} className="m3-resize-frame" aria-hidden="true" /> : null}
                </>
              ) : null}
            </div>
          );
        })}
      </div>

      {openId && byId(openId) ? (
        <div className="m3-sheet-scrim" onClick={() => setOpenId(null)}>
          <div
            className="m3-sheet m3-widget-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={byId(openId)!.name}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="m3-sheet-handle" />
            <ErrorBoundary fallback="插件加载失败">
              <PluginRenderer plugin={byId(openId)!} density="full" onAction={onAction} />
            </ErrorBoundary>
            <button type="button" className="m3-btn-tonal m3-sheet-close" onClick={() => setOpenId(null)}>
              收起
            </button>
          </div>
        </div>
      ) : null}

      {adding ? (
        <div className="m3-sheet-scrim" onClick={() => setAdding(false)}>
          <div className="m3-sheet" role="dialog" aria-modal="true" aria-label="添加小组件" onClick={(e) => e.stopPropagation()}>
            <div className="m3-sheet-handle" />
            <h3 className="m3-sheet-title">添加小组件</h3>
            {available.length ? (
              <ul className="m3-add-list">
                {available.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="m3-add-row"
                      data-color={p.themeColor ?? 'primary'}
                      onClick={() => {
                        haptic(8);
                        onAdd(p.id);
                      }}
                    >
                      <span className="m3-card-icon" aria-hidden="true">
                        <span className="material-symbols-rounded">{p.icon ?? 'widgets'}</span>
                      </span>
                      <span className="m3-add-main">
                        <span className="m3-add-name">
                          {p.name}
                          {p.author === 'ai' ? <span className="m3-ai-tag">AI</span> : null}
                        </span>
                        <span className="m3-add-desc">{p.description}</span>
                      </span>
                      <span className="material-symbols-rounded m3-add-plus" aria-hidden="true">add_circle</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m3-metric-sub">所有插件都已经在首页了。想要新的，可以让 Copilot 帮你做一个。</p>
            )}
            <button
              type="button"
              className="m3-btn-tonal"
              onClick={() => {
                setAdding(false);
                window.location.hash = 'plugins';
              }}
            >
              管理全部插件
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
