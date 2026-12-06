import { useEffect, useState } from 'react';
import type { Block } from '../../../../shared/types';
import { resolveText, resolveValue } from '../template';
import type { BlockProps } from './types';

type CountdownBlock = Extract<Block, { type: 'countdown' }>;

function format(totalSeconds: number): string {
  const s = Math.max(0, totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

export default function Countdown({ block, ctx }: BlockProps) {
  const b = block as CountdownBlock;
  const minutes = Number(resolveValue(b.minutes, ctx));
  const total = Number.isFinite(minutes) ? Math.max(0, Math.round(minutes * 60)) : 0;
  const startedAt = Number(resolveValue(b.startedAt, ctx)) || 0;
  const rawRunning = resolveValue(b.running, ctx);
  const running = rawRunning === true || rawRunning === 'true';

  const remaining = () => {
    if (!running) return startedAt > 0 ? 0 : total;
    if (!startedAt) return total;
    return Math.max(0, total - Math.floor((Date.now() - startedAt) / 1000));
  };

  const [left, setLeft] = useState(remaining);

  useEffect(() => {
    setLeft(remaining());
    if (!running) return;
    const timer = window.setInterval(() => setLeft(remaining()), 500);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total, startedAt, running]);

  const done = running && left === 0;
  const stateText = done
    ? (b.doneText ?? '时间到')
    : running
      ? '专注中'
      : startedAt > 0
        ? '本段已结束'
        : '待开始';

  return (
    <div className="m3-countdown" data-running={running ? 'true' : 'false'}>
      {b.label ? <div className="m3-countdown-label">{resolveText(b.label, ctx)}</div> : null}
      <div className={done ? 'm3-countdown-value is-done' : 'm3-countdown-value'}>{format(left)}</div>
      <div className="m3-countdown-sub">{stateText}</div>
    </div>
  );
}
