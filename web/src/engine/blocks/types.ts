import type { Block } from '../../../../shared/types';

export interface BlockProps {
  block: Block;
  ctx: Record<string, unknown>;
  onAction: (action: string, params?: Record<string, unknown>) => void;
}
