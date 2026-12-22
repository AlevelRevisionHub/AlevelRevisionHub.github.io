// Revision Hub service worker: keeps the site working offline.
// Pages: try the network first (so updates show straight away). Offline, or after 4 seconds on a slow connection, use the saved copy.
// Note files (full-notes.js, more-notes.js): saved copy first. Their address changes whenever their content does.
// Fonts, KaTeX and the Firebase library: use the saved copy first.
// Account sign-in and saving (googleapis.com) are never cached.
const V = 'revhub-v2';
const SHELL = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const CDN = ['cdnjs.cloudflare.com', 'www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

// Daily reminder when the app is closed (only where the browser supports periodic background sync).
self.addEventListener('periodicsync', e => {
  if (e.tag !== 'revhub-remind') return;
  e.waitUntil((async () => {
    const c = await caches.open('revhub-state'), r = await c.match('remind');
    if (!r) return;
    const s = await r.json(), n = new Date();
    const day = n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
    const hhmm = String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0');
    if (!s.on || hhmm < s.t || s.last === day || s.studied === day) return;
    s.last = day;
    await c.put('remind', new Response(JSON.stringify(s)));
    await self.registration.showNotification('Time to revise 📚', { body: s.body, icon: 'icon-192.png', badge: 'icon-192.png', tag: 'revhub-daily' });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    const w = ws.find(x => x.url.startsWith(self.registration.scope));
    if (w) { w.navigate(self.registration.scope + '#plan'); return w.focus(); }
    return self.clients.openWindow('./#plan');
  }));
});

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== 'revhub-state').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (r.mode === 'navigate' && u.origin === location.origin) {
    if (!/\/(index\.html)?$/.test(u.pathname)) return;
    const net = fetch(r).then(res => {
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(V).then(c => c.put('./', copy))); }
      return res;
    });
    const saved = () => caches.match('./');
    const slow = new Promise(z => setTimeout(z, 4000)).then(saved).then(hit => hit || net);
    e.respondWith(Promise.race([net, slow]).catch(() => saved().then(hit => hit || Response.error())));
    return;
  }
  if (u.origin === location.origin && /\/(full|more)-notes\.js$/.test(u.pathname)) {
    e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => {
      if (res.ok) {
        const copy = res.clone();
        e.waitUntil(caches.open(V).then(async c => {
          for (const k of await c.keys()) if (new URL(k.url).pathname === u.pathname) await c.delete(k);
          await c.put(r, copy);
        }));
      }
      return res;
    })));
    return;
  }
  if (u.origin === location.origin || CDN.includes(u.hostname)) {
    if (u.hostname === 'fonts.googleapis.com' || CDN.includes(u.hostname) || SHELL.some(s => u.pathname.endsWith(s.replace('./', '/')))) {
      e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => {
        if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(V).then(c => c.put(r, copy)); }
        return res;
      })));
    }
  }
});
