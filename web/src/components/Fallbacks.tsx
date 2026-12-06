/**
 * D 的 4 个 AI / 设备组件的兜底实现，props 与 SPEC 11.4 一致：
 * CopilotPanel / PluginGenerator / AskBar / MobileSyncModal。
 * web/src/ai、web/src/devices 里的真实组件落地后，App.tsx 会自动改用它们。
 */
import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { AiCallResult, GenerateResponse } from '../../../shared/types';
import ThinkingMark from '../ai/ThinkingMark';
import { useBoard } from '../engine/board';

interface Msg {
  role: 'user' | 'ai';
  text: string;
  calls?: AiCallResult[];
}

const SUGGESTIONS = ['我明天几点上课？', '记一笔食堂午饭 15 元', '加一条待办：周五交实验报告'];
const STEPS = ['正在理解需求…', '正在编写插件 JSON…', '正在校验并试运行…'];

export function CopilotFallback({ layout, initialText }: { layout: 'side' | 'page'; initialText?: string }) {
  const { aiChatStream } = useBoard();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState(initialText ?? '');
  const [busy, setBusy] = useState(false);
  const [liveText, setLiveText] = useState('');
  const [liveCalls, setLiveCalls] = useState<AiCallResult[]>([]);
  const [status, setStatus] = useState('');
  const autoSent = useRef(false);

  const send = async (raw: string) => {
    const message = raw.trim();
    if (!message || busy) return;
    setBusy(true);
    setText('');
    setLiveText('');
    setLiveCalls([]);
    setStatus('正在理解需求…');
    const history = msgs.map((m) => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.text }));
    setMsgs((prev) => [...prev, { role: 'user', text: message }]);
    try {
      const res = await aiChatStream(message, history, {
        onDelta: (t) => setLiveText((prev) => prev + t),
        onStatus: (s) => setStatus(s),
        onCall: (call) => setLiveCalls((prev) => [...prev, call]),
      });
      setMsgs((prev) => [
        ...prev,
        {
          role: 'ai',
          text: res.ok
            ? res.reply || (res.calls?.length ? '已完成。' : '没有收到回复，请再试一次。')
            : res.error ?? '请求失败',
          calls: res.ok ? res.calls : undefined,
        },
      ]);
    } catch (e) {
      setMsgs((prev) => [...prev, { role: 'ai', text: e instanceof Error ? e.message : '请求失败' }]);
    } finally {
      setBusy(false);
      setLiveText('');
      setLiveCalls([]);
      setStatus('');
    }
  };

  // 从「问问 Copilot」跳过来时自动发一次
  useEffect(() => {
    if (autoSent.current || !initialText) return;
    autoSent.current = true;
    void send(initialText);
  }, [initialText]);

  return (
    <div className={layout === 'page' ? 'm3-copilot is-page' : 'm3-copilot'}>
      <header className="m3-copilot-head">
        <ThinkingMark state={busy ? 'thinking' : 'done'} size={layout === 'page' ? 64 : 44} tile />
        <div className="m3-copilot-title">Copilot</div>
        {busy ? <div className="m3-copilot-status">{status || '正在思考 ···'}</div> : null}
      </header>

      <div className="m3-chat">
        {msgs.length ? (
          msgs.map((m, i) => (
            <div key={i} className={m.role === 'user' ? 'm3-bubble-user' : 'm3-bubble-ai'}>
              {m.text}
              {m.calls?.map((c, j) => (
                <span key={j} className={c.ok ? 'm3-call-chip' : 'm3-call-chip is-error'}>
                  <span className="material-symbols-rounded" aria-hidden="true">
                    {c.ok ? 'check' : 'close'}
                  </span>
                  {c.label ?? `${c.plugin} · ${c.action}`}
                </span>
              ))}
            </div>
          ))
        ) : (
          <div className="m3-chat-empty">问我课表、记账或待办，我会直接帮你操作。</div>
        )}
        {busy ? (
          <div className="m3-bubble-ai is-thinking">
            {liveText || status || '··· 正在思考'}
            {liveCalls.map((c, j) => (
              <span key={j} className={c.ok ? 'm3-call-chip' : 'm3-call-chip is-error'}>
                <span className="material-symbols-rounded" aria-hidden="true">
                  {c.ok ? 'check' : 'close'}
                </span>
                {c.label ?? `${c.plugin} · ${c.action}`}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="m3-suggest">
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" className="m3-chip-btn" onClick={() => void send(s)}>
            {s}
          </button>
        ))}
      </div>

      <form
        className="m3-chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <input className="m3-input" value={text} placeholder="问问 Copilot…" onChange={(e) => setText(e.target.value)} aria-label="输入消息" />
        <button type="submit" className="m3-icon-btn" aria-label="发送" disabled={busy}>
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
