/**
 * 看板数据层：优先用 client.ts 的实时数据；后端没连上（state 为空）时切到预览数据源，
 * 界面和交互完全一致，只是数据来自 fixtures。页面组件只认 useBoard()。
 */
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { ActivityItem, AppState, ChatResponse, GenerateResponse, PluginsPayload, Presence, ThinkMode } from '../../../shared/types';
import * as api from '../api/client';
import { LiveProvider, useLive } from '../api/client';
import { createPreviewStore } from './preview';
import { attachPhoneSync, liveServer, phoneStore, setLiveServer, subscribeLive } from './phone';
import { attachWatchApi } from './watchApi';
import { phoneChatStream, phoneGenerate } from './phoneAi';

export interface Board {
  /** true = 后端未连上，正在用预览数据 */
  preview: boolean;
  local?: boolean;
  /** 仅安卓 App：实时同步的服务地址与状态 */
  phone?: { server: string | null; live: boolean; disconnect(): void };
  importProviderData(id: string, data: Record<string, unknown>): Promise<void>;
  plugins: PluginsPayload | null;
  state: AppState | null;
  presence: Presence;
  connected: boolean;
  toasts: ActivityItem[];
  dismissToast(id: string): void;
  runAction(pluginId: string, action: string, params?: Record<string, unknown>): Promise<void>;
  setPreset(id: string): Promise<void>;
  setCards(cards: string[]): Promise<void>;
  setSchool(providerId: string): Promise<void>;
  /** 删除 AI 生成的插件：定义、数据、首页卡片一起删 */
  deletePlugin(pluginId: string): Promise<void>;
  resetDemo(): Promise<void>;
  aiChat(message: string, history: { role: string; content: string }[], mode?: ThinkMode): Promise<ChatResponse>;
  aiChatStream(
    message: string,
    history: { role: string; content: string }[],
    handlers: api.ChatStreamHandlers,
    mode?: ThinkMode,
  ): Promise<ChatResponse>;
  aiGenerate(prompt: string): Promise<GenerateResponse>;
  aiGenerateStream(prompt: string, handlers: api.GenerateStreamHandlers): Promise<GenerateResponse>;
  lanUrls(): Promise<string[]>;
}

const BoardContext = createContext<Board | null>(null);

export function BoardProvider({ children }: { children: ReactNode }) {
  if (phoneStore) return <PhoneBoard>{children}</PhoneBoard>;
  return (
    <LiveProvider>
      <BoardInner>{children}</BoardInner>
    </LiveProvider>
  );
}

/** 实时数据对应的看板动作（网页端和 App 实时同步共用） */
function liveBoard(live: api.LiveValue): Omit<Board, 'preview'> {
  return {
    importProviderData: async (id, data) => { await api.importProviderData(id, data); },
    plugins: live.plugins,
    state: live.state,
    presence: live.presence,
    connected: live.connected,
    toasts: live.toasts,
    dismissToast: live.dismissToast,
    runAction: async (p, a, params) => {
      await api.runAction(p, a, params);
    },
    setPreset: async (id) => {
      await api.setPreset(id);
    },
    setCards: async (cards) => {
      await api.setCards(cards);
    },
    setSchool: async (id) => {
      await api.setSchool(id);
    },
    deletePlugin: async (id) => {
      await api.deletePlugin(id);
    },
    resetDemo: async () => {
      await api.resetDemo();
    },
    aiChat: api.aiChat,
    aiChatStream: api.aiChatStream,
    aiGenerate: api.aiGenerate,
    aiGenerateStream: api.aiGenerateStream,
    lanUrls: api.getLanUrls,
  };
}

function BoardInner({ children }: { children: ReactNode }) {
  const live = useLive();
  const store = useMemo(() => createPreviewStore(api.DEVICE), []);
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const preview = live.state === null;

  const value = useMemo<Board>(() => {
    if (preview) {
      return {
        preview: true,
        importProviderData: async () => { throw new Error('预览模式无法导入真实数据'); },
        plugins: snap.plugins,
        state: snap.state,
        presence: snap.presence,
        connected: false,
        toasts: snap.toasts,
        dismissToast: store.dismissToast,
        runAction: async (p, a, params) => store.runAction(p, a, params),
        setPreset: async (id) => store.setPreset(id),
        setCards: async (cards) => store.setCards(cards),
        setSchool: async (id) => store.setSchool(id),
        deletePlugin: async (id) => store.deletePlugin(id),
        resetDemo: async () => store.reset(),
        aiChat: async () => ({ ok: false, reply: '', calls: [], error: '预览模式未连接后端，AI 对话不可用' }),
        aiChatStream: async () => ({ ok: false, reply: '', calls: [], error: '预览模式未连接后端，AI 对话不可用' }),
        aiGenerate: async () => ({ ok: false, error: '预览模式未连接后端，AI 生成不可用', attempts: 0 }),
        aiGenerateStream: async () => ({ ok: false, error: '预览模式未连接后端，AI 生成不可用', attempts: 0 }),
        lanUrls: async () => {
          throw new Error('预览模式未连接后端');
        },
      };
    }
    return { preview: false, ...liveBoard(live) };
  }, [preview, snap, live, store]);

  return <BoardContext.Provider value={value}>{children}</BoardContext.Provider>;
}

function PhoneBoard({ children }: { children: ReactNode }) {
  const store = phoneStore!;
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => {
    const stop = attachPhoneSync(store);
    const stopWatch = attachWatchApi(store);
    const refresh = () => {
      try { store.refresh(); } catch (error) { console.error(error); }
    };
    refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => {
      stop();
      stopWatch();
      window.clearInterval(timer);
    };
  }, [store]);

  const server = useSyncExternalStore(subscribeLive, liveServer);
  const ai = { getSnapshot: store.getSnapshot, runAction: store.runAction, installPlugin: store.installPlugin };
  const board: Board = {
    ...snap, preview: false, local: true, connected: false,
    dismissToast: store.dismissToast,
    runAction: async (id, action, params) => store.runAction(id, action, params),
    importProviderData: async (id, data) => store.importProviderData(id, data),
    setPreset: async (id) => store.setPreset(id),
    setCards: async (cards) => store.setCards(cards),
    setSchool: async (id) => store.setSchool(id),
    deletePlugin: async (id) => store.deletePlugin(id),
    resetDemo: async () => store.reset(),
    // 手机直连模型：Key 可以在设置里随时填，没填时这些函数会返回「还没有配置 AI」
    aiChat: (message, history, mode) => phoneChatStream(ai, message, history, {}, mode),
    aiChatStream: (message, history, handlers, mode) => phoneChatStream(ai, message, history, handlers, mode),
    aiGenerate: (prompt) => phoneGenerate(ai, prompt),
    aiGenerateStream: (prompt, handlers) => phoneGenerate(ai, prompt, handlers),
    lanUrls: async () => [],
    phone: { server, live: false, disconnect: () => setLiveServer(null) },
  };
  // 记过服务地址就连过去实时同步；连上之前（或连不上）先显示本机数据
  api.setApiBase(server ?? '');
  if (!server) return <BoardContext.Provider value={board}>{children}</BoardContext.Provider>;
  return (
    <LiveProvider key={server}>
      <PhoneLiveBoard offline={board}>{children}</PhoneLiveBoard>
    </LiveProvider>
  );
}

function PhoneLiveBoard({ offline, children }: { offline: Board; children: ReactNode }) {
  const live = useLive();
  const value: Board = live.state
    ? { preview: false, ...liveBoard(live), phone: { ...offline.phone!, live: true } }
    : offline;
  return <BoardContext.Provider value={value}>{children}</BoardContext.Provider>;
}

export function useBoard(): Board {
  const v = useContext(BoardContext);
  if (!v) throw new Error('useBoard 必须在 BoardProvider 内使用');
  return v;
}
