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

const plugins: PluginsPayload = {
  plugins: definitions.filter(def => def.type === 'plugin'),
  providers: definitions.filter(def => def.type === 'provider'),
  presets,
  errors: [],
};

function initialState(): AppState {
  const preset = presets.find(item => item.id === 'hzau-student');
  return {
    data: Object.fromEntries(definitions.map(def => [def.id, phoneInitialData(def)])),
    layout: { presetId: preset?.id ?? null, cards: preset?.plugins ?? [], bindings: { campus: 'hzau-core' } },
    version: Date.now(),
    activity: [],
  };
}

export const phoneStore = ANDROID_LOCAL ? createPreviewStore('mobile', { plugins, initialState }) : undefined;

declare global {
  interface Window {
    CampusPhoneSync?: {
      send(id: string, body: string): void;
      finish(message: string): void;
    };
    CampusPhoneShell?: {
      openDataSync(): void;
    };
  }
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
      window.CampusPhoneSync?.finish(message.conflicts.length
        ? `其他数据已同步。以下插件两端都有改动，各自保留：${message.conflicts.join('、')}`
        : '手机数据已同步');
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
