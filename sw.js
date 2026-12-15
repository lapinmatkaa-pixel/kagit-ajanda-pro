/* Kağıt Ajanda Pro — Service Worker
 * Uygulama kabuğunu önbelleğe alır; tüm istekler önce önbellekten yanıtlanır.
 * Böylece ajanda internet olmadan %100 çalışır.
 */
const CACHE_NAME = 'kagit-ajanda-pro-v4';
const APP_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './js/db.js',
  './js/app.js',
  './manifest.json',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Sayfa gezinmeleri: her zaman önbellekteki uygulama kabuğunu ver.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match('./index.html');
      if (cached) return cached;
      try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok) {
          cache.put('./index.html', fresh.clone());
        }
        return fresh;
      } catch (error) {
        return new Response(
          '<!doctype html><html lang="tr"><meta charset="utf-8"><title>Çevrimdışı</title><body style="font-family:Georgia,serif;padding:2rem;background:#fbf4e2;color:#2e2a23"><h1>Kağıt Ajanda Pro</h1><p>Uygulama ilk kez yüklenirken internet bağlantısı gerekir. Lütfen bağlantını kontrol edip tekrar dene.</p></body></html>',
          { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
        );
      }
    })());
    return;
  }

  // Diğer aynı kaynaklı varlıklar: önbellek öncelikli, yoksa ağdan al ve sakla.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;

    try {
      const response = await fetch(request);
      if (response && response.ok && response.type === 'basic') {
        cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      const fallback = await cache.match(request, { ignoreSearch: true });
      if (fallback) return fallback;
      return new Response('Çevrimdışı içerik bulunamadı.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
