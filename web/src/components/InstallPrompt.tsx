/**
 * PWA 安装提示：
 * - iOS：Safari 没有安装 API，展示「分享 → 添加到主屏幕」引导；
 * - Android / Chromium：监听 beforeinstallprompt，点「安装」直接拉起系统安装框。
 * 关闭后写入 localStorage，不再打扰。
 */
import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'lifeos.install.dismissed';

function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIOS() {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export default function InstallPrompt() {
  const [ios] = useState(isIOS);
  // iOS 没有安装事件，直接在首帧判断，避免提示条晚一拍出现把页面顶下去
  const [visible, setVisible] = useState(
    () => ios && !isStandalone() && !localStorage.getItem(DISMISS_KEY),
  );
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (isStandalone() || localStorage.getItem(DISMISS_KEY)) return;

    // 手机/平板才提示；桌面浏览器不弹安装条
    const mobile = ios || window.matchMedia('(pointer: coarse)').matches;
    if (!mobile || ios) return;

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setVisible(true);
    };
    const onInstalled = () => {
      localStorage.setItem(DISMISS_KEY, '1');
      setVisible(false);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [ios]);

  if (!visible) return null;

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, '1');
    setVisible(false);
  };

  const install = async () => {
    if (!deferred) return;
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      if (choice.outcome === 'accepted') {
        localStorage.setItem(DISMISS_KEY, '1');
        setVisible(false);
      }
    } catch {
      // 用户取消或浏览器不再允许安装，保留提示让用户稍后再试
    }
    setDeferred(null);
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
      {ios ? null : (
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
