const CACHE_NAME = 'imglab_cache_v20261219';
const ASSETS_TO_CACHE = [
  '/',
  '/de',
  '/es',
  '/fr',
  '/hi',
  '/zh',
  '/manifest.json',
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/assets/css/style.css?v=20261219',
  '/assets/js/app.js?v=20261219',
  '/assets/js/modules/sticky-header.js?v=20261219',
  '/assets/js/modules/accordion.js?v=20261219',
  '/assets/js/modules/i18n.js?v=20261219',
  '/assets/js/modules/consent.js?v=20261219',
  '/assets/js/modules/vendor-loader.js?v=20261219',
  '/assets/js/modules/converter.js?v=20261219',
  '/assets/js/modules/search.js?v=20261219',
  '/assets/js/modules/crop-preview.js?v=20261219',
  '/assets/js/modules/watermark-preview.js?v=20261219',
  '/assets/js/workers/image-worker.js?v=20261219',
  '/assets/data/search-index.json?v=20261219',
  '/assets/fonts/inter-400.woff2',
  '/assets/fonts/inter-500.woff2',
  '/assets/fonts/inter-600.woff2',
  '/assets/fonts/inter-700.woff2',
  '/assets/fonts/inter-800.woff2',
];

const LOCALE_PREFIXES = ['de', 'es', 'fr', 'hi', 'zh'];

function getLocaleOfflineFallback(pathname) {
  const seg = pathname.split('/').filter(Boolean)[0];
  if (seg && LOCALE_PREFIXES.includes(seg)) {
    return '/' + seg;
  }
  return '/';
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.all(
        ASSETS_TO_CACHE.map((url) =>
          cache.add(url).catch((err) => {
            console.warn('SW precache skipped:', url, err);
          })
        )
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keyList) =>
        Promise.all(
          keyList.map((key) => {
            if (key !== CACHE_NAME) {
              return caches.delete(key);
            }
            return null;
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/_vercel/')) return;
  if (url.pathname.endsWith('.xml')) return;

  // 1. Cache-First for versioned & static assets under /assets/ (exact URL match, NO ignoreSearch)
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((networkResponse) => {
          if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // 2. Stale-While-Revalidate for HTML navigations with locale-aware offline fallback
  const acceptHeader = event.request.headers.get('accept') || '';
  const isNavigation =
    event.request.mode === 'navigate' || acceptHeader.includes('text/html');

  if (isNavigation) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cachedResponse) => {
          const networkPromise = fetch(event.request)
            .then((networkResponse) => {
              if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
                cache.put(event.request, networkResponse.clone());
              }
              return networkResponse;
            })
            .catch(() => null);

          if (cachedResponse) {
            event.waitUntil(networkPromise);
            return cachedResponse;
          }

          return networkPromise.then(async (networkResponse) => {
            if (networkResponse) return networkResponse;
            const localeFallback = getLocaleOfflineFallback(url.pathname);
            return (
              (await cache.match(localeFallback)) ||
              (await cache.match('/')) ||
              new Response('Offline', { status: 503, statusText: 'Service Unavailable' })
            );
          });
        })
      )
    );
    return;
  }

  // 3. Same-origin static root files (manifest.json, favicon.svg, apple-touch-icon.png, etc.)
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return networkResponse;
        })
        .catch(() => new Response('Offline', { status: 503, statusText: 'Service Unavailable' }));
    })
  );
});
