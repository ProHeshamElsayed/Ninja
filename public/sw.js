/* ============================================================
   نينجا — Service Worker (PWA)
   تخزين هيكل التطبيق للعمل بدون إنترنت مع تحديث تلقائي
   ============================================================ */
'use strict';

const VERSION = 'ninja-v1.0.2';
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;
const RUNTIME_CACHE = `${VERSION}-runtime`;

const PRECACHE = [
  '/',
  '/index.html',
  '/app.html',
  '/captain.html',
  '/admin.html',
  '/login.html',
  '/register.html',
  '/guide.html',
  '/404.html',
  '/manifest.webmanifest',
  '/assets/css/app.css',
  '/assets/js/core.js',
  '/assets/js/landing.js',
  '/assets/js/app.js',
  '/assets/js/captain.js',
  '/assets/js/admin.js',
  '/assets/js/auth.js',
  '/vendor/bootstrap/bootstrap.rtl.min.css',
  '/vendor/bootstrap/bootstrap.bundle.min.js',
  '/vendor/bootstrap-icons/bootstrap-icons.min.css',
  '/vendor/bootstrap-icons/fonts/bootstrap-icons.woff2',
  '/vendor/jquery/jquery.min.js',
  '/vendor/leaflet/leaflet.css',
  '/vendor/leaflet/leaflet.js',
  '/assets/fonts/cairo-arabic.woff2',
  '/assets/fonts/cairo-latin.woff2',
  '/assets/img/logo.svg',
  '/assets/img/icon-192.png',
  '/assets/img/icon-512.png',
  '/assets/img/favicon.png',
  '/assets/img/apple-touch-icon.png',
  '/assets/img/empty.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        Promise.all(
          PRECACHE.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => null)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !key.startsWith(VERSION))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data.type === 'CLEAR_CACHE') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    );
  }
});

function isCacheable(response) {
  return response && response.status === 200 && (response.type === 'basic' || response.type === 'cors');
}

function cachePut(cacheName, request, response) {
  if (!isCacheable(response)) return response;
  const copy = response.clone();
  caches.open(cacheName).then((cache) => cache.put(request, copy)).catch(() => {});
  return response;
}

/* ------------------------------ استراتيجيات ------------------------------ */
async function networkFirstPage(request) {
  try {
    const response = await fetch(request);
    if (isCacheable(response)) {
      const copy = response.clone();
      caches.open(PAGE_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
    }
    return response;
  } catch (err) {
    const cached = await caches.match(request);
    if (cached) return cached;
    const fallback =
      (await caches.match('/app.html')) ||
      (await caches.match('/index.html')) ||
      (await caches.match('/404.html'));
    return (
      fallback ||
      new Response('أنت غير متصل بالإنترنت حاليًا. حاول مرة أخرى عند عودة الاتصال.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      })
    );
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cached = await caches.match(request);
  const network = fetch(request)
    .then((response) => cachePut(cacheName, request, response))
    .catch(() => null);
  return cached || network || fetch(request);
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    return cachePut(cacheName, request, response);
  } catch (err) {
    return (
      (await caches.match('/assets/img/empty.svg')) ||
      new Response('', { status: 504, statusText: 'Offline' })
    );
  }
}

/* ------------------------------ الاعتراض ------------------------------ */
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/') || url.pathname.startsWith('/uploads/')) {
    return;
  }

  if (request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(networkFirstPage(request));
    return;
  }

  if (url.pathname.startsWith('/assets/fonts/') || /\.(woff2?|ttf|otf|eot)(\?.*)?$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  if (url.pathname.startsWith('/vendor/') || url.pathname.startsWith('/assets/') || url.pathname === '/manifest.webmanifest') {
    event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
    return;
  }

  event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
});
