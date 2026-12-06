/**
 * 看板数据层：优先用 client.ts 的实时数据；后端没连上（state 为空）时切到预览数据源，
 * 界面和交互完全一致，只是数据来自 fixtures。页面组件只认 useBoard()。
 */
import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { ActivityItem, AppState, ChatResponse, GenerateResponse, PluginsPayload, Presence, ThinkMode } from '../../../shared/types';
import * as api from '../api/client';
import { LiveProvider, useLive } from '../api/client';
import { createPreviewStore } from './preview';

export interface Board {
  /** true = 后端未连上，正在用预览数据 */
  preview: boolean;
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
  return (
    <LiveProvider>
      <BoardInner>{children}</BoardInner>
    </LiveProvider>
  );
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
    return {
      preview: false,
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
      resetDemo: async () => {
        await api.resetDemo();
      },
      aiChat: api.aiChat,
      aiChatStream: api.aiChatStream,
      aiGenerate: api.aiGenerate,
      aiGenerateStream: api.aiGenerateStream,
      lanUrls: api.getLanUrls,
    };
  }, [preview, snap, live, store]);

  return <BoardContext.Provider value={value}>{children}</BoardContext.Provider>;
}

export function useBoard(): Board {
  const v = useContext(BoardContext);
  if (!v) throw new Error('useBoard 必须在 BoardProvider 内使用');
  return v;
}
