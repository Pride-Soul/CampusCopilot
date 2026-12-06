import { useEffect, useRef, useState } from 'react';
import { useBoard } from '../engine/board';
import { PluginRenderer } from '../engine/PluginRenderer';
import ErrorBoundary from './ErrorBoundary';

const SIZES = ['1x1', '2x1', '2x2'];

/** 今日页：今日课程占整行 hero，其余小组件进网格（SPEC 11.5） */
export default function TodayPage() {
  const { state, plugins, runAction } = useBoard();
  const cards = state?.layout.cards ?? [];
  const prev = useRef<string[] | null>(null);
  const [newIds, setNewIds] = useState<string[]>([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (prev.current) setNewIds(cards.filter((id) => !prev.current!.includes(id)));
    prev.current = cards;
  }, [cards]);

  const byId = (id: string) => plugins?.plugins.find((p) => p.id === id);
  const heroId = cards.includes('campus-schedule') ? 'campus-schedule' : null;
  const rest = cards.filter((id) => id !== heroId);
  const act = (pluginId: string, action: string, params?: Record<string, unknown>) => {
    setErr('');
    void runAction(pluginId, action, params).catch((e: unknown) => {
      setErr(e instanceof Error ? e.message : '操作失败');
    });
  };

  if (!state) return null;
  const hero = heroId ? byId(heroId) : undefined;

  return (
    <div className="m3-page">
      {err ? <div className="m3-inline-error">{err}</div> : null}
      {hero ? (
        <ErrorBoundary fallback="插件加载失败">
          <PluginRenderer plugin={hero} variant="hero" onAction={act} />
        </ErrorBoundary>
      ) : null}

      <div className="m3-section-head">
        <h2 className="m3-section-title">小组件</h2>
        <button type="button" className="m3-link-btn" onClick={() => { window.location.hash = 'plugins'; }}>
          添加
        </button>
      </div>

      <div className="m3-grid">
        {rest.map((id) => {
          const plugin = byId(id);
          if (!plugin) return null;
          const raw = plugin.views?.card?.size ?? '2x1';
          const size = SIZES.includes(raw) ? raw : '2x1';
          return (
            <div key={id} className={`m3-cell size-${size}`}>
              <ErrorBoundary fallback="插件加载失败">
                <PluginRenderer plugin={plugin} isNew={newIds.includes(id)} onAction={act} />
              </ErrorBoundary>
            </div>
          );
        })}
      </div>
      {!cards.length ? <div className="m3-empty">还没有小组件，去「插件」页添加</div> : null}
    </div>
  );
}
