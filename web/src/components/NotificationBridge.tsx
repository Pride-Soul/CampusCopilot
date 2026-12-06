/**
 * 全局提醒桥：监听 Board 的新 Toast，把 kind=notify 的活动转成手机系统通知。
 * 页面在前台时不重复弹系统通知，仍由 ToastHost 显示应用内提示。
 */
import { useEffect, useRef } from 'react';
import { useBoard } from '../engine/board';
import {
  notificationsEnabled,
  notificationSupport,
  showReminderNotification,
} from '../pwa/notifications';

export default function NotificationBridge() {
  const { toasts } = useBoard();
  const seen = useRef(new Set<string>());

  useEffect(() => {
    for (const toast of toasts) {
      if (toast.kind !== 'notify' || seen.current.has(toast.id)) continue;
      seen.current.add(toast.id);

      if (!notificationsEnabled() || notificationSupport() !== 'granted') continue;
      // 前台不重复弹系统通知，但仍振动提醒；应用内由 ToastHost 展示文字
      navigator.vibrate?.(200);
      if (document.visibilityState === 'visible') continue;

      void showReminderNotification(toast.text, toast.id);
    }
  }, [toasts]);

  return null;
}
