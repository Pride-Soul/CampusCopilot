import { useEffect, useState } from 'react';
import { useBoard } from '../engine/board';

export interface AccountSheetProps {
  open: boolean;
  onClose(): void;
  onOpenSync(): void;
}

const DEVICES = [
  { key: 'pc', icon: 'computer', label: '电脑' },
  { key: 'mobile', icon: 'smartphone', label: '手机' },
  { key: 'watch', icon: 'watch', label: '手表' },
] as const;

/** 账号与设置：学校账号 / 同步与设备 / AI 模型（SPEC 11.5） */
export default function AccountSheet({ open, onClose, onOpenSync }: AccountSheetProps) {
  const { state, plugins, presence, connected, preview } = useBoard();
  const [model, setModel] = useState('');

  useEffect(() => {
    if (!open) return;
    let alive = true;
    fetch('/api/ai/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j) setModel(j.model ?? j.modelName ?? '');
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open]);

  if (!open) return null;
  const campusId = state?.layout.bindings.campus;
  const campus = campusId ? state?.data[campusId] : undefined;
  const school = plugins?.providers.find((p) => p.id === campusId);
  const syncText = preview
    ? '预览模式：数据来自浏览器本地示例'
    : connected
      ? `实时同步中 · ${presence.total} 台设备`
      : '实时连接中断，已切换为轮询';

  return (
    <div className="m3-sheet-scrim" onClick={onClose}>
      <div className="m3-sheet" role="dialog" aria-modal="true" aria-label="账号与设置" onClick={(e) => e.stopPropagation()}>
        <div className="m3-sheet-handle" />
        <section className="m3-sheet-block">
          <h3 className="m3-sheet-title">学校账号</h3>
          <p className="m3-metric-sub">
            {school?.name ?? '未选择学校'}
            {campus ? ` · ${campus.weekLabel}` : ''}
          </p>
          <p className="m3-metric-sub">学校数据由学校包提供，不需要登录教务系统。</p>
        </section>

        <section className="m3-sheet-block">
          <h3 className="m3-sheet-title">同步与设备</h3>
          <ul className="m3-list">
            {DEVICES.map((d) => (
              <li key={d.key} className="m3-list-row">
                <div className="m3-list-hit">
                  <span className="m3-list-main">
                    <span className="material-symbols-rounded" aria-hidden="true">
                      {d.icon}
                    </span>
                    <span className="m3-list-title">{d.label}</span>
                  </span>
                  <span className="m3-chip">{presence[d.key] > 0 ? '在线' : '未连接'}</span>
                </div>
              </li>
            ))}
          </ul>
          <p className="m3-metric-sub">{syncText}</p>
          <button type="button" className="m3-btn-tonal" onClick={onOpenSync}>
            扫码连接新设备
          </button>
        </section>

        <section className="m3-sheet-block">
          <h3 className="m3-sheet-title">AI 模型</h3>
          <p className="m3-metric-sub">
            {model ? `当前模型：${model}` : preview ? '预览模式未连接后端' : '由电脑端配置'}
          </p>
        </section>
      </div>
    </div>
  );
}
