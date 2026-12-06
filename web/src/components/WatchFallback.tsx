/**
 * 手表端兜底实现（SPEC 11.4），按 Wear OS 的 Material 3 Expressive 规范：
 * - 从黑色开始：背景 #000，容器用 surface-container 三档，所有边距按百分比
 * - ScreenScaffold 等价物：顶部弧形 TimeText、右侧贴边 ScrollIndicator、底部页指示器
 * - TransformingLazyColumn 等价物：列表项离屏幕中心越远越小、越淡
 * - EdgeButton：主操作贴屏幕底边；ButtonGroup：按下时形状变形
 * - 字号用 Wear M3 官方 sp 值（TypeScaleTokens），CSS 里 1em = 16dp
 * D 的 web/src/devices/WatchView.tsx 落地后，App.tsx 会自动改用真实组件。
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import ThinkingMark from '../ai/ThinkingMark';
import { useBoard } from '../engine/board';
import { buildContext, resolveText } from '../engine/template';

export interface WatchFallbackProps {
  mode?: 'full' | 'mini';
}

const PAGES = ['课表', 'Copilot', '提醒'];
const pad = (n: number) => String(n).padStart(2, '0');
const clock = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const polar = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [50 + r * Math.cos(a), 50 + r * Math.sin(a)];
};
const arcPath = (from: number, to: number, r: number) => {
  const [x0, y0] = polar(from, r);
  const [x1, y1] = polar(to, r);
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

/** TimeText：时间沿屏幕顶部弧线排列（ArcMedium 15sp） */
function TimeText({ time }: { time: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className="m3-watch-time" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <path id={`m3-watch-arc-${id}`} d={arcPath(-80, 80, 42)} />
      </defs>
      <text>
        <textPath href={`#m3-watch-arc-${id}`} startOffset="50%" textAnchor="middle">
          {time}
        </textPath>
      </text>
    </svg>
  );
}

/** ScrollIndicator：贴屏幕右边缘的弧形滚动进度，只在滚动时出现 */
function ScrollIndicator({ progress, show, scrollable }: { progress: number; show: boolean; scrollable: boolean }) {
  if (!scrollable) return null;
  const r = 48.6;
  const c = 2 * Math.PI * r;
  const span = c * (84 / 360);
  const thumb = span * 0.34;
  const common = {
    cx: 50,
    cy: 50,
    r,
    fill: 'none',
    strokeWidth: 1.2,
    strokeLinecap: 'round' as const,
    transform: 'rotate(-42 50 50)',
  };
  return (
    <svg className={show ? 'm3-watch-scroll' : 'm3-watch-scroll is-idle'} viewBox="0 0 100 100" aria-hidden="true">
      <circle {...common} stroke="var(--md-watch-outline-variant)" strokeDasharray={`${span} ${c - span}`} />
      <circle
        {...common}
        stroke="var(--md-watch-on-surface-variant)"
        strokeDasharray={`${thumb} ${c - thumb}`}
        strokeDashoffset={-(span - thumb) * progress}
      />
    </svg>
  );
}

/** TransformingLazyColumn 等价物：离中心越远越小、越淡，并把进度交给 ScrollIndicator */
function TList({ children, bottom = '22%' }: { children: ReactNode; bottom?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const [scrollable, setScrollable] = useState(false);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    let idle = 0;
    const apply = () => {
      raf = 0;
      const mid = el.scrollTop + el.clientHeight / 2;
      const half = el.clientHeight / 2 || 1;
      for (const item of Array.from(el.children) as HTMLElement[]) {
        const d = Math.min(1, Math.abs(item.offsetTop + item.offsetHeight / 2 - mid) / half);
        item.style.transform = `scale(${(1 - 0.3 * d * d).toFixed(3)})`;
        item.style.opacity = (1 - 0.5 * d).toFixed(3);
      }
      const max = el.scrollHeight - el.clientHeight;
      setScrollable(max > 2);
      setProgress(max > 2 ? el.scrollTop / max : 0);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(apply);
      setActive(true);
      window.clearTimeout(idle);
      idle = window.setTimeout(() => setActive(false), 900);
    };
    apply();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.clearTimeout(idle);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [children]);

  return (
    <>
      <div ref={ref} className="m3-watch-list" style={{ paddingBottom: bottom }}>
        {children}
      </div>
      <ScrollIndicator progress={progress} show={active} scrollable={scrollable} />
    </>
  );
}

/** CircularProgressIndicator（分段变体）：12 段，按进度点亮 */
function Ring({ value, max }: { value: number; max: number }) {
  const n = 12;
  const gap = 5;
  const step = 360 / n;
  const filled = max > 0 ? Math.min(1, value / max) * n : 0;
  return (
    <svg className="m3-watch-ring" viewBox="0 0 100 100" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const part = i + 1 <= filled ? 1 : i < filled ? filled - i : 0;
        return (
          <path
            key={i}
            d={arcPath(i * step + gap / 2, (i + 1) * step - gap / 2, 44)}
            fill="none"
            stroke={part > 0 ? 'var(--md-watch-primary)' : 'var(--md-watch-surface-high)'}
            strokeWidth="6"
            strokeLinecap="round"
            opacity={part > 0 && part < 1 ? 0.55 : 1}
          />
        );
      })}
    </svg>
  );
}

export default function WatchFallback({ mode = 'full' }: WatchFallbackProps) {
  const { state, plugins, toasts, runAction } = useBoard();
  const [page, setPage] = useState(0);
  const [time, setTime] = useState(clock);
  const [diameter, setDiameter] = useState(416);
  const [draft, setDraft] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const pagerRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef(0);
  const lastToast = useRef<string | null>(null);

  // 手表端笔记：只支持打字。动作和数组字段都由插件声明（views.wear.composeAction）
  const composer = plugins?.plugins.find((p) => p.views?.wear?.composeAction);
  const composeAction = composer?.views?.wear?.composeAction;
  const composeDef = composer?.actions?.find((a) => a.name === composeAction);
  const composeField = composeDef ? Object.keys(composeDef.mutation.append ?? {})[0] : '';
  const composeRaw = composer && composeField ? state?.data[composer.id]?.[composeField] : undefined;
  const composeItems = Array.isArray(composeRaw) ? (composeRaw as Record<string, unknown>[]) : [];
  const pageNames = mode === 'full' && composeField ? [...PAGES, '笔记'] : PAGES;

  const saveDraft = () => {
    const text = draft.trim();
    if (!text || !composer || !composeAction) return;
    setDraft('');
    void runAction(composer.id, composeAction, { text }).catch(() => {});
  };

  useEffect(() => {
    const t = window.setInterval(() => setTime(clock()), 15000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setDiameter(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const goto = (i: number) => {
    pageRef.current = i;
    setPage(i);
    pagerRef.current?.scrollTo({ left: i * pagerRef.current.clientWidth, behavior: 'smooth' });
  };

  // 收到提醒：震动一下并跳到提醒页
  useEffect(() => {
    const latest = toasts[toasts.length - 1];
    if (!latest || latest.id === lastToast.current) return;
    lastToast.current = latest.id;
    if (latest.kind !== 'notify') return;
    navigator.vibrate?.(200);
    goto(2);
  }, [toasts]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      goto(Math.min(pageNames.length - 1, Math.max(0, pageRef.current + (e.key === 'ArrowRight' ? 1 : -1))));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pageNames.length]);

  const campusId = state?.layout.bindings.campus;
  const campus = campusId ? state?.data[campusId] : undefined;
  const courses = Array.isArray(campus?.todayCourses) ? (campus!.todayCourses as Record<string, unknown>[]) : [];
  const next = courses[0];
  const activity = state?.activity ?? [];
  const lastAction = [...activity].reverse().find((a) => a.kind === 'action');
  const lastNotify = [...activity].reverse().find((a) => a.kind === 'notify');
  const quick = plugins?.plugins.find((p) => p.views?.wear?.primaryAction);
  const quickAction = quick?.views?.wear?.primaryAction;
  const quickLabel = quick?.actions?.find((a) => a.name === quickAction)?.label;
  const wearText = quick && state ? resolveText(quick.views?.wear?.summary ?? '', buildContext(quick, state)) : '';
  const quickData = quick ? state?.data[quick.id] : undefined;
  const ml = Number(quickData?.todayMl ?? 0);
  const target = Number(quickData?.targetMl ?? 0);
  const fromName = lastNotify?.pluginId ? plugins?.plugins.find((p) => p.id === lastNotify.pluginId)?.name : undefined;
  const act = (pluginId: string, action: string) => {
    void runAction(pluginId, action).catch(() => {});
  };

  const face = (
    <div ref={rootRef} className={mode === 'mini' ? 'm3-watch is-mini' : 'm3-watch'}>
      <TimeText time={time} />

      <div
        ref={pagerRef}
        className="m3-watch-pager"
        onScroll={(e) => {
          const el = e.currentTarget;
          const x = el.scrollLeft / el.clientWidth;
          const i = Math.round(x);
          if (Math.abs(x - i) > 0.15) return; // 滑动 / 动画途中不改状态，避免打断滚动
          if (i !== pageRef.current) {
            pageRef.current = i;
            setPage(i);
          }
        }}
      >
        <section className="m3-watch-screen" aria-label="课表">
          <TList>
            <div className="m3-watch-item m3-watch-listhead m3-w-title-s m3-w-dim">{String(campus?.courseDayLabel ?? '课表')}</div>
            <div className="m3-watch-item m3-watch-card is-hero">
              <div className="m3-w-num-l m3-w-num">{next ? String(next.time).split('-')[0] : '--:--'}</div>
              <div className="m3-w-title-m">{next ? String(next.title) : '今天没有课'}</div>
              <div className="m3-watch-card-foot">
                <span className="m3-w-body-s m3-w-dim">{next ? String(next.room) : ' '}</span>
                <span className="m3-watch-chip m3-w-label-s">共 {courses.length} 节课</span>
              </div>
            </div>
            {courses.slice(1).map((c, i) => (
              <div key={i} className="m3-watch-item m3-watch-card">
                <div className="m3-w-num-xs m3-w-num">{String(c.time).split('-')[0]}</div>
                <div className="m3-w-title-s">{String(c.title)}</div>
                <div className="m3-w-body-s m3-w-dim">{String(c.room)}</div>
              </div>
            ))}
          </TList>
        </section>

        <section className="m3-watch-screen" aria-label="Copilot">
          <TList bottom="34%">
            <div className="m3-watch-item m3-watch-mark">
              <ThinkingMark state="done" size={Math.round(diameter * 0.2)} tile />
              <div className="m3-w-title-s m3-w-dim">Copilot</div>
            </div>
            <div className="m3-watch-item m3-watch-card">
              <div className="m3-w-label-s m3-w-dim">最近一次操作</div>
              <div className="m3-w-body-m m3-w-clamp-3">{lastAction?.text ?? wearText ?? '还没有记录'}</div>
            </div>
            {target > 0 ? (
              <div className="m3-watch-item m3-watch-card is-ring">
                <Ring value={ml} max={target} />
                <div>
                  <div className="m3-w-num-s m3-w-num">{ml}</div>
                  <div className="m3-w-label-s m3-w-dim">/ {target} ml</div>
                </div>
              </div>
            ) : null}
          </TList>
          {quick && quickAction && quickLabel ? (
            <button type="button" className="m3-watch-edge m3-w-label-l" onClick={() => act(quick.id, quickAction)}>
              {quickLabel}
            </button>
          ) : null}
        </section>

        <section className="m3-watch-screen" aria-label="提醒">
          <div className="m3-watch-static">
            <span className="m3-watch-badge" aria-hidden="true">
              <span className="material-symbols-rounded">water_drop</span>
            </span>
            <div className="m3-w-title-m m3-w-clamp-3">{lastNotify?.text ?? '暂时没有提醒'}</div>
            {fromName ? <div className="m3-w-label-s m3-w-dim">来自 {fromName}</div> : null}
            {lastNotify?.suggestAction ? (
              <div className="m3-watch-group">
                <button
                  type="button"
                  className="is-primary m3-w-label-m"
                  onClick={() => act(lastNotify.suggestAction!.pluginId, lastNotify.suggestAction!.action)}
                >
                  {lastNotify.suggestAction.label}
                </button>
                <button type="button" className="m3-w-label-m" onClick={() => goto(0)}>
                  稍后
                </button>
              </div>
            ) : null}
          </div>
        </section>

        {pageNames.length > PAGES.length ? (
          <section className="m3-watch-screen" aria-label="笔记">
            <div className="m3-watch-compose">
              <div className="m3-w-title-s">随手笔记</div>
              <input
                className="m3-watch-input"
                value={draft}
                maxLength={60}
                placeholder="打字记一条"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  saveDraft();
                }}
              />
              <button type="button" className="m3-watch-save" disabled={!draft.trim()} onClick={saveDraft}>
                保存
              </button>
              <div className="m3-watch-recent">
                {composeItems.slice(-2).reverse().map((item, i) => (
                  <div key={String(item.id ?? i)} className="m3-watch-recent-item">
                    {String(item.text ?? '')}
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null}
      </div>

      {/* EdgeButton 占用底边时隐藏页指示器 */}
      {page === 1 ? null : (
        <div className="m3-watch-pages">
          {pageNames.map((name, i) => (
            <button
              key={name}
              type="button"
              className={i === page ? 'm3-watch-page-dot is-on' : 'm3-watch-page-dot'}
              aria-label={name}
              aria-current={i === page}
              onClick={() => goto(i)}
            />
          ))}
        </div>
      )}
    </div>
  );

  return mode === 'mini' ? face : <div className="m3-watch-stage">{face}</div>;
}
