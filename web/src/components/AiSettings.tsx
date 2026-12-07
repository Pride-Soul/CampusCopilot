/**
 * AI 模型设置：手动填 API Key、选服务商和模型、测试连接。
 * - 连着电脑（网页端、手机连电脑）：保存到电脑端，所有设备共用；Key 只进不出，界面只显示打码后的样子。
 * - 手机单机模式：保存在本机，手机直接调模型接口。
 * 用在「账号与设置 → AI 模型」和 Copilot 页右上角的钥匙按钮。
 */
import { useEffect, useMemo, useState } from 'react';
import { useBoard } from '../engine/board';
import {
  getAiConfig,
  listAiModels,
  saveAiConfig,
  testAiConfig,
  type AiConfigInput,
  type AiConfigView,
} from '../api/client';
import {
  listModelsDirect,
  maskKey,
  phoneAiConfig,
  phoneAiSource,
  pingDirect,
  savePhoneAi,
  type LocalAiConfig,
} from '../engine/aiKey';

/** 常见的 OpenAI 兼容接口。只预置地址，模型名变化快，用「获取」从接口拉最新的 */
const PROVIDERS = [
  { id: 'deepseek', label: 'DeepSeek', baseURL: 'https://api.deepseek.com', model: 'deepseek-chat' },
  { id: 'qwen', label: '通义千问', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
  { id: 'doubao', label: '豆包', baseURL: 'https://ark.cn-beijing.volces.com/api/v3' },
  { id: 'kimi', label: 'Kimi', baseURL: 'https://api.moonshot.cn/v1' },
  { id: 'zhipu', label: '智谱', baseURL: 'https://open.bigmodel.cn/api/paas/v4' },
  { id: 'openai', label: 'OpenAI', baseURL: 'https://api.openai.com/v1' },
] as const;

const SOURCE_TEXT = { saved: '手动填写', env: '.env 文件', built: '安装包内置', none: '未配置' } as const;

type View = Omit<AiConfigView, 'source'> & { source: keyof typeof SOURCE_TEXT };
type Busy = '' | 'load' | 'models' | 'test' | 'save' | 'clear';

const trimBase = (s: string) => s.trim().replace(/\/+$/, '');
const providerOf = (baseURL: string) => PROVIDERS.find((p) => trimBase(p.baseURL) === trimBase(baseURL));

function localView(): View {
  const cfg = phoneAiConfig();
  return {
    source: phoneAiSource(),
    configured: !!cfg,
    keyMasked: cfg ? maskKey(cfg.apiKey) : '',
    baseURL: cfg?.baseURL ?? PROVIDERS[0].baseURL,
    model: cfg?.model ?? '',
    modelDeep: cfg?.modelDeep ?? '',
    jsonMode: cfg?.jsonMode ?? true,
  };
}

export function AiSettings({ onSaved }: { onSaved?(): void }) {
  const { local, preview } = useBoard();
  const onDevice = !!local;
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState<Busy>('load');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [baseURL, setBaseURL] = useState<string>(PROVIDERS[0].baseURL);
  const [model, setModel] = useState('');
  const [modelDeep, setModelDeep] = useState('');
  const [jsonMode, setJsonMode] = useState(true);
  const [models, setModels] = useState<string[]>([]);

  const fill = (v: View) => {
    setView(v);
    setApiKey('');
    setBaseURL(v.baseURL || PROVIDERS[0].baseURL);
    setModel(v.model || (providerOf(v.baseURL) as { model?: string } | undefined)?.model || '');
    setModelDeep(v.modelDeep);
    setJsonMode(v.jsonMode);
  };

  useEffect(() => {
    if (preview && !local) return;
    let alive = true;
    setBusy('load');
    (onDevice ? Promise.resolve(localView()) : getAiConfig())
      .then((v) => alive && fill(v as View))
      .catch(() => alive && setMsg({ ok: false, text: '读取 AI 配置失败，检查电脑端服务是否在运行' }))
      .finally(() => alive && setBusy(''));
    return () => {
      alive = false;
    };
  }, [onDevice, preview, local]);

  const provider = useMemo(() => providerOf(baseURL), [baseURL]);
  const hasKey = !!apiKey.trim() || !!view?.keyMasked;

  if (preview && !local) {
    return <p className="m3-metric-sub">预览模式没有连电脑端服务，暂时填不了 API Key。</p>;
  }

  const input = (): AiConfigInput => ({
    apiKey: apiKey.trim() || undefined,
    baseURL: trimBase(baseURL),
    model: model.trim(),
    modelDeep: modelDeep.trim(),
    jsonMode,
  });

  /** 手机单机：没重新填 Key 就沿用本机已有的 */
  const localInput = (): LocalAiConfig => {
    const key = apiKey.trim() || phoneAiConfig()?.apiKey || '';
    if (!key) throw new Error('请填写 API Key');
    if (/\s/.test(key)) throw new Error('API Key 里不能有空格或换行');
    if (!/^https?:\/\/[^\s/]+/.test(trimBase(baseURL))) throw new Error('接口地址要以 http:// 或 https:// 开头');
    if (!model.trim()) throw new Error('请填写模型名');
    return { apiKey: key, baseURL: trimBase(baseURL), model: model.trim(), modelDeep: modelDeep.trim(), jsonMode };
  };

  const run = async (kind: Busy, fn: () => Promise<void>) => {
    setBusy(kind);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy('');
    }
  };

  const fetchModels = () =>
    run('models', async () => {
      const list = onDevice
        ? await listModelsDirect({ apiKey: apiKey.trim() || phoneAiConfig()?.apiKey || '', baseURL: trimBase(baseURL) })
        : await listAiModels({ apiKey: apiKey.trim() || undefined, baseURL: trimBase(baseURL) }).then((r) => {
            if (!r.ok) throw new Error(r.error || '获取失败');
            return r.models;
          });
      setModels(list);
      if (!list.length) setMsg({ ok: false, text: '接口没有返回模型列表，请手动填写模型名' });
      // 只在没填模型时自动选第一个；已填的（哪怕不在列表里，比如还能用的旧名字）不动
      else if (!model.trim()) setModel(list[0]);
    });

  const test = () =>
    run('test', async () => {
      const started = performance.now();
      if (onDevice) {
        const reply = await pingDirect(localInput());
        setMsg({ ok: true, text: `连接成功 · ${((performance.now() - started) / 1000).toFixed(1)}s${reply ? ` · 回复「${reply.slice(0, 12)}」` : ''}` });
      } else {
        const r = await testAiConfig(input());
        if (!r.ok) throw new Error(r.error || '连接失败');
        setMsg({ ok: true, text: `连接成功 · ${(r.ms / 1000).toFixed(1)}s${r.reply ? ` · 回复「${r.reply.slice(0, 12)}」` : ''}` });
      }
    });

  const save = () =>
    run('save', async () => {
      if (onDevice) {
        savePhoneAi(localInput());
        fill(localView());
      } else {
        fill((await saveAiConfig(input())) as View);
      }
      setShowKey(false);
      setMsg({ ok: true, text: onDevice ? '已保存到本机' : '已保存，所有连到这台电脑的设备都会用这个配置' });
      onSaved?.();
    });

  const clear = () =>
    run('clear', async () => {
      if (onDevice) {
        savePhoneAi(null);
        fill(localView());
      } else {
        fill((await saveAiConfig({ clear: true })) as View);
      }
      setModels([]);
      setMsg({ ok: true, text: '已清除手动填写的配置' });
    });

  const disabled = busy !== '';

  return (
    <div className="m3-ai">
      <div className={view?.configured ? 'm3-ai-status is-on' : 'm3-ai-status'}>
        <span className="m3-ai-status-icon" aria-hidden="true">
          <span className="material-symbols-rounded">{view?.configured ? 'key' : 'key_off'}</span>
        </span>
        <div className="m3-ai-status-text">
          <div className="m3-ai-status-title">
            {busy === 'load'
              ? '读取中…'
              : view?.configured
                ? `${providerOf(view.baseURL)?.label ?? '自定义接口'} · ${view.model}`
                : '还没有配置 AI'}
          </div>
          <div className="m3-ai-status-sub">
            {view?.keyMasked ? `Key ${view.keyMasked} · ` : ''}来源：{SOURCE_TEXT[view?.source ?? 'none']}
          </div>
        </div>
      </div>
      <p className="m3-ai-hint">
        {onDevice
          ? 'Key 只保存在这台手机上，手机直接调用模型接口。部分服务商不允许手机直连，推荐 DeepSeek。'
          : 'Key 保存在电脑端，手机、手表连到这台电脑时共用；页面上只显示打码后的样子。'}
      </p>

      <div className="m3-ai-field">
        <span className="m3-ai-label" id="ai-provider-label">服务商</span>
        <div className="m3-ai-providers" role="radiogroup" aria-labelledby="ai-provider-label">
          {PROVIDERS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={provider?.id === p.id}
              className={provider?.id === p.id ? 'm3-ai-provider is-on' : 'm3-ai-provider'}
              disabled={disabled}
              onClick={() => {
                if (provider?.id === p.id) return;
                setBaseURL(p.baseURL);
                setModel('model' in p ? p.model : '');
                setModels([]);
                setMsg(null);
              }}
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={!provider}
            className={!provider ? 'm3-ai-provider is-on' : 'm3-ai-provider'}
            disabled={disabled}
            onClick={() => {
              if (provider) {
                setBaseURL('https://');
                setModel('');
                setModels([]);
              }
            }}
          >
            自定义
          </button>
        </div>
      </div>

      <label className="m3-ai-field">
        <span className="m3-ai-label">API Key</span>
        <span className="m3-ai-input-wrap">
          <input
            className="m3-input"
            type={showKey ? 'text' : 'password'}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={view?.keyMasked ? `已保存 ${view.keyMasked}，不改就留空` : 'sk-…'}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={disabled}
          />
          <button
            type="button"
            className="m3-ai-eye"
            aria-label={showKey ? '隐藏 Key' : '显示 Key'}
            title={showKey ? '隐藏' : '显示'}
            onClick={() => setShowKey((v) => !v)}
          >
            <span className="material-symbols-rounded" aria-hidden="true">{showKey ? 'visibility_off' : 'visibility'}</span>
          </button>
        </span>
      </label>

      {!provider ? (
        <label className="m3-ai-field">
          <span className="m3-ai-label">接口地址（OpenAI 兼容）</span>
          <input
            className="m3-input"
            value={baseURL}
            onChange={(e) => setBaseURL(e.target.value)}
            placeholder="https://…/v1"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={disabled}
          />
        </label>
      ) : null}

      <div className="m3-ai-field">
        <label className="m3-ai-label" htmlFor="ai-model">模型</label>
        <span className="m3-ai-input-wrap">
          <input
            id="ai-model"
            className="m3-input"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={provider?.id === 'doubao' ? '方舟里的模型或接入点 ID' : '模型名，或点右边获取'}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={disabled}
          />
          <button type="button" className="m3-ai-inline-btn" disabled={disabled || !hasKey} onClick={() => void fetchModels()}>
            {busy === 'models' ? '获取中…' : '获取'}
          </button>
        </span>
        {models.length ? (
          <div className="m3-ai-models" role="listbox" aria-label="可用模型">
            {models.slice(0, 24).map((m) => (
              <button
                key={m}
                type="button"
                role="option"
                aria-selected={m === model}
                className={m === model ? 'm3-ai-model is-on' : 'm3-ai-model'}
                onClick={() => setModel(m)}
              >
                {m}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <details className="m3-ai-more">
        <summary>更多设置</summary>
        <label className="m3-ai-field">
          <span className="m3-ai-label">深度思考模式用的模型（可选）</span>
          <input
            className="m3-input"
            value={modelDeep}
            onChange={(e) => setModelDeep(e.target.value)}
            placeholder="留空则和上面一样"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={disabled}
          />
        </label>
        {provider ? (
          <label className="m3-ai-field">
            <span className="m3-ai-label">接口地址</span>
            <input className="m3-input" value={baseURL} onChange={(e) => setBaseURL(e.target.value)} disabled={disabled} spellCheck={false} />
          </label>
        ) : null}
        <label className="m3-ai-check">
          <input type="checkbox" checked={jsonMode} onChange={(e) => setJsonMode(e.target.checked)} disabled={disabled} />
          使用 JSON 模式（接口不支持时会自动关掉）
        </label>
      </details>

      {msg ? (
        <p className={msg.ok ? 'm3-ai-msg is-ok' : 'm3-ai-msg is-err'} role="status">
          <span className="material-symbols-rounded" aria-hidden="true">{msg.ok ? 'check_circle' : 'error'}</span>
          {msg.text}
        </p>
      ) : null}

      <div className="m3-ai-actions">
        {view?.source === 'saved' ? (
          <button type="button" className="m3-ai-text-btn" disabled={disabled} onClick={() => void clear()}>
            {busy === 'clear' ? '清除中…' : onDevice ? '清除' : '清除，改用 .env'}
          </button>
        ) : null}
        <span className="m3-ai-spacer" />
        <button type="button" className="m3-btn-tonal" disabled={disabled || !hasKey || !model.trim()} onClick={() => void test()}>
          {busy === 'test' ? '测试中…' : '测试连接'}
        </button>
        <button type="button" className="m3-btn-filled" disabled={disabled || !hasKey || !model.trim()} onClick={() => void save()}>
          {busy === 'save' ? '保存中…' : '保存'}
        </button>
      </div>
    </div>
  );
}

/** 弹窗版：Copilot 页的钥匙按钮、「还没有配置 AI」报错旁的按钮用 */
export function AiSettingsDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="m3-modal" onClick={onClose}>
      <div className="m3-modal-card m3-ai-dialog" role="dialog" aria-modal="true" aria-label="AI 模型设置" onClick={(e) => e.stopPropagation()}>
        <header className="m3-ai-dialog-head">
          <h2 className="m3-ai-dialog-title">AI 模型</h2>
          <button type="button" className="m3-icon-btn" aria-label="关闭" onClick={onClose}>
            <span className="material-symbols-rounded" aria-hidden="true">close</span>
          </button>
        </header>
        <AiSettings />
      </div>
    </div>
  );
}
