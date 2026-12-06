/**
 * ThinkingMark：Campus Copilot 的 AI 思考动画（同时也是应用图标）。
 *
 * 放到 web/src/ai/ThinkingMark.tsx，和 web/src/ai/thinkingEngine.ts 放在一起。只依赖 react，不需要安装新包。
 *
 * 用法：
 *   <ThinkingMark state={pending ? 'thinking' : 'done'} size={36} onDone={showReply} />
 *
 * - state="thinking"：理解问题 → 检索多维信息，并在检索阶段一直循环，直到 state 变成 "done"。
 * - state="done"：转动减速、停回图标角度，琥珀箭头长出来；箭头长满时调用 onDone，
 *   然后箭头尖端扩散一圈光环，最后定格为静态图标（不再占用 CPU）。
 * - 请求很快返回时，至少检索 MIN_SEARCH 秒（见 thinkingEngine.ts）再收拢，避免一闪而过。
 * - 一开始就以 state="done" 挂载（例如历史消息的头像）：直接显示静态图标，不播放、不调用 onDone。
 * - 系统开启“减弱动态效果”时不转动，只保留展开和收拢。
 *
 * 颜色（SPEC 第 8 节：组件不写死色值）：全部读取下面的 CSS 变量。
 * 变量没定义时使用括号里的默认值，和应用图标一致。可以在 web/src/styles/m3-theme.css 的 :root 里统一定义：
 *   --cc-tile-top (#1F6E5A)   --cc-tile-bottom (#0E4637)   底板渐变
 *   --cc-board (#2E8B73)      --cc-board-edge (#6FD0B0)    帽顶平面和描边
 *   --cc-vector (#F2F6F4)     --cc-vector-back (#D3E5DE)   前景 / 后景向量、原点
 *   --cc-answer (#F5B04A)                                  答案箭头和光环
 *   --cc-shadow (#05271E)                                  投影
 */
import { useEffect, useId, useRef } from 'react';
import { DIRS, computeFrame, createEngine, n2 } from './thinkingEngine';

export type ThinkingState = 'thinking' | 'done';

export interface ThinkingMarkProps {
  state: ThinkingState;
  /** 像素尺寸，默认 36。小于 48 时线条自动加粗。 */
  size?: number;
  /** 是否带墨绿色圆形底板，默认 true。放在深色背景上可以设为 false。 */
  tile?: boolean;
  /** 动画速度倍率，默认 1。 */
  speed?: number;
  /** 箭头长满（得出答案）时调用一次。 */
  onDone?: () => void;
  /** 无障碍名称，默认随状态显示“正在思考”或“已得出答案”。 */
  label?: string;
  className?: string;
}

const C = {
  tileTop: 'var(--cc-tile-top, #1F6E5A)',
  tileBottom: 'var(--cc-tile-bottom, #0E4637)',
  board: 'var(--cc-board, #2E8B73)',
  boardEdge: 'var(--cc-board-edge, #6FD0B0)',
  front: 'var(--cc-vector, #F2F6F4)',
  back: 'var(--cc-vector-back, #D3E5DE)',
  answer: 'var(--cc-answer, #F5B04A)',
  shadow: 'var(--cc-shadow, #05271E)',
};

export default function ThinkingMark({
  state,
  size = 36,
  tile = true,
  speed = 1,
  onDone,
  label,
  className,
}: ThinkingMarkProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const stateRef = useRef(state);
  const speedRef = useRef(speed);
  const onDoneRef = useRef(onDone);
  const kickRef = useRef<() => void>(() => {});
  stateRef.current = state;
  speedRef.current = speed;
  onDoneRef.current = onDone;

  const gradId = 'tm' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const thick = size < 48 ? 1.5 : 1;
  const shadow = size >= 64;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const q = (k: string) => svg.querySelector<SVGElement>(`[data-k="${k}"]`)!;
    const el = {
      board: q('board'),
      ripple: q('ripple'),
      arrow: q('arrow'),
      arrowShadow: shadow ? q('arrowShadow') : null,
      origin: q('origin'),
      spokes: DIRS.map((_, i) => ({
        line: q(`l${i}`),
        dot: q(`d${i}`),
        shadow: shadow ? q(`s${i}`) : null,
      })),
    };
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const engine = createEngine(reduced, stateRef.current === 'done');

    const paint = () => {
      const f = computeFrame(engine.pose);
      el.board.setAttribute('d', f.board);
      el.board.setAttribute('fill-opacity', f.boardOpacity.toFixed(3));
      f.spokes.forEach((s, i) => {
        const e = el.spokes[i];
        e.line.setAttribute('x2', n2(s.x));
        e.line.setAttribute('y2', n2(s.y));
        e.line.setAttribute('stroke-opacity', s.opacity.toFixed(3));
        e.dot.setAttribute('cx', n2(s.x));
        e.dot.setAttribute('cy', n2(s.y));
        e.dot.setAttribute('r', n2(s.r));
        e.dot.setAttribute('fill-opacity', s.opacity.toFixed(3));
        if (e.shadow) {
          e.shadow.setAttribute('x2', n2(s.x + 0.6));
          e.shadow.setAttribute('y2', n2(s.y + 0.9));
          e.shadow.setAttribute('stroke-opacity', (0.3 * s.opacity).toFixed(3));
        }
      });
      el.arrow.setAttribute('d', f.arrow);
      el.arrow.setAttribute('fill-opacity', f.arrowVisible ? '1' : '0');
      if (el.arrowShadow) {
        el.arrowShadow.setAttribute('d', f.arrow);
        el.arrowShadow.setAttribute('fill-opacity', f.arrowVisible ? '0.3' : '0');
      }
      el.ripple.setAttribute('cx', n2(f.tipX));
      el.ripple.setAttribute('cy', n2(f.tipY));
      el.ripple.setAttribute('r', n2(f.rippleR));
      el.ripple.setAttribute('stroke-opacity', f.rippleOpacity.toFixed(3));
      el.origin.setAttribute('r', n2(f.originR));
    };

    let raf = 0;
    let last: number | null = null;
    const loop = (ts: number) => {
      const dt = last == null ? 0 : Math.min(0.05, (ts - last) / 1000) * speedRef.current;
      last = ts;
      const ev = engine.step(dt, stateRef.current === 'done');
      paint();
      if (ev === 'answered') onDoneRef.current?.();
      if (engine.running) raf = requestAnimationFrame(loop);
      else raf = 0;
    };
    const kick = () => {
      if (stateRef.current === 'thinking' && (engine.phase === 'merge' || engine.phase === 'done')) engine.restart();
      if (!raf) {
        last = null;
        raf = requestAnimationFrame(loop);
      }
    };
    kickRef.current = kick;
    paint();
    if (engine.running) raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      kickRef.current = () => {};
    };
  }, [shadow]);

  useEffect(() => {
    kickRef.current();
  }, [state]);

  const strokeFront = 3.4 * thick;
  const strokeBack = 2.4 * thick;

  return (
    <svg
      ref={svgRef}
      className={className}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-label={label ?? (state === 'done' ? '已得出答案' : '正在思考')}
      style={{ display: 'block', flexShrink: 0, overflow: 'visible' }}
    >
      {tile && (
        <>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: C.tileTop }} />
              <stop offset="1" style={{ stopColor: C.tileBottom }} />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="50" fill={`url(#${gradId})`} />
        </>
      )}
      <g transform={tile ? 'translate(50 50) scale(0.94) translate(-50 -50)' : undefined}>
        <path data-k="board" style={{ fill: C.board, stroke: C.boardEdge }} strokeOpacity={0.55} strokeWidth={0.6} />
        {DIRS.map((_, i) => {
          const color = i < 2 ? C.front : C.back;
          const w = i < 2 ? strokeFront : strokeBack;
          return (
            <g key={i}>
              {shadow && (
                <line data-k={`s${i}`} x1="50.6" y1="50.9" x2="50.6" y2="50.9" style={{ stroke: C.shadow }} strokeWidth={w} strokeLinecap="round" />
              )}
              <line data-k={`l${i}`} x1="50" y1="50" x2="50" y2="50" style={{ stroke: color }} strokeWidth={w} strokeLinecap="round" />
              <circle data-k={`d${i}`} cx="50" cy="50" r="0" style={{ fill: color }} />
            </g>
          );
        })}
        <circle data-k="ripple" fill="none" style={{ stroke: C.answer }} strokeWidth={1.2} strokeOpacity={0} r="0" />
        {shadow && <path data-k="arrowShadow" style={{ fill: C.shadow }} transform="translate(0.6 0.9)" />}
        <path data-k="arrow" style={{ fill: C.answer }} />
        <circle data-k="origin" cx="50" cy="50" r="4" style={{ fill: C.front, stroke: C.shadow }} strokeOpacity={0.2} strokeWidth={0.6} />
      </g>
    </svg>
  );
}
