import type { Block } from '../../../../shared/types';
import { resolveText } from '../template';
import type { BlockProps } from './types';

type MetricBlock = Extract<Block, { type: 'metric' }>;

export default function Metric({ block, ctx }: BlockProps) {
  const b = block as MetricBlock;
  return (
    <div className="m3-metric">
      <div className="m3-metric-label">{resolveText(b.label, ctx)}</div>
      <div className="m3-metric-value">{resolveText(b.value, ctx)}</div>
      {b.sub ? <div className="m3-metric-sub">{resolveText(b.sub, ctx)}</div> : null}
    </div>
  );
}
