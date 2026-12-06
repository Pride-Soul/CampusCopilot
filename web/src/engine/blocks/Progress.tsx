import type { Block } from '../../../../shared/types';
import { resolveText, resolveValue } from '../template';
import type { BlockProps } from './types';

type ProgressBlock = Extract<Block, { type: 'progress' }>;

export default function Progress({ block, ctx }: BlockProps) {
  const b = block as ProgressBlock;
  const current = Number(resolveValue(b.current, ctx)) || 0;
  const max = Number(resolveValue(b.max, ctx)) || 1;
  const pct = Math.max(0, Math.min(100, Math.round((current / max) * 100)));
  return (
    <div className="m3-progress-row">
      <div className="m3-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="m3-progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="m3-progress-pct">{pct}%</span>
      {b.label ? <span className="m3-progress-label">{resolveText(b.label, ctx)}</span> : null}
    </div>
  );
}
