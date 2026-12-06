/**
 * 页面外壳：手机底部导航栏 / 宽屏左侧导航轨，切换页面只改 hash（SPEC 11.1、11.5）。
 * - 三个入口都用 material-symbols-rounded：今日生活 today、Copilot hub（放射向量）、插件 extension。
 * - 选中态过渡：胶囊底色 200ms、图标 FILL 轴 200ms、缩放走 --md-spring（样式在 m3-theme.css）。
 * - device / page 不传时按 SPEC 11.1 自行判定，骨架未落地时也能单独使用。
 * - 传入 onOpenAccount 时，宽屏导航轨底部多一个「账号与设置」入口（不属于三个页面，只开面板）。
 */
import { useEffect, useState, type ReactNode } from 'react';

export type Page = 'today' | 'copilot' | 'plugins';
export type NavDevice = 'pc' | 'mobile' | 'watch';

interface NavEntry {
  id: Page;
  label: string;
  /** Material Symbols 图标名 */
  icon: string;
}

const ENTRIES: NavEntry[] = [
  { id: 'today', label: '今日生活', icon: 'today' },
  { id: 'copilot', label: 'Copilot', icon: 'hub' },
  { id: 'plugins', label: '插件', icon: 'extension' },
];

export function readPage(): Page {
  const hash = window.location.hash.replace(/^#/, '');
  return ENTRIES.some((e) => e.id === hash) ? (hash as Page) : 'today';
}

export function readDevice(): NavDevice {
  const view = new URLSearchParams(window.location.search).get('view');
  if (view === 'watch') return 'watch';
  if (view === 'mobile' || window.innerWidth < 768) return 'mobile';
  return 'pc';
}

export interface AppShellProps {
  /** 不传时按 SPEC 11.1 自行判定；App.tsx 接入后传 client.ts 的 DEVICE */
  device?: NavDevice;
  /** 不传时读 URL hash */
  page?: Page;
  /** 不传时直接改 hash */
  onNavigate?: (page: Page) => void;
  /** 传入时在宽屏导航轨底部显示「账号与设置」入口（手机端仍用页头头像） */
  onOpenAccount?(): void;
  children?: ReactNode;
}

export default function AppShell({ device, page, onNavigate, onOpenAccount, children }: AppShellProps) {
  const [selfPage, setSelfPage] = useState<Page>(() => readPage());
  const [selfDevice, setSelfDevice] = useState<NavDevice>(() => readDevice());

  useEffect(() => {
    const sync = () => setSelfPage(readPage());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(() => {
    if (device) return;
    const sync = () => setSelfDevice(readDevice());
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, [device]);

  const current = page ?? selfPage;
  const mode = device ?? selfDevice;

  const go = (next: Page) => {
    if (onNavigate) onNavigate(next);
    else window.location.hash = next;
  };

  // 手表端只渲染 WatchView，外壳不参与
  if (mode === 'watch') return <>{children}</>;

  const nav = (
    <nav className={mode === 'mobile' ? 'm3-navbar' : 'm3-navrail'} aria-label="主导航">
      {mode !== 'mobile' && (
        <img className="m3-app-mark" src="/icon-192.png" width={40} height={40} alt="LifeOS" />
      )}
      {ENTRIES.map((entry) => {
        const selected = entry.id === current;
        return (
          <button
            key={entry.id}
            type="button"
            className="m3-nav-item"
            aria-selected={selected}
            aria-label={entry.label}
            onClick={() => go(entry.id)}
          >
            <span className="m3-nav-icon">
              <span className="material-symbols-rounded" aria-hidden="true">
                {entry.icon}
              </span>
            </span>
            <span className="m3-nav-label">{entry.label}</span>
          </button>
        );
      })}
      {mode !== 'mobile' && onOpenAccount ? (
        <button type="button" className="m3-nav-item m3-nav-account" onClick={onOpenAccount} aria-label="账号与设置">
          <span className="m3-nav-icon">
            <span className="material-symbols-rounded" aria-hidden="true">
              manage_accounts
            </span>
          </span>
          <span className="m3-nav-label">账号与设置</span>
        </button>
      ) : null}
    </nav>
  );

  return (
    <div className={mode === 'mobile' ? 'm3-shell-mobile' : 'm3-shell-pc'}>
      {mode === 'mobile' ? null : nav}
      <div className="m3-shell-main">{children}</div>
      {mode === 'mobile' ? nav : null}
    </div>
  );
}
