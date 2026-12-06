/* LifeOS Service Worker：缓存应用壳，断网时仍能打开页面；接口与 SSE 一律不缓存。 */
const CACHE = 'lifeos-shell-v2';
const SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
];

// 读取构建后的 index.html，把带哈希的 JS/CSS 和字体一起放进缓存
async function precacheBuild(cache) {
  const res = await fetch('/index.html', { cache: 'reload' });
  if (!res.ok) return;
  const html = await res.text();
  const urls = new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]));

  for (const cssUrl of [...urls].filter((url) => url.endsWith('.css'))) {
    try {
      const css = await (await fetch(cssUrl)).text();
      for (const m of css.matchAll(/url\(["']?(\/assets\/[^"')]+)["']?\)/g)) urls.add(m[1]);
    } catch {
      // 单个 CSS 取不到不影响整体安装
    }
  }

  await Promise.all([...urls].map((url) => cache.add(url).catch(() => {})));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(SHELL);
      await precacheBuild(cache);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// 点击提醒通知：优先聚焦已打开的应用窗口，没有就重新打开
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windows) => {
        const existing = windows.find((client) => 'focus' in client);
        if (existing) return existing.focus();
        return self.clients.openWindow('/');
      }),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 只处理同源静态资源；/api 下的接口和 SSE 交给浏览器直连后端
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // 页面导航：网络优先，断网时回退到缓存的 index.html
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(CACHE).then((cache) => cache.put('/index.html', copy));
          }
          return res;
        })
        .catch(async () => {
          const cached = (await caches.match('/index.html')) || (await caches.match('/'));
          return (
            cached ||
            new Response('当前离线，请连接后端后重试', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          );
        }),
    );
    return;
  }

  // 静态资源：先用缓存，同时后台拉取新版本
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached || Response.error());
      return cached || network;
    }),
  );
});
