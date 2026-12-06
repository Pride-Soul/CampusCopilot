/**
 * PWA 安装提示：
 * - iOS：Safari 没有安装 API，展示「分享 → 添加到主屏幕」引导；
 * - Android / Chromium：beforeinstallprompt 可用时显示「安装」按钮。
 * 关闭后写入 localStorage，不再打扰；账号设置里仍保留安装入口。
 */
import { useEffect, useState } from 'react';
import {
  canPromptInstall,
  isIOS,
  isStandalone,
  promptInstall,
  subscribeInstall,
} from '../pwa/install';

const DISMISS_KEY = 'lifeos.install.dismissed';

function dismissed() {
  return localStorage.getItem(DISMISS_KEY) === '1';
}

export default function InstallPrompt() {
  const [ios] = useState(isIOS);
  // iOS 没有安装事件，直接在首帧判断，避免提示条晚一拍出现把页面顶下去
  const [visible, setVisible] = useState(
    () => ios && !isStandalone() && !dismissed(),
  );
  const [canInstall, setCanInstall] = useState(canPromptInstall);

  useEffect(() => {
    if (isStandalone() || dismissed() || ios) return;
    // 手机/平板才提示；桌面浏览器不弹安装条
    if (!window.matchMedia('(pointer: coarse)').matches) return;

    const update = () => {
      const available = canPromptInstall();
      setCanInstall(available);
      if (available) setVisible(true);
    };
    update();
    return subscribeInstall(update);
  }, [ios]);

  if (!visible) return null;

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, '1');
    setVisible(false);
  };

  const install = async () => {
    if (await promptInstall()) {
      localStorage.setItem(DISMISS_KEY, '1');
      setVisible(false);
    } else {
      setCanInstall(canPromptInstall());
    }
  };

  return (
    <aside className="m3-install" role="note">
      <span className="m3-icon-chip" aria-hidden="true">
        <span className="material-symbols-rounded">{ios ? 'ios_share' : 'install_mobile'}</span>
      </span>
      <div className="m3-install-main">
        <p className="m3-install-title">{ios ? '把 LifeOS 添加到主屏幕' : '安装 LifeOS 应用'}</p>
        <p className="m3-install-text">
          {ios ? '点浏览器的分享，再选「添加到主屏幕」。' : '像原生应用一样，从桌面直接打开。'}
        </p>
      </div>
      {ios || !canInstall ? null : (
        <button type="button" className="m3-btn-filled m3-install-action" onClick={() => void install()}>
          安装
        </button>
      )}
      <button type="button" className="m3-icon-btn" aria-label="关闭安装提示" onClick={dismiss}>
        <span className="material-symbols-rounded">close</span>
      </button>
    </aside>
  );
}
