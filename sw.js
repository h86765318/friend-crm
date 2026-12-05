// sw.js — 好友小筆記 Service Worker（相對路徑，支援子路徑部署）
// - 預快取 app shell（cache-first）
// - 攔截 ./cal/{id}.ics?d=base64url(ics) 回傳 text/calendar（最先處理）
// - 導覽請求離線回傳 ./index.html
// - message 'SKIP_WAITING' → skipWaiting
const CACHE = 'friend-crm-v2';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './util.js',
  './store.js',
  './ui.js',
  './ics.js',
  './schema.js',
  './view-people.js',
  './view-person.js',
  './view-meetups.js',
  './view-settings.js',
  './manifest.webmanifest',
  './404.html',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(ASSETS.map(async url => {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res.ok) await cache.put(url, res);
      } catch { /* 個別檔案失敗（例如 PNG 尚未產生）不阻擋安裝 */ }
    }));
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('friend-crm-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function b64urlDecode(s) {
  let b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

const scopePath = new URL(self.registration.scope).pathname;

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 1) .ics 虛擬網址（最先處理，不經快取）
  if (url.pathname.startsWith(scopePath + 'cal/') && url.pathname.endsWith('.ics')) {
    event.respondWith((async () => {
      try {
        const d = url.searchParams.get('d') || '';
        if (!d || d.length > 200000) throw new Error('bad');
        const ics = b64urlDecode(d);
        if (!ics.startsWith('BEGIN:VCALENDAR')) throw new Error('bad');
        return new Response(ics, { status: 200, headers: {
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': 'inline; filename="meetup.ics"',
          'Cache-Control': 'no-store',
        } });
      } catch {
        return new Response('無法產生行事曆檔案', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  // 2) 導覽請求：快取的 index.html，失敗再網路
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(req);
        if (res.ok && (url.pathname === scopePath || url.pathname === scopePath + 'index.html')) cache.put('./index.html', res.clone());
        if (res.ok) return res;
        const cached = await cache.match('./index.html');
        return cached || res;
      } catch {
        return (await cache.match('./index.html')) || (await cache.match('./')) || new Response('離線中', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }

  // 3) 其他同源資源：cache-first
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch {
      return new Response('', { status: 504 });
    }
  })());
});
