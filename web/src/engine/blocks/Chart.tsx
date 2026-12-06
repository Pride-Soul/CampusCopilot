import type { Block } from '../../../../shared/types';
import { resolveSource } from '../template';
import type { BlockProps } from './types';

type ChartBlock = Extract<Block, { type: 'chart' }>;

/** 纯 SVG 小图，不使用任何图表库（SPEC 5.5） */
export default function Chart({ block, ctx }: BlockProps) {
  const b = block as ChartBlock;
  const raw = resolveSource(b.source, ctx);
  const rows = Array.isArray(raw) ? raw.slice(-(b.limit ?? 7)) : [];
  if (!rows.length) return <div className="m3-list-empty">暂无数据</div>;

  const pts = rows.map((r) => {
    const o = r as Record<string, unknown>;
    return { x: String(o[b.xField] ?? ''), y: Number(o[b.yField]) || 0 };
  });
  const max = Math.max(1, ...pts.map((p) => p.y));
  const W = 280;
  const H = 112;
  const padX = 8;
  const top = 10;
  const plotH = H - top - 24;
  const step = (W - padX * 2) / pts.length;
  const cx = (i: number) => padX + step * (i + 0.5);
  const cy = (v: number) => top + plotH * (1 - v / max);
  const base = top + plotH;

  return (
    <svg className="m3-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={b.chartType === 'line' ? '折线图' : '柱状图'}>
      <line className="m3-chart-axis" x1={padX} y1={base} x2={W - padX} y2={base} />
      {b.chartType === 'line' ? (
        <>
          <polyline className="m3-chart-line" points={pts.map((p, i) => `${cx(i)},${cy(p.y)}`).join(' ')} />
          {pts.map((p, i) => (
            <circle key={i} className="m3-chart-dot" cx={cx(i)} cy={cy(p.y)} r={3} />
          ))}
        </>
      ) : (
        pts.map((p, i) => {
          const w = Math.max(6, step * 0.56);
          return <rect key={i} className="m3-chart-bar" x={cx(i) - w / 2} y={cy(p.y)} width={w} height={Math.max(2, base - cy(p.y))} rx={4} />;
        })
      )}
      {pts.map((p, i) => (
        <text key={i} className="m3-chart-label" x={cx(i)} y={H - 8} textAnchor="middle">
          {p.x.slice(0, 4)}
        </text>
      ))}
    </svg>
  );
}
