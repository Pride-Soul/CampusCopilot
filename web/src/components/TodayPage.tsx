import { useEffect, useRef, useState } from 'react';
import { useBoard } from '../engine/board';
import { PluginRenderer } from '../engine/PluginRenderer';
import { DEVICE } from '../api/client';
import ErrorBoundary from './ErrorBoundary';
import { QuickActions, TodayStats } from './TodayOverview';
import WidgetGrid from './WidgetGrid';

/** 今日页：今日课程占整行 hero，其余小组件进网格（SPEC 11.5） */
export default function TodayPage() {
  const { state, plugins, runAction, setCards } = useBoard();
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
      <TodayStats />
      {/* 课程主卡 + 快捷操作：宽屏并排，手机上下排 */}
      <div className={hero ? 'm3-today-top' : 'm3-today-top is-solo'}>
        {hero ? (
          <ErrorBoundary fallback="插件加载失败">
            <PluginRenderer plugin={hero} variant="hero" onAction={act} />
          </ErrorBoundary>
        ) : null}
        <QuickActions wide={DEVICE === 'pc'} />
      </div>

      <WidgetGrid
        ids={rest}
        byId={byId}
        newIds={newIds}
        onAction={act}
        onReorder={(next) => {
          // 今日课程 hero 保持原位，其余位置按新顺序填回
          let i = 0;
          const merged = cards.map((id) => (id === heroId ? id : next[i++]));
          setErr('');
          void setCards(merged).catch((e: unknown) => setErr(e instanceof Error ? e.message : '保存布局失败'));
        }}
      />
      {!cards.length ? (
        <section className="m3-empty-cta" aria-label="添加小组件">
          <span className="m3-empty-cta-icon" aria-hidden="true">
            <span className="material-symbols-rounded">extension</span>
          </span>
          <div className="m3-empty-cta-text">
            <div className="m3-empty-cta-title">还没有小组件</div>
            <div className="m3-empty-cta-sub">去插件页挑几个，或者让 Copilot 帮你做一个</div>
          </div>
          <button type="button" className="m3-btn-filled" onClick={() => { window.location.hash = 'plugins'; }}>
            去添加
          </button>
        </section>
      ) : null}
    </div>
  );
}
