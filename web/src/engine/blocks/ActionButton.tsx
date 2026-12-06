import type { Block } from '../../../../shared/types';
import { resolveText } from '../template';
import type { BlockProps } from './types';

type ActionButtonBlock = Extract<Block, { type: 'action_button' }>;

export default function ActionButton({ block, ctx, onAction }: BlockProps) {
  const b = block as ActionButtonBlock;
  return (
    <button
      type="button"
      className={b.variant === 'tonal' ? 'm3-btn-tonal' : 'm3-btn-filled'}
      onClick={() => onAction(b.action, b.params)}
    >
      {resolveText(b.label, ctx)}
    </button>
  );
}
