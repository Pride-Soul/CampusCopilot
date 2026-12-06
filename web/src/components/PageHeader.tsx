import { useRef } from 'react';
import { useBoard } from '../engine/board';

export interface PageHeaderProps {
  /** 不传时取 campus.dateLabel */
  title?: string;
  /** 不传时取 campus.weekLabel + 学校名 */
  subtitle?: string;
  onOpenAccount(): void;
  /** 传入时显示「手机扫码」入口 */
  onOpenSync?(): void;
}

export default function PageHeader({ title, subtitle, onOpenAccount, onOpenSync }: PageHeaderProps) {
  const { state, plugins, connected, presence, preview, resetDemo } = useBoard();
  const timer = useRef<number | null>(null);
  const campusId = state?.layout.bindings.campus;
  const campus = campusId ? state?.data[campusId] : undefined;
  const school = plugins?.providers.find((p) => p.id === campusId)?.name;

  const headTitle = title ?? (campus?.dateLabel as string | undefined) ?? '今日生活';
  const headSub = subtitle ?? (campus ? [campus.weekLabel, school].filter(Boolean).join(' · ') : undefined);
  const chipText = preview ? '预览模式 · 未连接后端' : connected ? `已同步 · ${presence.total}` : '离线 · 已缓存';

  // 隐藏的重置入口：长按标题 2 秒
  const down = () => {
    timer.current = window.setTimeout(() => {
      void resetDemo().catch(() => {});
    }, 2000);
  };
  const up = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };

  return (
    <header className="m3-header">
      <div className="m3-header-main" onPointerDown={down} onPointerUp={up} onPointerLeave={up}>
        <h1 className="m3-page-title">{headTitle}</h1>
        {headSub ? <p className="m3-page-sub">{headSub}</p> : null}
      </div>
      <div className="m3-header-actions">
        <span className="m3-sync-chip">
          <span className={connected ? 'm3-sync-dot' : 'm3-sync-dot is-off'} />
          {chipText}
        </span>
        {onOpenSync ? (
          <button type="button" className="m3-icon-btn" onClick={onOpenSync} aria-label="手机扫码">
            <span className="material-symbols-rounded">qr_code_2</span>
          </button>
        ) : null}
        <button type="button" className="m3-avatar-btn" onClick={onOpenAccount} aria-label="账号与设置">
          <span className="material-symbols-rounded">person</span>
        </button>
      </div>
    </header>
  );
}
