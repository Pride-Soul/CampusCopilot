import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';

/**
 * 完整课表：点今日课程卡打开。版式参考「日在狮山」：
 * 周切换 + 星期/日期表头 + 左侧节次与时间 + 午休/晚休分隔 + 按课程名配色的课程块，点课程看详情。
 * 手机全屏，宽屏居中大面板；左右滑动或方向键切周，Esc / 返回键关闭。
 */

interface Course {
  id?: string;
  name: string;
  room?: string;
  teacher?: string;
  day: number;
  start: number;
  length?: number;
  weeks?: number[];
  credit?: number;
  assessment?: string;
}

const WEEK_CN = ['一', '二', '三', '四', '五', '六', '日'];
/** 课程块配色（底色 / 文字），按课程名哈希取色，同一门课每周颜色不变 */
const TONES: [string, string][] = [
  ['#D4F0C9', '#1E4D12'],
  ['#EFDDFD', '#4B2470'],
  ['#D6E6FF', '#123E73'],
  ['#FFE6AE', '#5A3D00'],
  ['#FFD9DE', '#6E1F2D'],
  ['#C8EEEA', '#0F4A44'],
  ['#FFE0C7', '#6A3410'],
  ['#E2E4FF', '#2B2F78'],
];

function tone(name: string): [string, string] {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
}

function weekday(d: Date): number {
  return d.getDay() === 0 ? 7 : d.getDay();
}

/** [1,2,3,5,7,9] → 1–3、5–9 单周 */
function weeksText(weeks: number[] | undefined): string {
  if (!weeks?.length) return '每周';
  const sorted = [...new Set(weeks)].sort((a, b) => a - b);
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    const step = sorted[i + 1] - sorted[i] === 2 ? 2 : 1;
    while (j + 1 < sorted.length && sorted[j + 1] - sorted[j] === step) j += 1;
    if (j === i) parts.push(`${sorted[i]}`);
    else parts.push(`${sorted[i]}–${sorted[j]}${step === 2 ? (sorted[i] % 2 ? ' 单' : ' 双') : ''}`);
    i = j + 1;
  }
  return `${parts.join('、')} 周`;
}

/** 节次 → 网格行号（表头占第 1 行，第 4、8 节后各插一条休息分隔） */
function rowOf(period: number): number {
  return period + 1 + (period > 4 ? 1 : 0) + (period > 8 ? 1 : 0);
}

export interface ScheduleViewProps {
  campus: Record<string, any>;
  onClose(): void;
}

export default function ScheduleView({ campus, onClose }: ScheduleViewProps) {
  const periods: string[][] = Array.isArray(campus.periods) ? campus.periods : [];
  const courses: Course[] = Array.isArray(campus.courses) ? campus.courses : [];
  const calendar = campus.calendar ?? {};
  const totalWeeks = Number(calendar.weeks) || 20;
  const current = Number(campus.week) || 0;
  const inTerm = current >= 1 && current <= totalWeeks;
  const [week, setWeek] = useState(inTerm ? current : 1);
  const [picked, setPicked] = useState<Course | null>(null);
  const [slide, setSlide] = useState<'left' | 'right' | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const go = (next: number) => {
    const w = Math.min(totalWeeks, Math.max(1, next));
    if (w === week) return;
    setSlide(w > week ? 'left' : 'right');
    setWeek(w);
    setPicked(null);
  };

  // 打开时压一条历史记录：手机的返回键 / 浏览器后退会关掉课表而不是离开页面
  useEffect(() => {
    history.pushState({ schedule: true }, '');
    const onPop = () => onClose();
    window.addEventListener('popstate', onPop);
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('popstate', onPop);
      document.body.style.overflow = prevOverflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const close = () => {
    if (history.state?.schedule) history.back();
    else onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (picked) setPicked(null);
        else close();
      } else if (e.key === 'ArrowLeft') go(week - 1);
      else if (e.key === 'ArrowRight') go(week + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const monday = useMemo(() => {
    const start = typeof calendar.teachingStart === 'string' ? new Date(`${calendar.teachingStart}T00:00:00`) : null;
    if (!start || Number.isNaN(start.getTime())) return null;
    const d = new Date(start);
    d.setDate(d.getDate() - (weekday(d) - 1) + (week - 1) * 7);
    return d;
  }, [calendar.teachingStart, week]);
  const dayDate = (day: number) => {
    if (!monday) return null;
    const d = new Date(monday);
    d.setDate(d.getDate() + day - 1);
    return d;
  };
  const md = (d: Date | null) => (d ? `${d.getMonth() + 1}/${d.getDate()}` : '');
  const range = monday ? `${md(dayDate(1))} – ${md(dayDate(7))}` : calendar.termLabel ?? '';
  const today = weekday(new Date());

  const thisWeek = courses.filter((c) => !c.weeks?.length || c.weeks.includes(week));
  const weekend = thisWeek.some((c) => c.day >= 6);
  const days = weekend ? 7 : 5;
  const slots = Math.max(
    8,
    periods.length,
    ...thisWeek.map((c) => c.start + (c.length || 1) - 1),
  );
  const lastRow = rowOf(slots);
  const timeOf = (c: Course) => {
    const s = periods[c.start - 1]?.[0];
    const e = periods[c.start + (c.length || 1) - 2]?.[1];
    return s && e ? `${s}–${e}` : '';
  };

  const onPointerDown = (e: PointerEvent) => {
    swipe.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: PointerEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? week + 1 : week - 1);
  };

  return (
    <div className="m3-tt-scrim" onClick={close}>
      <div
        className="m3-tt"
        role="dialog"
        aria-modal="true"
        aria-label="完整课表"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="m3-tt-top">
          <button ref={closeRef} type="button" className="m3-icon-btn" onClick={close} aria-label="关闭课表">
            <span className="material-symbols-rounded" aria-hidden="true">arrow_back</span>
          </button>
          <div className="m3-tt-heading">
            <div className="m3-tt-title">课表</div>
            <div className="m3-tt-term">{calendar.termLabel ?? ''}</div>
          </div>
          {inTerm && week !== current ? (
            <button type="button" className="m3-tt-today" onClick={() => go(current)}>
              回到本周
            </button>
          ) : null}
        </header>

        <div className="m3-tt-weeknav">
          <button
            type="button"
            className="m3-tt-arrow"
            onClick={() => go(week - 1)}
            disabled={week <= 1}
            aria-label="上一周"
          >
            <span className="material-symbols-rounded" aria-hidden="true">chevron_left</span>
          </button>
          <div className="m3-tt-week" aria-live="polite">
            <div className="m3-tt-week-num">
              第 {week} 周{week === current ? <span className="m3-tt-now">本周</span> : null}
            </div>
            <div className="m3-tt-week-range">{range}</div>
          </div>
          <button
            type="button"
            className="m3-tt-arrow"
            onClick={() => go(week + 1)}
            disabled={week >= totalWeeks}
            aria-label="下一周"
          >
            <span className="material-symbols-rounded" aria-hidden="true">chevron_right</span>
          </button>
        </div>

        <div className="m3-tt-scroll" onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
          {courses.length ? (
            <div
              key={week}
              className={`m3-tt-grid${slide ? ` is-from-${slide}` : ''}`}
              style={{
                gridTemplateColumns: `var(--tt-axis) repeat(${days}, minmax(0, 1fr))`,
                gridTemplateRows: `auto ${Array.from({ length: lastRow - 1 }, (_, i) => {
                  const r = i + 2;
                  return r === rowOf(4) + 1 || r === rowOf(8) + 1 ? 'var(--tt-break)' : 'var(--tt-row)';
                }).join(' ')}`,
              } as CSSProperties}
            >
              <div className="m3-tt-corner" style={{ gridRow: 1, gridColumn: 1 }} />
              {Array.from({ length: days }, (_, i) => {
                const day = i + 1;
                const isToday = week === current && day === today;
                return (
                  <div
                    key={day}
                    className={isToday ? 'm3-tt-day is-today' : 'm3-tt-day'}
                    style={{ gridRow: 1, gridColumn: day + 1 }}
                  >
                    <span className="m3-tt-day-name">{WEEK_CN[i]}</span>
                    <span className="m3-tt-day-date">{md(dayDate(day))}</span>
                  </div>
                );
              })}

              {Array.from({ length: slots }, (_, i) => {
                const p = i + 1;
                const t = periods[i];
                return (
                  <div key={p} className="m3-tt-period" style={{ gridRow: rowOf(p), gridColumn: 1 }}>
                    <span className="m3-tt-period-num">{p}</span>
                    {t ? (
                      <span className="m3-tt-period-time">
                        {t[0]}
                        <br />
                        {t[1]}
                      </span>
                    ) : null}
                  </div>
                );
              })}
              {slots > 4 ? (
                <div className="m3-tt-break" style={{ gridRow: rowOf(4) + 1, gridColumn: `1 / -1` }}>午休</div>
              ) : null}
              {slots > 8 ? (
                <div className="m3-tt-break" style={{ gridRow: rowOf(8) + 1, gridColumn: `1 / -1` }}>晚休</div>
              ) : null}

              {thisWeek
                .filter((c) => c.day >= 1 && c.day <= days)
                .map((c, i) => {
                  const [bg, fg] = tone(c.name);
                  const end = c.start + (c.length || 1) - 1;
                  return (
                    <button
                      key={c.id ?? `${c.name}-${c.day}-${c.start}-${i}`}
                      type="button"
                      className="m3-tt-course"
                      style={{
                        gridColumn: c.day + 1,
                        gridRow: `${rowOf(c.start)} / ${rowOf(end) + 1}`,
                        '--tt-bg': bg,
                        '--tt-fg': fg,
                      } as CSSProperties}
                      onClick={() => setPicked(c)}
                      aria-label={`${c.name}，周${WEEK_CN[c.day - 1]} ${timeOf(c)}，${c.room ?? ''}`}
                    >
                      <span className="m3-tt-course-name">{c.name}</span>
                      {c.room ? <span className="m3-tt-course-room">@{c.room}</span> : null}
                      <span className="m3-tt-course-time">{timeOf(c)}</span>
                    </button>
                  );
                })}
              {!thisWeek.length ? (
                <div className="m3-tt-free" style={{ gridRow: `2 / ${lastRow + 1}`, gridColumn: `2 / -1` }}>
                  这周没有课
                </div>
              ) : null}
            </div>
          ) : (
            <div className="m3-tt-empty">
              <span className="material-symbols-rounded" aria-hidden="true">calendar_month</span>
              <div className="m3-tt-empty-title">还没有课表</div>
              <div className="m3-tt-empty-sub">在「插件 → 学校数据」里登录教务系统导入</div>
              <button
                type="button"
                className="m3-btn-filled"
                onClick={() => {
                  onClose();
                  window.location.hash = 'plugins';
                }}
              >
                去导入
              </button>
            </div>
          )}
        </div>

        {picked ? (
          <div className="m3-tt-detail-scrim" onClick={() => setPicked(null)}>
            <div
              className="m3-tt-detail"
              role="dialog"
              aria-label={picked.name}
              onClick={(e) => e.stopPropagation()}
              style={{ '--tt-bg': tone(picked.name)[0], '--tt-fg': tone(picked.name)[1] } as CSSProperties}
            >
              <div className="m3-tt-detail-head">
                <span className="m3-tt-detail-dot" aria-hidden="true" />
                <h3 className="m3-tt-detail-name">{picked.name}</h3>
              </div>
              <dl className="m3-tt-detail-list">
                <div>
                  <dt><span className="material-symbols-rounded" aria-hidden="true">schedule</span>时间</dt>
                  <dd>
                    周{WEEK_CN[picked.day - 1]} 第 {picked.start}
                    {(picked.length || 1) > 1 ? `–${picked.start + (picked.length || 1) - 1}` : ''} 节
                    {timeOf(picked) ? ` · ${timeOf(picked)}` : ''}
                  </dd>
                </div>
                {picked.room ? (
                  <div>
                    <dt><span className="material-symbols-rounded" aria-hidden="true">location_on</span>地点</dt>
                    <dd>{picked.room}</dd>
                  </div>
                ) : null}
                {picked.teacher ? (
                  <div>
                    <dt><span className="material-symbols-rounded" aria-hidden="true">person</span>老师</dt>
                    <dd>{picked.teacher}</dd>
                  </div>
                ) : null}
                <div>
                  <dt><span className="material-symbols-rounded" aria-hidden="true">date_range</span>周次</dt>
                  <dd>{weeksText(picked.weeks)}</dd>
                </div>
                {picked.credit !== undefined || picked.assessment ? (
                  <div>
                    <dt><span className="material-symbols-rounded" aria-hidden="true">school</span>学分</dt>
                    <dd>
                      {picked.credit !== undefined ? `${picked.credit} 学分` : ''}
                      {picked.credit !== undefined && picked.assessment ? ' · ' : ''}
                      {picked.assessment ?? ''}
                    </dd>
                  </div>
                ) : null}
              </dl>
              <button type="button" className="m3-btn-tonal" onClick={() => setPicked(null)}>
                好的
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
