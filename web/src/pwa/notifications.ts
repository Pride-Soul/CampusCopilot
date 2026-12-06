/**
 * 手机端系统通知：把服务端已有的 notify 活动（如下课喝水）推到通知栏。
 * 不新建提醒、不轮询；只在浏览器允许且用户开启时显示。
 */
import { isIOS, isStandalone } from './install';

const ENABLED_KEY = 'lifeos.notify.enabled';

export type NotifyState =
  | NotificationPermission
  | 'unsupported'
  | 'insecure'
  | 'ios-install';

export function notificationSupport(): NotifyState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  // 通知和 Service Worker 都要求安全上下文；局域网 HTTP 不会弹权限
  if (!window.isSecureContext) return 'insecure';
  // iOS 16.4+ 只有“添加到主屏幕”后的独立窗口才能申请通知权限
  if (isIOS() && !isStandalone()) return 'ios-install';
  return Notification.permission;
}

export function notificationsEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

export function disableNotifications(): void {
  try {
    localStorage.setItem(ENABLED_KEY, '0');
  } catch {
    /* 隐私模式下写不进去时忽略 */
  }
}

/** 申请权限并打开应用内开关；返回最新状态供设置面板展示。 */
export async function enableNotifications(): Promise<NotifyState> {
  const state = notificationSupport();
  if (state !== 'default' && state !== 'granted') return state;

  if (state === 'default') {
    try {
      const result = await Notification.requestPermission();
      if (result !== 'granted') return result;
    } catch {
      return 'unsupported';
    }
  }

  try {
    localStorage.setItem(ENABLED_KEY, '1');
  } catch {
    /* 写不进去也仍然返回 granted，通知本次可用 */
  }
  return 'granted';
}

/**
 * 显示系统通知。优先走 Service Worker（Android/iOS PWA 更可靠），
 * 开发环境没有 SW 时退回页面 Notification。
 */
export async function showReminderNotification(text: string, tag: string): Promise<void> {
  if (!notificationsEnabled() || notificationSupport() !== 'granted') return;

  const options: NotificationOptions & { vibrate?: number[] } = {
    body: text,
    icon: '/icon-192.png',
    tag: `lifeos-reminder-${tag}`,
    data: { url: '/' },
    vibrate: [200, 100, 200],
  };

  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration) {
      await registration.showNotification('LifeOS 提醒', options);
      return;
    }
  } catch {
    // 继续尝试页面级通知
  }

  try {
    new Notification('LifeOS 提醒', options);
  } catch {
    // iOS 非独立窗口等场景只支持 Service Worker 通知
  }
}
