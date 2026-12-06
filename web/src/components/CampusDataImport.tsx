import { useEffect, useState } from 'react';
import { DEVICE } from '../api/client';
import { useBoard } from '../engine/board';
import { prepareImport } from './campusImport';
import { currentHzauTerm, HZAU_CALENDAR, HZAU_GUIDES } from '../school/hzau';
import { prepareHzauSync } from '../school/prepareHzauSync';

export default function CampusDataImport({ providerId }: { providerId: string }) {
  const { state, preview, local, importProviderData } = useBoard();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState(currentHzauTerm);
  const [syncToken] = useState(() => Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'));
  const [syncState, setSyncState] = useState<'idle' | 'reading' | 'saving'>('idle');
  const [syncMessage, setSyncMessage] = useState('');
  const [syncDetails, setSyncDetails] = useState('');
  const [text, setText] = useState('');
  const [files, setFiles] = useState<{ name: string; content: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<string[]>([]);
  const [notices, setNotices] = useState<string[]>([]);

  const campus = state?.data[providerId];
  const nativePhone = navigator.userAgent.includes('CampusCopilotPhone/1');
  // App 内置了校历图片，实时同步时也直接看本地这份
  const inApp = local || nativePhone;
  const canSync = !preview && !busy && syncState === 'idle' &&
    Number.isInteger(term.year) && term.year >= 2000 && term.year <= 2099;
  const nativeSyncUrl = `campuscopilot://hzau-sync?token=${syncToken}&year=${term.year}&semester=${term.semester}`;

  useEffect(() => {
    const onSync = async (event: MessageEvent) => {
      const message = event.data;
      if (event.source !== window || event.origin !== location.origin ||
          message?.source !== 'campuscopilot-hzau' || message.token !== syncToken || preview) return;

      if (message.type === 'started') {
        setSyncState('reading');
        setSyncMessage(nativePhone ? '正在同步，请在校方页面完成登录。' :
          '正在同步。若学校要求登录，请分别检查教育教学门户和健康云标签页。');
        setSyncDetails('');
        return;
      }
      if (message.type === 'cancelled' && syncState === 'reading') {
        setSyncState('idle');
        setSyncMessage('已取消同步');
        return;
      }
      if (message.type !== 'complete' || syncState !== 'reading') return;
      setSyncState('saving');
      try {
        const { result, errors } = prepareHzauSync(message.results, term.year, term.semester, campus ?? {});
        setSyncDetails([...message.errors, ...errors, ...(result?.notices ?? [])].join('；'));
        if (!result) {
          setSyncMessage('本次没有可同步的数据');
          return;
        }
        await importProviderData(providerId, result.patch);
        setSyncMessage(`已同步 ${result.summary.join(' · ')}`);
      } catch (failure) {
        setSyncMessage(failure instanceof Error ? failure.message : '同步失败，请重试');
      } finally {
        setSyncState('idle');
      }
    };
    window.addEventListener('message', onSync);
    return () => window.removeEventListener('message', onSync);
  }, [campus, nativePhone, preview, providerId, syncState, syncToken, term, importProviderData]);

  const handleFiles = async (input: HTMLInputElement) => {
    const list = input.files;
    if (!list?.length) return;
    setError('');
    const next: { name: string; content: string }[] = [];
    for (const file of Array.from(list)) {
      try {
        next.push({ name: file.name, content: await file.text() });
      } catch {
        setError(`读取文件失败：${file.name}`);
        input.value = '';
        return;
      }
    }
    setFiles(next);
    setSummary([]);
    setNotices([]);
    input.value = '';
  };

  const submit = async () => {
    setError('');
    setSummary([]);
    setNotices([]);
    setBusy(true);
    try {
      if (preview) throw new Error('预览模式未连接后端，无法导入真实数据');
      const texts = [
        ...files.map((file) => ({ label: file.name, text: file.content })),
        { label: '粘贴内容', text },
      ];
      if (!texts.some((item) => item.text.trim())) throw new Error('请先选择 JSON 文件或粘贴 JSON');
      const result = prepareImport(texts, campus ?? {});
      await importProviderData(providerId, result.patch);
      setSummary(result.summary);
      setNotices([
        ...result.notices,
        ...(result.ignored.length ? [`未识别：${result.ignored.join('、')}`] : []),
      ]);
      setFiles([]);
      setText('');
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      setError(/[\u4e00-\u9fa5]/.test(message) ? message : '导入失败，请确认后端已启动');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div data-hzau-sync={preview || busy ? undefined : syncToken}>
        <div className="m3-btn-row">
          <label>
            学年起始年
            <input
              className="m3-input"
              name="hzau-year"
              type="number"
              min={2000}
              max={2099}
              value={term.year || ''}
              disabled={syncState !== 'idle'}
              onChange={(event) => setTerm({ ...term, year: Number(event.currentTarget.value) })}
            />
          </label>
          <label>
            学期
            <select
              className="m3-input"
              name="hzau-semester"
              value={term.semester}
              disabled={syncState !== 'idle'}
              onChange={(event) => setTerm({ ...term, semester: Number(event.currentTarget.value) })}
            >
              <option value={1}>第一学期</option>
              <option value={2}>第二学期</option>
            </select>
          </label>
        </div>
        {nativePhone ? (
          <div className="m3-btn-row">
            {canSync ? (
              <a className="m3-btn-filled" href={nativeSyncUrl}>登录并同步学校数据</a>
            ) : (
              <button type="button" className="m3-btn-filled" disabled>登录并同步学校数据</button>
            )}
          </div>
        ) : (
          <p className="m3-metric-sub">
            {DEVICE === 'mobile'
              ? '在 CampusCopilot Android 应用内打开本页，即可登录学校并同步。'
              : '在桌面 Chrome 中点击「CampusCopilot 华农同步」扩展，再完成学校登录。'}
          </p>
        )}
        {syncMessage && <p className="m3-metric-sub" role="status">{syncMessage}</p>}
        {syncDetails && <p className="m3-metric-sub">{syncDetails}</p>}
      </div>
      <div className="m3-btn-row">
        <a className="m3-btn-tonal" href={inApp ? '#hzau-calendar' : HZAU_CALENDAR}
          target={inApp ? undefined : '_blank'} rel="noreferrer"
          onClick={inApp ? (event) => {
            event.preventDefault();
            const calendar = document.querySelector<HTMLDetailsElement>('#hzau-calendar');
            if (calendar) {
              calendar.open = true;
              calendar.scrollIntoView({ behavior: 'smooth' });
            }
          } : undefined}>
          官方校历与作息
        </a>
        <button
          type="button"
          className="m3-btn-tonal"
          disabled={syncState !== 'idle'}
          onClick={() => {
            setOpen(true);
            setError('');
            setSummary([]);
            setNotices([]);
          }}
        >
          <span className="material-symbols-rounded" aria-hidden="true">upload_file</span>
          导入真实数据
        </button>
      </div>

      {inApp && (
        <details id="hzau-calendar" className="m3-sheet-block">
          <summary>2026–2027 学年校历与作息</summary>
          <img src="/hzau/calendar-2026-2027.jpg" alt="华中农业大学 2026–2027 学年校历" loading="lazy" width="100%" />
          <img src="/hzau/periods-2026-2027.jpg" alt="华中农业大学作息时间表" loading="lazy" width="100%" />
          <a href={HZAU_CALENDAR} target="_blank" rel="noreferrer">学校原文</a>
        </details>
      )}
      <details className="m3-sheet-block">
        <summary>校园攻略</summary>
        <ul>
          {HZAU_GUIDES.map(([name, description, url]) => (
            <li key={url}>
              <a href={url} target="_blank" rel="noreferrer">{name}</a>
              <div className="m3-metric-sub">{description}</div>
            </li>
          ))}
        </ul>
      </details>

      {open ? (
        <div className="m3-sheet-scrim" onClick={() => { if (!busy) setOpen(false); }}>
          <div
            className="m3-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="导入学校真实数据"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="m3-sheet-handle" />
            <section className="m3-sheet-block">
              <h3 className="m3-sheet-title">导入学校真实数据</h3>
              <p className="m3-metric-sub">
                可以选择已有的华农数据 JSON 文件或粘贴 JSON。{local ? '导入数据将保存到本机。' : '导入数据将保存到当前 CampusCopilot 实例。'}
              </p>
              <div className="m3-btn-row">
                <a
                  className="m3-btn-tonal"
                  style={{ textDecoration: 'none' }}
                  href="https://jyjx.hzau.edu.cn/"
                  target="_blank"
                  rel="noreferrer"
                >
                  打开官网登录
                </a>
              </div>
            </section>

            <section className="m3-sheet-block">
              <label className="m3-btn-tonal" style={{ cursor: 'pointer' }}>
                <span className="material-symbols-rounded" aria-hidden="true">folder_open</span>
                选择 JSON 文件（可多选）
                <input
                  type="file"
                  accept=".json,application/json"
                  multiple
                  style={{ display: 'none' }}
                  onChange={(e) => void handleFiles(e.currentTarget)}
                />
              </label>
              {files.length ? <p className="m3-metric-sub">已选择：{files.map((file) => file.name).join('、')}</p> : null}
              <textarea
                className="m3-input"
                rows={7}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setSummary([]);
                  setNotices([]);
                }}
                placeholder='也可以粘贴 JSON，例如：{"kind":"timetable", ...}'
              />
              <p className="m3-metric-sub">
                支持 normalize.py 的 timetable / scores / exams / sports / running JSON，以及 calendar.py info 的输出；可一次选多个文件。
              </p>
              {error ? <div className="m3-inline-error">{error}</div> : null}
              {summary.length ? <p className="m3-metric-sub">导入成功：{summary.join(' · ')}</p> : null}
              {notices.length ? <p className="m3-metric-sub">{notices.join('；')}</p> : null}
              <div className="m3-btn-row">
                <button type="button" className="m3-btn-filled" disabled={busy || syncState !== 'idle'} onClick={() => void submit()}>
                  {busy ? '正在导入…' : '导入'}
                </button>
                <button type="button" className="m3-btn-tonal" disabled={busy} onClick={() => setOpen(false)}>
                  关闭
                </button>
              </div>
            </section>
          </div>
        </div>
      ) : null}
    </>
  );
}
