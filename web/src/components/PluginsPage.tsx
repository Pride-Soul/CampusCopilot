import { useState, type ReactNode } from 'react';
import { useBoard } from '../engine/board';
import CampusDataImport from './CampusDataImport';

export interface PluginsPageProps {
  /** 造插件卡（AI 生成），由 App 注入 D 的组件或兜底实现 */
  generator?: ReactNode;
}

export default function PluginsPage({ generator }: PluginsPageProps) {
  const { state, plugins, setPreset, setCards, setSchool } = useBoard();
  const [err, setErr] = useState('');
  const presets = plugins?.presets ?? [];
  const installed = plugins?.plugins ?? [];
  const providers = plugins?.providers ?? [];
  const schoolProviders = providers.filter((p) => p.provides === 'campus');
  const campusId = state?.layout.bindings.campus;
  const campus = campusId ? state?.data[campusId] : undefined;
  const school = providers.find((p) => p.id === campusId);
  const cards = state?.layout.cards ?? [];

  const run = (fn: () => Promise<void>) => {
    setErr('');
    void fn().catch((e: unknown) => setErr(e instanceof Error ? e.message : '操作失败'));
  };
  const toggle = (id: string) =>
    run(() => setCards(cards.includes(id) ? cards.filter((c) => c !== id) : [...cards, id]));
  const cycleSchool = () => {
    if (schoolProviders.length < 2) return;
    const i = schoolProviders.findIndex((p) => p.id === campusId);
    run(() => setSchool(schoolProviders[(i + 1) % schoolProviders.length].id));
  };

  return (
    <div className="m3-page">
      {err ? <div className="m3-inline-error">{err}</div> : null}

      <div className="m3-seg" role="group" aria-label="预设">
        {presets.map((pr) => (
          <button
            key={pr.id}
            type="button"
            className="m3-seg-btn"
            aria-pressed={pr.id === state?.layout.presetId}
            onClick={() => run(() => setPreset(pr.id))}
          >
            <span className="material-symbols-rounded" aria-hidden="true">
              {pr.icon ?? 'tune'}
            </span>
            {pr.name}
          </button>
        ))}
      </div>

      {generator}

      <section className="m3-widget" data-color="primary" aria-label="学校数据">
        <header className="m3-card-header">
          <span className="material-symbols-rounded" aria-hidden="true">
            school
          </span>
          <span className="m3-card-title">学校数据</span>
        </header>
        <div className="m3-school-name">{school?.name ?? '未选择学校'}</div>
        <p className="m3-metric-sub">
          {campus ? `${campus.weekLabel} · ${campus.calendar?.termLabel ?? ''}` : '学校数据包未就绪'}
        </p>
        <div className="m3-chip-row">
          {['校历', '课表', '成绩', '考试', '体育'].map((t) => (
            <span key={t} className="m3-chip">
              {t}
            </span>
          ))}
        </div>
        {campusId === 'hzau-core' ? (
          <CampusDataImport providerId={campusId} />
        ) : (
          <p className="m3-metric-sub">当前学校暂不支持导入真实数据。</p>
        )}
        {schoolProviders.length > 1 ? (
          <button type="button" className="m3-btn-tonal" onClick={cycleSchool}>
            更换学校
          </button>
        ) : null}
      </section>

      <div className="m3-section-head">
        <h2 className="m3-section-title">已安装 · {installed.length}</h2>
      </div>
      <div className="m3-installed">
        {installed.map((p) => {
          const on = cards.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              className={on ? 'm3-installed-card is-on' : 'm3-installed-card'}
              aria-pressed={on}
              onClick={() => toggle(p.id)}
            >
              <span className="m3-installed-main">
                <span className="material-symbols-rounded" aria-hidden="true">
                  {p.icon ?? 'widgets'}
                </span>
                <span className="m3-installed-name">{p.name}</span>
              </span>
              <span className="material-symbols-rounded" aria-hidden="true">
                {on ? 'check_circle' : 'add_circle'}
              </span>
            </button>
          );
        })}
      </div>
      {plugins?.errors?.length ? (
        <div className="m3-inline-error">
          {plugins.errors.map((e) => `${e.file}：${e.errors.join('、')}`).join('；')}
        </div>
      ) : null}
    </div>
  );
}
