import type { Block } from '../../../../shared/types';
import { resolveSource } from '../template';
import type { BlockProps } from './types';

type ListBlock = Extract<Block, { type: 'list' }>;

export default function List({ block, ctx, onAction }: BlockProps) {
  const b = block as ListBlock;
  const raw = resolveSource(b.source, ctx);
  const all = Array.isArray(raw) ? raw : [];
  const items = (b.reverse ? [...all].reverse() : all).slice(0, b.limit ?? 5);
  if (!items.length) return <div className="m3-list-empty">{b.emptyText ?? '暂无内容'}</div>;

  return (
    <ul className="m3-list">
      {items.map((item, i) => {
        const obj = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : null;
        const title = obj ? String(obj[b.titleField ?? 'title'] ?? '—') : String(item);
        const sub = obj && b.subField ? obj[b.subField] : undefined;
        const badge = obj && b.badgeField ? obj[b.badgeField] : undefined;
        const done = obj && b.doneField ? Boolean(obj[b.doneField]) : false;
        const id = obj ? obj.id : undefined;
        const body = (
          <>
            {b.doneField ? (
              <span className="material-symbols-rounded m3-list-check" aria-hidden="true">
                {done ? 'check_circle' : 'radio_button_unchecked'}
              </span>
            ) : null}
            <span className="m3-list-main">
              <span className="m3-list-title">{title}</span>
              {sub !== undefined && sub !== null ? <span className="m3-list-sub">{String(sub)}</span> : null}
            </span>
            {badge !== undefined && badge !== null ? <span className="m3-chip">{String(badge)}</span> : null}
            {b.itemAction && !b.doneField ? (
              <span className="material-symbols-rounded m3-list-chevron" aria-hidden="true">
                chevron_right
              </span>
            ) : null}
          </>
        );
        return (
          <li key={String(id ?? i)} className={done ? 'm3-list-row is-done' : 'm3-list-row'}>
            {b.itemAction ? (
              <button type="button" className="m3-list-hit" onClick={() => onAction(b.itemAction!, { id })}>
                {body}
              </button>
            ) : (
              <div className="m3-list-hit">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
