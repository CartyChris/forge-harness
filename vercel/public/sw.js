/* Forge offline support for the deployed site. Only the app page and its icons are kept; /api and every other site go straight to the network.
   The page is always asked for fresh first (so a new deploy shows at once) and the kept copy is used when there is no connection or no answer in 4 s. */
const KEEP = 'forge-app-v1', SHELL = ['/', '/manifest.webmanifest', '/icon-180.png', '/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(KEEP).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => /^forge-app-/.test(n) && n !== KEEP).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url); if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api')) return;
  const page = r.mode === 'navigate' && (u.pathname === '/' || u.pathname === '/index.html'); if (!page && !SHELL.includes(u.pathname)) return;
  e.respondWith((async () => {
    const c = await caches.open(KEEP), key = page ? '/' : u.pathname; const old = () => c.match(key);
    const net = fetch(r).then(x => { if (x.ok && !x.redirected) c.put(key, x.clone()); return x; });
    const late = new Promise(ok => setTimeout(async () => { const x = await old(); if (x) ok(x); }, 4000));
    try { return await Promise.race([net, late]); } catch (err) { const x = await old(); if (x) return x; throw err; }
  })());
});
