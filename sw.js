// Service worker: cache-first, עם גרסה אחת.
//
// חובה בכל שינוי בכל קובץ באתר: להעלות את VERSION.
// קובץ חדש? להוסיף אותו גם ל-ASSETS.

const VERSION = '1.0.0';
const PREFIX = 'song-guide-';
const CACHE = `${PREFIX}${VERSION}`;

const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './js/app.js',
  './js/content.js',
  './js/storage.js',
  './js/ui.js',
  './js/audio.js',
  './js/guide.js',
  './js/tap-test.js',
  './js/worksheet.js',
  './js/settings.js',
  './fonts/heebo-hebrew.woff2',
  './fonts/heebo-latin.woff2',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

// במחשב המקומי (localhost) עובדים network-first, כדי ששינויים בקוד יופיעו מיד.
// גם אז יש נפילה למטמון, כך שאפשר לבדוק אופליין על ידי עצירת השרת.
const DEV = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // cache: 'reload' עוקף את מטמון ה-HTTP, כדי שגרסה חדשה תקבל קבצים טריים.
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function fromCache(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  if (request.mode === 'navigate') return cache.match('./index.html');
  return undefined;
}

async function fromNetwork(request) {
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy));
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (new URL(request.url).origin !== self.location.origin) return;

  if (DEV) {
    event.respondWith(fromNetwork(request).catch(async () => (await fromCache(request)) || Response.error()));
    return;
  }
  event.respondWith(
    fromCache(request).then((hit) => hit || fromNetwork(request))
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'GET_VERSION') event.ports[0]?.postMessage(VERSION);
});
