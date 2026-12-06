import { useEffect, useState } from 'react';
import { useBoard } from '../engine/board';
import { apiUrl } from '../api/client';
import { PHONE_AI } from '../engine/phoneAi';
import {
  canPromptInstall,
  isIOS,
  isStandalone,
  promptInstall,
  subscribeInstall,
} from '../pwa/install';
import {
  disableNotifications,
  enableNotifications,
  notificationsEnabled,
  notificationSupport,
  showReminderNotification,
  type NotifyState,
} from '../pwa/notifications';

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
  const { state, plugins, presence, connected, preview, local, phone } = useBoard();
  const [model, setModel] = useState('');
  const [canInstall, setCanInstall] = useState(canPromptInstall);
  const [notifyState, setNotifyState] = useState<NotifyState>(notificationSupport);
  const [notifyOn, setNotifyOn] = useState(notificationsEnabled);

  useEffect(() => subscribeInstall(() => setCanInstall(canPromptInstall())), []);

  useEffect(() => {
    if (!open) return;
    setNotifyState(notificationSupport());
    setNotifyOn(notificationsEnabled());
  }, [open]);

  useEffect(() => {
    if (!open || local) return;
    let alive = true;
    fetch(apiUrl('/api/ai/status'))
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j) setModel(j.model ?? j.modelName ?? '');
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, local]);

  if (!open) return null;
  const installed = local || isStandalone();
  const ios = isIOS();
  const campusId = state?.layout.bindings.campus;
  const campus = campusId ? state?.data[campusId] : undefined;
  const school = plugins?.providers.find((p) => p.id === campusId);
  const syncText = phone?.server && !phone.live
    ? `正在连接 ${phone.server}，连上前先显示本机数据`
    : local ? '数据保存在本机。扫电脑上的二维码，或填入服务地址，即可与电脑、手表实时同步。' : preview
    ? '预览模式：数据来自浏览器本地示例'
    : connected
      ? `实时同步中 · ${presence.total} 台设备${phone?.server ? ` · ${phone.server}` : ''}`
      : '实时连接中断，已切换为轮询';
  const notifyText =
    notifyState === 'unsupported'
      ? '当前浏览器不支持系统通知。'
      : notifyState === 'insecure'
        ? '当前地址不是 HTTPS 或 localhost，浏览器不会允许通知。'
        : notifyState === 'ios-install'
          ? 'iOS 需先「添加到主屏幕」，再开启通知。'
          : notifyState === 'denied'
            ? '通知权限已被拒绝，请在浏览器站点设置中允许。'
            : notifyState === 'granted'
              ? notifyOn
                ? '已开启：应用在后台时，新提醒会进入系统通知栏。'
                : '权限已开启，但应用通知开关关闭。'
              : '开启后，应用在后台时，下课喝水等提醒会进入系统通知栏。';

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
          <p className="m3-metric-sub">真实数据由你本人在学校官网登录后导入；应用不会保存账号密码。</p>
          <button
            type="button"
            className="m3-btn-tonal"
            onClick={() => {
              onClose();
              window.location.hash = '#plugins';
            }}
          >
            去导入真实数据
          </button>
        </section>

        <section className="m3-sheet-block">
          <h3 className="m3-sheet-title">同步与设备</h3>
          {!local && <ul className="m3-list">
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
          </ul>}
          <p className="m3-metric-sub">{syncText}</p>
          {!local && !phone && <button type="button" className="m3-btn-tonal" onClick={onOpenSync}>
            扫码连接新设备
          </button>}
          {phone && window.CampusPhoneShell ? (
            <div className="m3-btn-row">
              <button
                type="button"
                className="m3-btn-filled"
                onClick={() => {
                  onClose();
                  window.CampusPhoneShell?.scanDataSync();
                }}
              >
                <span className="material-symbols-rounded" aria-hidden="true">qr_code_scanner</span>
                扫码连接电脑
              </button>
              <button
                type="button"
                className="m3-btn-tonal"
                onClick={() => {
                  onClose();
                  window.CampusPhoneShell?.openDataSync();
                }}
              >
                {phone.server ? '同步到本机' : '输入地址'}
              </button>
            </div>
          ) : null}
          {phone?.server ? (
            <button type="button" className="m3-btn-tonal" onClick={phone.disconnect}>
              断开实时同步
            </button>
          ) : null}
        </section>

        <section className="m3-sheet-block">
          <h3 className="m3-sheet-title">安装应用</h3>
          <p className="m3-metric-sub">
            {installed
              ? '当前已作为独立应用运行'
              : ios
                ? 'iOS：Safari 分享 → 添加到主屏幕'
                : canInstall
                  ? '安装后可全屏启动，离线也能打开'
                  : '在浏览器菜单中选择「安装应用」'}
          </p>
          {!installed && canInstall ? (
            <button
              type="button"
              className="m3-btn-tonal"
              onClick={() => {
                void promptInstall().then(() => setCanInstall(canPromptInstall()));
              }}
            >
              安装到设备
            </button>
          ) : null}
        </section>

        <section className="m3-sheet-block">
          <h3 className="m3-sheet-title">提醒通知</h3>
          <p className="m3-metric-sub">{notifyText}</p>
          {notifyState === 'default' || notifyState === 'granted' ? (
            <button
              type="button"
              className={notifyOn ? 'm3-btn-tonal' : 'm3-btn-filled'}
              onClick={() => {
                void (async () => {
                  if (notifyOn) {
                    disableNotifications();
                    setNotifyOn(false);
                    return;
                  }
                  const next = await enableNotifications();
                  setNotifyState(next);
                  setNotifyOn(notificationsEnabled());
                })();
              }}
            >
              {notifyOn ? '关闭通知' : '开启通知'}
            </button>
          ) : null}
          {notifyOn ? (
            <button
              type="button"
              className="m3-btn-tonal"
              onClick={() => {
                void showReminderNotification('这是一条测试提醒', `test-${Date.now()}`);
                navigator.vibrate?.(200);
              }}
            >
              发送测试通知
            </button>
          ) : null}
        </section>

        <section className="m3-sheet-block">
          <h3 className="m3-sheet-title">AI 模型</h3>
          <p className="m3-metric-sub">
            {model ? `当前模型：${model}` : local ? (PHONE_AI ? `当前模型：${PHONE_AI.model}（手机内置）` : 'AI 功能可在 CampusCopilot 网页端使用') : preview ? '预览模式未连接后端' : '由电脑端配置'}
          </p>
        </section>
      </div>
    </div>
  );
}
