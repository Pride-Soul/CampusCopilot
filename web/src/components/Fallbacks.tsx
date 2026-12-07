/**
 * D 的 4 个 AI / 设备组件的兜底实现，props 与 SPEC 11.4 一致：
 * CopilotPanel / PluginGenerator / AskBar / MobileSyncModal。
 * web/src/ai、web/src/devices 里的真实组件落地后，App.tsx 会自动改用它们。
 */
import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { AiCallResult, GenerateResponse, ThinkMode } from '../../../shared/types';
import ThinkingMark from '../ai/ThinkingMark';
import { useBoard } from '../engine/board';
import { apiUrl } from '../api/client';
import { MODES, ModeSwitch, ThinkingBubble, TypeText, useThinkMode } from './CopilotFx';
import { AiSettingsDialog } from './AiSettings';

interface Msg {
  id: number;
  /** 跨端同步用的稳定标识 */
  uid: string;
  /** 消息产生时间，服务端按它排序 */
  at: number;
  role: 'user' | 'ai';
  text: string;
  calls?: AiCallResult[];
  /** 这条回复用的思考模式与耗时 */
  mode?: ThinkMode;
  ms?: number;
  /** 还在打字（流式中，或流完但打字机还没追上） */
  fresh?: boolean;
  /** 后端还在推送 */
  streaming?: boolean;
  error?: boolean;
}

const SUGGESTIONS = ['我明天几点上课？', '记一笔食堂午饭 15 元', '加一条待办：周五交实验报告'];
/** 空对话时的引导卡：图标 + 一句话，点了直接发 */
const STARTERS: { icon: string; text: string; hint: string }[] = [
  { icon: 'event', text: '我明天几点上课？', hint: '查课表' },
  { icon: 'payments', text: '记一笔食堂午饭 15 元', hint: '记账' },
  { icon: 'checklist', text: '加一条待办：周五交实验报告', hint: '待办' },
  { icon: 'widgets', text: '帮我做一个番茄钟插件', hint: '造插件' },
];
const STEPS = ['正在理解需求…', '正在编写插件 JSON…', '正在校验并试运行…'];

let nextMsgId = 1;

/** 对话历史存在浏览器本地，刷新、切页、重开应用后还能接着聊 */
const HISTORY_KEY = 'lifeos.copilot.history.v1';
/** 最多保留最近 60 条，避免本地存储无限膨胀 */
const MAX_HISTORY = 60;

function loadHistory(): Msg[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as Msg[];
    if (!Array.isArray(list)) return [];
    const msgs = list
      .filter((m) => m && (m.role === 'user' || m.role === 'ai') && typeof m.text === 'string' && typeof m.id === 'number')
      .slice(-MAX_HISTORY)
      .map((m) => ({
        ...m,
        uid: typeof m.uid === 'string' && m.uid ? m.uid : newUid(),
        at: typeof m.at === 'number' && Number.isFinite(m.at) ? m.at : Date.now(),
        fresh: false,
        streaming: false,
      }));
    for (const m of msgs) nextMsgId = Math.max(nextMsgId, m.id + 1);
    return msgs;
  } catch {
    return [];
  }
}

function saveHistory(list: Msg[]) {
  try {
    const keep = list.filter((m) => !m.streaming && m.text.trim()).slice(-MAX_HISTORY);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(keep));
  } catch {
    /* 隐私模式或存储已满时静默失败，不影响对话 */
  }
}

/** 是否已经完成过一次服务端同步，用于迁移旧本地历史、避免清空后又被旧设备传回 */
const SYNC_KEY = 'lifeos.copilot.synced.v1';
/** 轮询间隔 */
const SYNC_MS = 4000;

interface SyncedMsg {
  uid: string;
  role: 'user' | 'ai';
  text: string;
  at: number;
  calls?: AiCallResult[];
  mode?: ThinkMode;
  ms?: number;
  error?: boolean;
}

function newUid(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function hasSynced(): boolean {
  try {
    return localStorage.getItem(SYNC_KEY) === '1';
  } catch {
    return false;
  }
}

function markSynced(): void {
  try {
    localStorage.setItem(SYNC_KEY, '1');
  } catch {
    /* 本地存储不可用时忽略 */
  }
}

function toSynced(m: Msg): SyncedMsg {
  return {
    uid: m.uid,
    role: m.role,
    text: m.text,
    at: m.at,
    calls: m.calls,
    mode: m.mode,
    ms: m.ms,
    error: m.error,
  };
}

/** 拉取服务端共享历史；后端不可用时返回 null，继续用本地缓存 */
async function pullHistory(): Promise<SyncedMsg[] | null> {
  try {
    const r = await fetch(apiUrl('/api/ai/history'));
    if (!r.ok) return null;
    const j = (await r.json()) as { ok?: boolean; messages?: SyncedMsg[] };
    return j?.ok && Array.isArray(j.messages) ? j.messages : null;
  } catch {
    return null;
  }
}

/** 把本地已完成的消息合并上报；返回服务端合并后的完整历史 */
async function pushHistory(list: Msg[]): Promise<SyncedMsg[] | null> {
  const messages = list.filter((m) => !m.streaming && m.text.trim()).map(toSynced);
  if (!messages.length) return null;
  try {
    const r = await fetch(apiUrl('/api/ai/history'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages }),
    });
    const j = (await r.json()) as { ok?: boolean; messages?: SyncedMsg[] };
    return j?.ok && Array.isArray(j.messages) ? j.messages : null;
  } catch {
    return null;
  }
}

/** 这些报错说明 AI 没配好或 Key 不对，气泡里给一个「去填写 API Key」 */
const NEEDS_KEY = /配置 AI|API Key|AI_API_KEY|密钥|401|403|402|余额/;

export function CopilotFallback({ layout, initialText }: { layout: 'side' | 'page'; initialText?: string }) {
  const [aiOpen, setAiOpen] = useState(false);
  const { aiChatStream, state } = useBoard();
  const campusId = state?.layout.bindings.campus;
  const campus = campusId ? (state?.data[campusId] as Record<string, any> | undefined) : undefined;
  const [msgs, setMsgs] = useState<Msg[]>(loadHistory);
  const [text, setText] = useState(initialText ?? '');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [asking, setAsking] = useState('');
  const [mode, setMode] = useThinkMode();
  const autoSent = useRef(false);
  const chatRef = useRef<HTMLDivElement>(null);
  /** 正在流式写入的那条 AI 消息 */
  const liveId = useRef<number | null>(null);
  /** 最新消息列表，供轮询等异步逻辑读取 */
  const msgsRef = useRef(msgs);
  /** 本地最后一次变化时间，刚变化的一小段时间内不采纳服务端快照 */
  const lastChangeRef = useRef(Date.now());
  const busyRef = useRef(busy);
  /** 是否已经和服务端同步过 */
  const syncedRef = useRef(hasSynced());
  /** 首次同步完成前不上报，避免把过期本地历史传回服务端 */
  const readyRef = useRef(false);
  /** 正在上报的请求数 */
  const pushingRef = useRef(0);
  /** 本次变化来自服务端采纳，不需要再回传 */
  const fromServerRef = useRef(false);

  useEffect(() => {
    msgsRef.current = msgs;
    lastChangeRef.current = Date.now();
  }, [msgs]);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  /** 上报本地消息并统计在途请求 */
  const syncPush = async (list: Msg[] = msgsRef.current): Promise<SyncedMsg[] | null> => {
    pushingRef.current += 1;
    try {
      return await pushHistory(list);
    } finally {
      pushingRef.current -= 1;
    }
  };

  /** 用服务端历史替换本地；被拦截时返回 false，等下一轮再试 */
  const adopt = (list: SyncedMsg[], force = false): boolean => {
    if (busyRef.current) return false;
    if (msgsRef.current.some((m) => m.fresh || m.streaming)) return false;
    if (!force && (pushingRef.current > 0 || Date.now() - lastChangeRef.current < 1200)) return false;
    const prev = msgsRef.current;
    const localByUid = new Map(prev.map((m) => [m.uid, m]));
    const next = list.map((s) => {
      const local = localByUid.get(s.uid);
      if (local) return local;
      return {
        id: nextMsgId++,
        uid: s.uid,
        at: s.at,
        role: s.role,
        text: s.text,
        calls: s.calls,
        mode: s.mode,
        ms: s.ms,
        error: s.error,
        fresh: false,
        streaming: false,
      };
    });
    if (next.length === prev.length && next.every((m, i) => m === prev[i])) return true;
    fromServerRef.current = true;
    setMsgs(next);
    return true;
  };

  /** 进入时拉取共享历史；之后定时轮询其他设备的更新 */
  useEffect(() => {
    let alive = true;
    const pull = async () => {
      const list = await pullHistory();
      if (!alive || !list) return;
      if (!syncedRef.current) {
        // 首次接入：把本地旧历史合并到服务端（服务端已有的不会丢）
        if (msgsRef.current.length) {
          const merged = await syncPush(msgsRef.current);
          if (merged) adopt(merged, true);
        } else {
          adopt(list, true);
        }
        syncedRef.current = true;
        readyRef.current = true;
        markSynced();
        return;
      }
      // 已同步过：先采纳服务端快照；首次拉取时忽略「刚变化」保护，随后才允许上报
      const first = !readyRef.current;
      adopt(list, first);
      readyRef.current = true;
    };
    void pull();
    const timer = window.setInterval(() => void pull(), SYNC_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  /** 本地消息有变化就合并到服务端（流式中的半截内容不传） */
  useEffect(() => {
    if (fromServerRef.current) {
      fromServerRef.current = false;
      return;
    }
    if (!msgs.length || !readyRef.current) return;
    if (msgs.some((m) => m.streaming)) return;
    void syncPush(msgs);
  }, [msgs]);

  /** 贴底时跟着滚；用户往上翻历史时不打扰 */
  const stickToBottom = (force = false) => {
    const el = chatRef.current;
    if (!el) return;
    if (force || el.scrollHeight - el.scrollTop - el.clientHeight < 80) el.scrollTop = el.scrollHeight;
  };
  useEffect(() => stickToBottom(true), [msgs.length, busy]);

  /** 对话变化 500ms 后落盘；流式期间反复更新只在停顿后写一次 */
  useEffect(() => {
    if (!msgs.length) return;
    const t = window.setTimeout(() => saveHistory(msgs), 500);
    return () => window.clearTimeout(t);
  }, [msgs]);

  const patchMsg = (id: number, patch: (m: Msg) => Msg) => setMsgs((prev) => prev.map((m) => (m.id === id ? patch(m) : m)));

  /** 第一段文字或第一个动作到达时，才把思考气泡换成回复气泡 */
  const ensureLive = (m: ThinkMode) => {
    if (liveId.current != null) return liveId.current;
    const id = nextMsgId++;
    liveId.current = id;
    setMsgs((prev) => [
      ...prev,
      { id, uid: newUid(), at: Date.now(), role: 'ai', text: '', calls: [], mode: m, fresh: true, streaming: true },
    ]);
    return id;
  };

  const finishTyping = (id: number) => {
    patchMsg(id, (m) => ({ ...m, fresh: false }));
    requestAnimationFrame(() => stickToBottom());
  };

  const send = async (raw: string) => {
    const message = raw.trim();
    if (!message || busy) return;
    const m = mode;
    setBusy(true);
    setAsking(message);
    setText('');
    setStatus('');
    liveId.current = null;
    // 出错的回复和它对应的提问不发给模型，免得把它带偏
    const history = msgs
      .filter((x, i) => !x.error && !(x.role === 'user' && msgs[i + 1]?.error))
      .map((x) => ({ role: x.role === 'ai' ? 'assistant' : 'user', content: x.text }));
    const userMsg: Msg = { id: nextMsgId++, uid: newUid(), at: Date.now(), role: 'user', text: message };
    setMsgs((prev) => [...prev, userMsg]);
    // 先立刻存一次用户消息，避免发完就刷新把这条弄丢
    saveHistory([...msgs, userMsg]);
    const started = performance.now();
    let final: Partial<Msg>;
    try {
      const res = await aiChatStream(
        message,
        history,
        {
          onDelta: (t) => {
            const id = ensureLive(m);
            patchMsg(id, (x) => ({ ...x, text: x.text + t }));
          },
          onStatus: (st) => setStatus(st),
          onCall: (call) => {
            const id = ensureLive(m);
            patchMsg(id, (x) => ({ ...x, calls: [...(x.calls ?? []), call] }));
          },
        },
        m,
      );
      final = {
        text: res.ok ? res.reply || (res.calls?.length ? '已完成。' : '没有收到回复，请再试一次。') : res.error ?? '请求失败',
        calls: res.ok ? res.calls : undefined,
        mode: res.mode ?? m,
        ms: res.ms ?? Math.round(performance.now() - started),
        error: !res.ok,
      };
    } catch (e) {
      final = { text: e instanceof Error ? e.message : '请求失败', calls: undefined, mode: m, error: true };
    }
    // 收尾：以最终响应为准（流里可能缺了尾巴），打字机会接着把剩下的字打完
    const id = ensureLive(m);
    patchMsg(id, (x) => ({ ...x, ...final, streaming: false }));
    liveId.current = null;
    setStatus('');
    setBusy(false);
  };

  // 从「问问 Copilot」跳过来时自动发一次
  useEffect(() => {
    if (autoSent.current || !initialText) return;
    autoSent.current = true;
    void send(initialText);
  }, [initialText]);

  const waiting = busy && liveId.current == null;
  const typing = msgs.some((x) => x.fresh);
  const clearChat = () => {
    if (!window.confirm('清空当前对话历史？其他设备会同步清空。')) return;
    setMsgs([]);
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      /* 本地存储不可用时忽略 */
    }
    void fetch(apiUrl('/api/ai/history'), { method: 'DELETE' }).catch(() => {});
  };

  return (
    <div className={layout === 'page' ? 'm3-copilot is-page' : 'm3-copilot is-side'}>
      <header className="m3-copilot-head">
        <ThinkingMark state={waiting ? 'thinking' : 'done'} size={layout === 'page' ? 56 : 40} tile />
        <div className="m3-copilot-id">
          <div className="m3-copilot-title">Copilot</div>
          <div className="m3-copilot-status">
            <span className={busy ? 'm3-copilot-dot is-busy' : 'm3-copilot-dot'} aria-hidden="true" />
            {busy ? status || '正在处理…' : '可直接帮你操作插件'}
          </div>
        </div>
        {layout === 'side' ? (
          <div className="m3-copilot-tools">
            <button type="button" className="m3-icon-btn" aria-label="AI 模型设置" title="AI 模型 / API Key" onClick={() => setAiOpen(true)}>
              <span className="material-symbols-rounded" aria-hidden="true">key</span>
            </button>
            {msgs.length ? (
              <button type="button" className="m3-icon-btn" aria-label="清空对话" title="清空对话" disabled={busy || typing} onClick={clearChat}>
                <span className="material-symbols-rounded" aria-hidden="true">delete_sweep</span>
              </button>
            ) : null}
            <a className="m3-icon-btn" href="#copilot" aria-label="全屏打开 Copilot" title="全屏打开">
              <span className="material-symbols-rounded" aria-hidden="true">open_in_full</span>
            </a>
          </div>
        ) : (
          <div className="m3-copilot-tools">
            <button type="button" className="m3-icon-btn" aria-label="AI 模型设置" title="AI 模型 / API Key" onClick={() => setAiOpen(true)}>
              <span className="material-symbols-rounded" aria-hidden="true">key</span>
            </button>
          </div>
        )}
        <ModeSwitch mode={mode} onChange={setMode} disabled={busy} />
      </header>
      <AiSettingsDialog open={aiOpen} onClose={() => setAiOpen(false)} />

      <div className="m3-chat" ref={chatRef}>
        {msgs.length ? (
          msgs.map((x) =>
            x.role === 'user' ? (
              <div key={x.id} className="m3-bubble-user">
                {x.text}
              </div>
            ) : (
              <div key={x.id} className={`m3-bubble-ai${x.error ? ' is-error' : ''}`}>
                <TypeText
                  text={x.text}
                  mode={x.mode}
                  animate={!!x.fresh}
                  streaming={!!x.streaming}
                  onDone={() => finishTyping(x.id)}
                  onProgress={() => stickToBottom()}
                />
                {x.streaming && status ? <div className="m3-bubble-status">{status}</div> : null}
                {x.error && NEEDS_KEY.test(x.text) ? (
                  <button type="button" className="m3-bubble-fix" onClick={() => setAiOpen(true)}>
                    <span className="material-symbols-rounded" aria-hidden="true">key</span>
                    去填写 API Key
                  </button>
                ) : null}
                {!x.fresh && x.calls?.length ? (
                  <div className="m3-call-row">
                    {x.calls.map((c, j) =>
                      c.ok && c.action === 'createPlugin' ? (
                        // 新造的插件：点一下回今日页看它
                        <a
                          key={j}
                          href="#today"
                          className="m3-call-chip is-new"
                          style={{ animationDelay: `${j * 70}ms` }}
                          title="去今日页看看"
                        >
                          <span className="material-symbols-rounded" aria-hidden="true">widgets</span>
                          {c.label}
                          <span className="material-symbols-rounded" aria-hidden="true">chevron_right</span>
                        </a>
                      ) : (
                        <span
                          key={j}
                          className={c.ok ? 'm3-call-chip' : 'm3-call-chip is-error'}
                          style={{ animationDelay: `${j * 70}ms` }}
                          title={c.error}
                        >
                          <span className="material-symbols-rounded" aria-hidden="true">
                            {c.ok ? 'check' : 'close'}
                          </span>
                          {c.label ?? `${c.plugin} · ${c.action}`}
                          {!c.ok && c.error ? `：${c.error}` : ''}
                        </span>
                      ),
                    )}
                  </div>
                ) : null}
                {!x.fresh && x.mode ? (
                  <div className="m3-bubble-meta">
                    <span className="material-symbols-rounded" aria-hidden="true">
                      {MODES.find((o) => o.id === x.mode)?.icon}
                    </span>
                    {MODES.find((o) => o.id === x.mode)?.label}
                    {x.ms ? ` · ${(x.ms / 1000).toFixed(1)}s` : ''}
                  </div>
                ) : null}
              </div>
            ),
          )
        ) : (
          <div className="m3-chat-welcome">
            <div className="m3-chat-hello">有什么可以帮你？</div>
            <div className="m3-chat-context">
              {campus?.nextCourseText && campus.nextCourseText !== '暂无课程'
                ? `${campus.courseDayLabel ?? ''}下一节：${campus.nextCourseText}`
                : '问我课表、记账或待办，我会直接帮你操作。'}
            </div>
            <div className="m3-starters">
              {STARTERS.map((st, i) => (
                <button
                  key={st.text}
                  type="button"
                  className="m3-starter"
                  style={{ animationDelay: `${i * 50}ms` }}
                  disabled={busy}
                  onClick={() => void send(st.text)}
                >
                  <span className="m3-starter-icon" aria-hidden="true">
                    <span className="material-symbols-rounded">{st.icon}</span>
                  </span>
                  <span className="m3-starter-main">
                    <span className="m3-starter-hint">{st.hint}</span>
                    <span className="m3-starter-text">{st.text}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        {/* 第一段文字到达之前，轮播工作过程 */}
        {waiting ? <ThinkingBubble message={asking} mode={mode} /> : null}
      </div>

      {msgs.length ? (
        <div className="m3-suggest">
          {SUGGESTIONS.map((sg) => (
            <button key={sg} type="button" className="m3-chip-btn" disabled={busy || typing} onClick={() => void send(sg)}>
              {sg}
            </button>
          ))}
          {layout === 'page' ? (
            <button type="button" className="m3-chip-btn" disabled={busy || typing} onClick={clearChat}>
              清空对话
            </button>
          ) : null}
        </div>
      ) : null}

      <form
        className="m3-chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          if (!typing) void send(text);
        }}
      >
        <input className="m3-chat-field" value={text} placeholder="问问 Copilot…" onChange={(e) => setText(e.target.value)} aria-label="输入消息" />
        <button type="submit" className="m3-chat-send" aria-label="发送" disabled={busy || typing || !text.trim()}>
          <span className="material-symbols-rounded">send</span>
        </button>
      </form>
    </div>
  );
}

export function AskBarFallback({ onSubmit }: { onSubmit(text: string): void }) {
  const [text, setText] = useState('');
  return (
    <form
      className="m3-askbar"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        onSubmit(text.trim());
        setText('');
      }}
    >
      <span className="material-symbols-rounded m3-askbar-icon" aria-hidden="true">
        auto_awesome
      </span>
      <input
        className="m3-askbar-input"
        value={text}
        placeholder="问问 Copilot：帮我记一笔…"
        onChange={(e) => setText(e.target.value)}
        aria-label="问问 Copilot"
      />
      <button type="submit" className="m3-icon-btn" aria-label="发送">
        <span className="material-symbols-rounded">send</span>
      </button>
    </form>
  );
}

export function PluginGeneratorFallback({ onCreated }: { onCreated(pluginId: string): void }) {
  const { aiGenerateStream } = useBoard();
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!busy) return;
    const t = window.setInterval(() => setStep((s) => (s + 1) % STEPS.length), 1500);
    return () => window.clearInterval(t);
  }, [busy]);

  const generate = async () => {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setMsg('');
    setStatus('正在理解需求…');
    try {
      const res = await aiGenerateStream(prompt.trim(), {
        onStatus: (s) => setStatus(s),
        onProgress: (chars) => setStatus(`正在生成插件 JSON…（已接收 ${chars} 字）`),
      });
      if (res.ok) {
        setMsg(`已生成「${res.plugin.name}」，共尝试 ${res.attempts} 次`);
        setPrompt('');
        onCreated(res.plugin.id);
      } else {
        const fail = res as Extract<GenerateResponse, { ok: false }>;
        setMsg(fail.details?.length ? `${fail.error}：${fail.details.join('、')}` : fail.error);
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '生成失败');
    }
    setStatus('');
    setBusy(false);
  };

  return (
    <section className="m3-gen-card" aria-label="造插件">
      <h3 className="m3-gen-title">让 Copilot 生成你心仪的插件</h3>
      <p className="m3-metric-sub">一句话描述需求，AI 会写出插件 JSON 并自动校验、试运行。</p>
      <textarea
        className="m3-input m3-gen-input"
        rows={2}
        value={prompt}
        placeholder="比如：记录每天的背单词数量，目标 100 个"
        onChange={(e) => setPrompt(e.target.value)}
        aria-label="插件需求"
      />
      <button type="button" className="m3-btn-filled" onClick={() => void generate()} disabled={busy}>
        {busy ? status || STEPS[step] : '生成'}
      </button>
      {msg ? <p className="m3-metric-sub">{msg}</p> : null}
    </section>
  );
}

export function SyncModalFallback({ open, onClose }: { open: boolean; onClose(): void }) {
  const { lanUrls, preview } = useBoard();
  const [urls, setUrls] = useState<string[]>([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setErr('');
    setUrls([]);
    lanUrls()
      .then(setUrls)
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : '获取地址失败'));
  }, [open, lanUrls]);

  if (!open) return null;
  return (
    <div className="m3-modal" onClick={onClose}>
      <div className="m3-modal-card" role="dialog" aria-modal="true" aria-label="手机扫码" onClick={(e) => e.stopPropagation()}>
        <h3 className="m3-gen-title">手机扫码连接</h3>
        {err ? <p className="m3-metric-sub">{err}</p> : null}
        {preview && !err ? <p className="m3-metric-sub">预览模式未连接后端，无法生成二维码。</p> : null}
        <div className="m3-qr-list">
          {urls.map((u) => {
            // 扫码一律进手机视图，横屏时也不会被宽屏断点判成 pc
            let mobileUrl = u;
            try {
              const url = new URL(u);
              // 后端 /api/lan 固定返回 5173；按当前访问端口改写，预览/生产单端口也能扫
              url.port = window.location.port;
              url.searchParams.set('view', 'mobile');
              mobileUrl = url.toString();
            } catch {
              /* 地址不合法时保留原样 */
            }
            return (
              <div key={u} className="m3-qr-item">
                <QRCodeSVG value={mobileUrl} size={160} />
                <code className="m3-qr-url">{mobileUrl}</code>
              </div>
            );
          })}
        </div>
        <button type="button" className="m3-btn-tonal" onClick={onClose}>
          关闭
        </button>
      </div>
    </div>
  );
}
