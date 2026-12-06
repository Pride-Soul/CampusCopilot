import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { ANDROID_LOCAL } from './engine/phone';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// 只在生产构建注册 Service Worker，避免开发时缓存 Vite 模块导致热更新失效；
// 局域网 HTTP 下注册会因非安全上下文失败，浏览器会自动忽略。
if (!ANDROID_LOCAL && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
