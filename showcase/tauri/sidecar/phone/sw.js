// Keeps the page itself on the phone, so it opens (and says so) when the PC can't be reached. Nothing said is ever kept.
const KEEP = 'jarvis-2', PAGE = ['/', '/app.js', '/app.css', '/rec.js', '/saira-400.woff2', '/saira-600.woff2', '/michroma.woff2', '/icon-180.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(KEEP).then((c) => c.addAll(PAGE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((l) => Promise.all(l.filter((k) => k !== KEEP).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || !PAGE.includes(u.pathname)) return;
  e.respondWith(fetch(e.request, { signal: AbortSignal.timeout(5000) }).then((r) => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(KEEP).then((k) => k.put(u.pathname, c))); } return r; }).catch(() => caches.match(u.pathname).then((r) => r ?? Response.error())));
});
