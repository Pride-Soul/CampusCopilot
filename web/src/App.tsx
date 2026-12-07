import { Suspense, lazy, useEffect, useState, type ComponentType } from 'react';
import { DEVICE } from './api/client';
import { BoardProvider } from './engine/board';
import AppShell, { readPage, type Page } from './components/AppShell';
import ErrorBoundary from './components/ErrorBoundary';
import LoadingMark from './components/LoadingMark';
import PageHeader from './components/PageHeader';
import TodayPage from './components/TodayPage';
import PluginsPage from './components/PluginsPage';
import AccountSheet from './components/AccountSheet';
import InstallPrompt from './components/InstallPrompt';
import { ANDROID_LOCAL } from './engine/phone';
import { useBoard } from './engine/board';
import { usePhoneAiConfig } from './engine/aiKey';
import NotificationBridge from './components/NotificationBridge';
import ToastHost from './components/ToastHost';
import WatchFallback from './components/WatchFallback';
import { AskBarFallback, CopilotFallback, PluginGeneratorFallback, SyncModalFallback } from './components/Fallbacks';

// D 的组件存在就用真的，不存在就用 B 目录里的兜底实现（props 与 SPEC 11.4 一致）
const mods = import.meta.glob([
  './devices/WatchView.tsx',
  './devices/MobileSyncModal.tsx',
  './ai/CopilotPanel.tsx',
  './ai/PluginGenerator.tsx',
  './ai/AskBar.tsx',
]);

function pick<P>(path: string, Fallback: ComponentType<P>): ComponentType<P> {
  const loader = mods[path];
  return loader ? lazy(loader as () => Promise<{ default: ComponentType<P> }>) : Fallback;
}

const WatchView = pick<{ mode: 'full' | 'mini' }>('./devices/WatchView.tsx', WatchFallback);
const MobileSyncModal = pick<{ open: boolean; onClose(): void }>('./devices/MobileSyncModal.tsx', SyncModalFallback);
const CopilotPanel = pick<{ layout: 'side' | 'page'; initialText?: string }>('./ai/CopilotPanel.tsx', CopilotFallback);
const PluginGenerator = pick<{ onCreated(pluginId: string): void }>('./ai/PluginGenerator.tsx', PluginGeneratorFallback);
const AskBar = pick<{ onSubmit(text: string): void }>('./ai/AskBar.tsx', AskBarFallback);

function Screens() {
  const [page, setPage] = useState<Page>(() => readPage());
  const [accountOpen, setAccountOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [askText, setAskText] = useState('');
  // App 只在用本机数据时隐藏造插件；实时同步时走电脑端服务，功能和网页端一致
  const { local } = useBoard();
  // 手机单机模式：手动填了 Key 或打包内置了 AI，才显示造插件
  const phoneAi = usePhoneAiConfig();

  useEffect(() => {
    const sync = () => setPage(readPage());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  if (DEVICE === 'watch') {
    return (
      <ErrorBoundary fallback="手表端暂不可用">
        <Suspense fallback={<LoadingMark />}>
          <WatchView mode="full" />
        </Suspense>
      </ErrorBoundary>
    );
  }

  const wide = DEVICE === 'pc';
  const copilotPage = (
    <ErrorBoundary fallback="Copilot 暂不可用">
      <Suspense fallback={<LoadingMark />}>
        <CopilotPanel layout="page" initialText={askText} />
      </Suspense>
    </ErrorBoundary>
  );
  const copilotSide = (
    <ErrorBoundary fallback="Copilot 暂不可用">
      <Suspense fallback={<LoadingMark />}>
        <CopilotPanel layout="side" initialText={askText} />
      </Suspense>
    </ErrorBoundary>
  );

  const body =
    page === 'copilot' ? (
      copilotPage
    ) : page === 'plugins' ? (
      <PluginsPage
        generator={(!local || phoneAi) && (
          <ErrorBoundary fallback="造插件暂不可用">
            <Suspense fallback={<LoadingMark />}>
              <PluginGenerator onCreated={() => { window.location.hash = 'today'; }} />
            </Suspense>
          </ErrorBoundary>
        )}
      />
    ) : (
      <>
        <TodayPage />
        {!wide ? (
          <AskBar
            onSubmit={(text) => {
              setAskText(text);
              window.location.hash = 'copilot';
            }}
          />
        ) : null}
      </>
    );

  return (
    <AppShell device={DEVICE} page={page} onOpenAccount={() => setAccountOpen(true)}>
      <div className={wide ? 'm3-workspace' : undefined}>
        <div className="m3-workspace-main">
          {page === 'copilot' ? null : (
            <PageHeader
              title={page === 'plugins' ? '插件' : undefined}
              onOpenAccount={() => setAccountOpen(true)}
              onOpenSync={wide ? () => setSyncOpen(true) : undefined}
            />
          )}
          {page === 'today' && !ANDROID_LOCAL ? <InstallPrompt /> : null}
          {body}
        </div>
        {/* 宽屏常驻右侧面板；进 #copilot 时主区已经是 Copilot 页，面板不再重复渲染 */}
        {wide && page !== 'copilot' ? <aside className="m3-side-panel">{copilotSide}</aside> : null}
      </div>

      <ToastHost />
      <NotificationBridge />
      <AccountSheet
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        onOpenSync={() => {
          setAccountOpen(false);
          setSyncOpen(true);
        }}
      />
      <Suspense fallback={null}>
        <MobileSyncModal open={syncOpen} onClose={() => setSyncOpen(false)} />
      </Suspense>
    </AppShell>
  );
}

export default function App() {
  return (
    <BoardProvider>
      <Screens />
    </BoardProvider>
  );
}
