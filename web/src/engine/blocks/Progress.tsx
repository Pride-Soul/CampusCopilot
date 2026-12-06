import type { Block } from '../../../../shared/types';
import { resolveText, resolveValue } from '../template';
import type { BlockProps } from './types';

type ProgressBlock = Extract<Block, { type: 'progress' }>;

/** 环形进度：M3 圆形指示器样式，指示弧与轨道之间留缝 */
function Ring({ pct, label }: { pct: number; label: string }) {
  const r = 40;
  const c = 2 * Math.PI * r;
  const arc = (pct / 100) * c;
  // 指示弧两端各让出一点缝，满格或空格时不留
  const gap = pct > 0 && pct < 100 ? 10 : 0;
  const track = Math.max(0, c - arc - gap * 2);
  return (
    <div className="m3-ring" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label || undefined}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {track > 0 ? (
          <circle
            className="m3-ring-track"
            cx="50"
            cy="50"
            r={r}
            strokeDasharray={`${track} ${c}`}
            transform={`rotate(${-90 + ((arc + gap) / c) * 360} 50 50)`}
          />
        ) : null}
        {arc > 0 ? <circle className="m3-ring-fill" cx="50" cy="50" r={r} strokeDasharray={`${arc} ${c}`} transform="rotate(-90 50 50)" /> : null}
      </svg>
      <span className="m3-ring-pct">{pct}%</span>
    </div>
  );
}

export default function Progress({ block, ctx }: BlockProps) {
  const b = block as ProgressBlock;
  const current = Number(resolveValue(b.current, ctx)) || 0;
  const max = Number(resolveValue(b.max, ctx)) || 1;
  const pct = Math.max(0, Math.min(100, Math.round((current / max) * 100)));
  const label = b.label ? resolveText(b.label, ctx) : '';
  if (b.display === 'ring') return <Ring pct={pct} label={label} />;
  return (
    <div className="m3-progress-row">
      <div className="m3-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="m3-progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="m3-progress-pct">{pct}%</span>
      {label ? <span className="m3-progress-label">{label}</span> : null}
    </div>
  );
}
