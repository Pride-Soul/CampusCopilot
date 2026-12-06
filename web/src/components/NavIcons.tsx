/**
 * Copilot 底栏图标：应用图标里的五根辐条 + 圆点 + 原点 + 琥珀箭头，静态，不带底板和菱形板。
 * 只有 Copilot 入口用它；今日生活 / 插件仍用 material-symbols。
 * 几何来自 ai/thinkingEngine 的 computeFrame，和 ThinkingMark 共用同一套坐标。
 * - filled=true（选中）：线条、圆点、箭头全部实心。
 * - filled=false（未选中）：线条、圆环、箭头轮廓描边。
 * 颜色：辐条和原点跟随 currentColor，箭头读 --md-tertiary（AI 强调色）。
 */
import type { ReactNode } from 'react';
import { computeFrame, type Pose } from '../ai/thinkingEngine';

export interface NavIconProps {
  /** 像素尺寸，默认 24。 */
  size?: number;
  /** 选中态实心，未选中描边。默认 false。 */
  filled?: boolean;
  className?: string;
  /** 无障碍名称；不传则按装饰性图标处理。 */
  label?: string;
}

const POSE: Pose = { angle: 0, board: 1, len: [1, 1, 1, 1, 1], arrow: 1, ripple: 0, origin: 1, scan: -1 };
const FRAME = computeFrame(POSE);
const ANSWER = 'var(--md-tertiary, #8A5A00)';
const BOX = 84; // 内容区边长（画布 100×100）
const OUTLINE = 5.5; // 未选中描边粗细（画布单位；100 单位 = 24px 时约 1.3px）
const SOLID = 6.5; // 选中线条粗细

type Pt = [number, number];

/** 箭头路径里的绝对坐标点：M/L 的点对，加上结尾弧线的终点。 */
function arrowPoints(): Pt[] {
  const pts: Pt[] = [];
  for (const m of FRAME.arrow.matchAll(/[ML](-?\d+\.?\d*) (-?\d+\.?\d*)/g)) pts.push([+m[1], +m[2]]);
  const arc = FRAME.arrow.match(/A[\d.]+ [\d.]+ [\d.]+ [\d.]+ [\d.]+ (-?\d+\.?\d*) (-?\d+\.?\d*)/);
  if (arc) pts.push([+arc[1], +arc[2]]);
  return pts;
}

/** 把辐条、圆点和箭头按包围盒等比缩放并居中到 100×100 画布。 */
const FIT = (() => {
  const pts = arrowPoints();
  FRAME.spokes.forEach((sp) => pts.push([sp.x - sp.r, sp.y - sp.r], [sp.x + sp.r, sp.y + sp.r]));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const s = BOX / Math.max(maxX - minX, maxY - minY);
  const tx = 50 - (s * (minX + maxX)) / 2;
  const ty = 50 - (s * (minY + maxY)) / 2;
  return { s, transform: `translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${s.toFixed(3)})` };
})();

function Svg({ size = 24, className, label, children }: NavIconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={className}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ display: 'block', flexShrink: 0 }}
    >
      <g transform={FIT.transform}>{children}</g>
    </svg>
  );
}

/** Copilot 入口的底栏图标。 */
export function CopilotIcon(props: NavIconProps) {
  const { filled = false } = props;
  const w = (filled ? SOLID : OUTLINE) / FIT.s;
  return (
    <Svg {...props}>
      {FRAME.spokes.map((sp, i) => {
        const dx = sp.x - 50;
        const dy = sp.y - 50;
        const len = Math.hypot(dx, dy);
        const k = filled ? 1 : (len - sp.r) / len; // 未选中时线条止于圆环边
        return (
          <g key={i}>
            <line x1={50} y1={50} x2={50 + dx * k} y2={50 + dy * k} stroke="currentColor" strokeWidth={w} strokeLinecap="round" />
            <circle
              cx={sp.x}
              cy={sp.y}
              r={sp.r}
              fill={filled ? 'currentColor' : 'none'}
              stroke={filled ? 'none' : 'currentColor'}
              strokeWidth={w}
            />
          </g>
        );
      })}
      <path d={FRAME.arrow} fill={filled ? ANSWER : 'none'} stroke={filled ? 'none' : ANSWER} strokeWidth={w} strokeLinejoin="round" />
      {filled && <circle cx={50} cy={50} r={4} fill="currentColor" />}
    </Svg>
  );
}
