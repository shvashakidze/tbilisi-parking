// Service worker: აპი ინტერნეტის გარეშეც იხსნება.
const APP = 'tp-app-v2';
const LIBS = 'tp-libs';
const TILES = 'tp-tiles';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'shared.js', 'i18n.js', 'manifest.webmanifest', 'icons/icon-192.png'];
const MAX_TILES = 400;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => ![APP, LIBS, TILES].includes(k)).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// საკუთარი ფაილები: ჯერ ინტერნეტიდან (რომ განახლება მაშინვე მოვიდეს), ვერ მოხერხდა — ქეშიდან
async function networkFirst(req) {
  const cache = await caches.open(APP);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req, { ignoreSearch: true })) ||
      (req.mode === 'navigate' ? cache.match('index.html') : Response.error());
  }
}

// ბიბლიოთეკები და შრიფტები: ჯერ ქეშიდან
async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    await cache.put(req, res.clone());
    if (name === TILES) trim(cache);
  }
  return res;
}

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === location.origin) {
    if (u.pathname.includes('/api/')) return;
    e.respondWith(networkFirst(req));
  } else if (u.hostname === 'tile.openstreetmap.org') {
    e.respondWith(cacheFirst(req, TILES));
  } else if (u.hostname === 'unpkg.com' || u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') {
    e.respondWith(cacheFirst(req, LIBS));
  }
});

// შეტყობინებაზე დაჭერა აპს ხსნის
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => list.length ? list[0].focus() : self.clients.openWindow('./')));
});
