/**
 * 今日页顶部：一排关键数字 + 快捷操作。
 * - 数字只取看板上已有插件的数据，插件不在就不显示那一格。
 * - 快捷操作滚到对应小组件并聚焦它的输入框；「问 Copilot」宽屏聚焦右侧输入框，手机进 Copilot 页。
 */
import type { AppState } from '../../../shared/types';
import { useBoard } from '../engine/board';

interface Stat {
  id: string;
  label: string;
  value: string;
  unit?: string;
  sub?: string;
  /** 需要注意（截止、超支） */
  warn?: boolean;
}

type Data = Record<string, any>;

function buildStats(state: AppState): Stat[] {
  const cards = new Set(state.layout.cards);
  const campusId = state.layout.bindings?.campus;
  const campus: Data = (campusId && state.data[campusId]) || {};
  const out: Stat[] = [];

  if (cards.has('campus-schedule') && campus.todayCount !== undefined) {
    const first = Array.isArray(campus.todayCourses) ? campus.todayCourses[0] : undefined;
    out.push({
      id: 'courses',
      label: `${campus.courseDayLabel ?? '今天'}的课`,
      value: String(campus.todayCount),
      unit: '节',
      sub: first ? `首节 ${String(first.time).split('–')[0]} · ${first.room ?? ''}` : '没有课，好好休息',
    });
  }

  const todo: Data | undefined = cards.has('todo') ? state.data.todo : undefined;
  if (todo && Array.isArray(todo.items)) {
    const open = todo.items.filter((t: Data) => !t.done);
    out.push({
      id: 'todo',
      label: '未完成待办',
      value: String(open.length),
      unit: '项',
      sub: open.length ? `${open[0].title}${open[0].due ? ` · ${open[0].due}` : ''}` : '全部完成啦',
      warn: open.length > 0,
    });
  }

  const expense: Data | undefined = cards.has('expense') ? state.data.expense : undefined;
  if (expense && typeof expense.monthTotal === 'number') {
    const budget = Number(expense.budget) || 0;
    const left = budget ? Math.round(((budget - expense.monthTotal) / budget) * 100) : null;
    out.push({
      id: 'expense',
      label: '本月支出',
      value: `¥${expense.monthTotal % 1 ? expense.monthTotal.toFixed(1) : expense.monthTotal}`,
      sub: budget ? `预算 ¥${budget} · ${left! >= 0 ? `剩 ${left}%` : '已超支'}` : undefined,
      warn: left !== null && left < 10,
    });
  }

  if (cards.has('campus-exams') && Array.isArray(campus.upcomingExams) && campus.upcomingExams.length) {
    const next = campus.upcomingExams[0];
    const days = String(next.countdown ?? '').match(/\d+/)?.[0];
    out.push({
      id: 'exam',
      label: '最近考试',
      value: days ?? '—',
      unit: days ? '天' : undefined,
      sub: next.course,
      warn: days !== undefined && Number(days) <= 7,
    });
  }
  return out;
}

export function TodayStats() {
  const { state } = useBoard();
  if (!state) return null;
  const stats = buildStats(state);
  if (!stats.length) return null;
  return (
    <section className="m3-stats" aria-label="今日概览" data-count={stats.length}>
      {stats.map((s) => (
        <div key={s.id} className="m3-stat" data-stat={s.id}>
          <div className="m3-stat-label">{s.label}</div>
          <div className="m3-stat-value">
            {s.value}
            {s.unit ? <span className="m3-stat-unit">{s.unit}</span> : null}
          </div>
          {s.sub ? <div className={s.warn ? 'm3-stat-sub is-warn' : 'm3-stat-sub'}>{s.sub}</div> : null}
        </div>
      ))}
    </section>
  );
}

/** 滚到某个小组件，聚焦它的第一个输入框并闪一下 */
function focusWidget(pluginId: string) {
  const cell = document.querySelector<HTMLElement>(`.m3-cell[data-plugin="${pluginId}"]`);
  if (!cell) return false;
  cell.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const input = cell.querySelector<HTMLElement>('input, textarea, select');
  window.setTimeout(() => input?.focus({ preventScroll: true }), 350);
  cell.classList.remove('is-spotlit');
  void cell.offsetWidth;
  cell.classList.add('is-spotlit');
  return true;
}

export function QuickActions({ wide }: { wide: boolean }) {
  const { state, plugins } = useBoard();
  if (!state) return null;
  const cards = new Set(state.layout.cards);
  const icon = (id: string, fallback: string) => plugins?.plugins.find((p) => p.id === id)?.icon ?? fallback;

  const items: { id: string; label: string; icon: string; run(): void }[] = [];
  if (cards.has('expense')) items.push({ id: 'expense', label: '记一笔', icon: icon('expense', 'payments'), run: () => focusWidget('expense') });
  if (cards.has('todo')) items.push({ id: 'todo', label: '加待办', icon: icon('todo', 'checklist'), run: () => focusWidget('todo') });
  items.push({
    id: 'copilot',
    label: '问 Copilot',
    icon: 'hub',
    run: () => {
      const input = wide ? document.querySelector<HTMLInputElement>('.m3-side-panel .m3-chat-input input') : null;
      if (input) input.focus();
      else window.location.hash = 'copilot';
    },
  });

  return (
    <section className="m3-quick" aria-label="快捷操作">
      <h2 className="m3-quick-title">快捷操作</h2>
      <div className="m3-quick-list">
        {items.map((it) => (
          <button key={it.id} type="button" className="m3-quick-btn" onClick={it.run}>
            <span className="m3-quick-icon" aria-hidden="true">
              <span className="material-symbols-rounded">{it.icon}</span>
            </span>
            <span className="m3-quick-label">{it.label}</span>
            <span className="material-symbols-rounded m3-quick-chevron" aria-hidden="true">
              chevron_right
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
