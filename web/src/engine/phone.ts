import type { AppState, PluginDef, PluginsPayload, Preset } from '../../../shared/types';
import { phoneInitialData, type PhoneSyncResult } from '../../../shared/phoneSync';
import { createPreviewStore } from './preview';

export const ANDROID_LOCAL = location.origin === 'https://appassets.androidplatform.net' &&
  navigator.userAgent.includes('CampusCopilotPhone/');

const definitions = Object.values(import.meta.glob<PluginDef>(
  '../../../plugins/*.{plugin,provider}.json', { eager: true, import: 'default' },
));
const presets = Object.values(import.meta.glob<Preset>(
  '../../../presets/*.json', { eager: true, import: 'default' },
));

/** 手机本地用 AI 造的插件：定义存在本机，启动时和内置插件一起加载 */
const GENERATED_KEY = 'campuscopilot.phone.generated';
function loadGenerated(): PluginDef[] {
  try {
    const saved = JSON.parse(localStorage.getItem(GENERATED_KEY) || '[]');
    return Array.isArray(saved) ? saved.filter((def) => def?.type === 'plugin' && typeof def.id === 'string') : [];
  } catch {
    return [];
  }
}
const generated = ANDROID_LOCAL ? loadGenerated() : [];

const plugins: PluginsPayload = {
  plugins: [...definitions.filter(def => def.type === 'plugin'), ...generated],
  providers: definitions.filter(def => def.type === 'provider'),
  presets,
  errors: [],
};

function initialState(): AppState {
  const preset = presets.find(item => item.id === 'hzau-student');
  return {
    data: Object.fromEntries([...definitions, ...generated].map(def => [def.id, phoneInitialData(def)])),
    layout: { presetId: preset?.id ?? null, cards: preset?.plugins ?? [], bindings: { campus: 'hzau-core' } },
    version: Date.now(),
    activity: [],
  };
}

export const phoneStore = ANDROID_LOCAL ? createPreviewStore('mobile', {
  plugins,
  initialState,
  savePlugins(defs) {
    localStorage.setItem(GENERATED_KEY, JSON.stringify(defs.filter((def) => def.author === 'ai')));
  },
}) : undefined;

declare global {
  interface Window {
    CampusPhoneSync?: {
      send(id: string, body: string): void;
      finish(message: string): void;
    };
    CampusPhoneShell?: {
      openDataSync(): void;
      scanDataSync(): void;
      /** 手表直连手机：有手表在监听推送时为 true */
      watchListening?(): boolean;
      watchEvent?(event: string, data: string): void;
      /** 实时同步的电脑地址变化（空串 = 用本机数据） */
      liveChanged?(server: string): void;
    };
  }
}

/** 实时同步的服务地址：手动「数据同步」成功后记下，之后 App 直接连这台服务实时收发；断开后回到本机数据 */
const LIVE_KEY = 'campuscopilot.phone.live';
const liveSubs = new Set<() => void>();
let live: string | null = (() => {
  try {
    return localStorage.getItem(LIVE_KEY);
  } catch {
    return null;
  }
})();

export const liveServer = () => live;
export function subscribeLive(fn: () => void): () => void {
  liveSubs.add(fn);
  return () => liveSubs.delete(fn);
}
export function setLiveServer(server: string | null): void {
  live = server;
  try {
    if (server) localStorage.setItem(LIVE_KEY, server);
    else localStorage.removeItem(LIVE_KEY);
  } catch {
    /* 存不下就只在本次运行生效 */
  }
  liveSubs.forEach((fn) => fn());
}

export function attachPhoneSync(store: NonNullable<typeof phoneStore>): () => void {
  let pending: { id: string; server: string; request: ReturnType<typeof store.syncRequest> } | undefined;
  const start = (event: Event) => {
    if (pending) return;
    const server = (event as CustomEvent<string>).detail;
    try {
      store.refresh();
      const request = store.syncRequest(server);
      pending = { id: crypto.randomUUID(), server, request };
      window.CampusPhoneSync?.send(pending.id, JSON.stringify(request));
    } catch (error) {
      pending = undefined;
      window.CampusPhoneSync?.finish(error instanceof Error ? error.message : '同步失败');
    }
  };
  const receive = (event: Event) => {
    const message = (event as CustomEvent<PhoneSyncResult & { id: string; ok: boolean; error?: string }>).detail;
    if (!pending || message?.id !== pending.id) return;
    const { server, request } = pending;
    pending = undefined;
    try {
      if (!message.ok) throw new Error(message.error || '同步失败');
      store.applySync(server, request, message);
      setLiveServer(server);
      window.CampusPhoneSync?.finish(message.conflicts.length
        ? `其他数据已同步。以下插件两端都有改动，各自保留：${message.conflicts.join('、')}`
        : '手机数据已同步，已开启实时同步');
    } catch (error) {
      window.CampusPhoneSync?.finish(error instanceof Error ? error.message : '同步失败');
    }
  };
  const cancel = () => { pending = undefined; };
  window.addEventListener('campuscopilot-sync-timeout', cancel);
  window.addEventListener('campuscopilot-sync-request', start);
  window.addEventListener('campuscopilot-sync-result', receive);
  return () => {
    window.removeEventListener('campuscopilot-sync-timeout', cancel);
    window.removeEventListener('campuscopilot-sync-request', start);
    window.removeEventListener('campuscopilot-sync-result', receive);
  };
}
