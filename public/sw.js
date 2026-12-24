/**
 * NoLa Service Worker — Honest Offline Scope
 *
 * Supported offline (once loaded):
 * - Static app assets (/_next/static/*, /manifest.json)
 * - Bundled / cached dictionary lookups (GET /api/dictionary)
 * - Single-device teacher whiteboard, offline quiz, and speaking practice pages
 *
 * Explicitly NEVER cached (always network-only):
 * - Live Socket.IO sync (/socket.io)
 * - Auth sessions (/api/auth/*)
 * - Live classroom sessions & attendance (/api/sessions/*)
 * - Class Mading bulletin (/api/mading/*)
 * - Challenges, submissions, points, dashboard (/api/challenges/*, /api/submissions/*, /api/dashboard/*)
 * - Server-side AI calls (/api/ai/*)
 */


const CACHE_NAME = 'nola-offline-v15';

const PRECACHE_URLS = [
  '/app',
  '/app/offline/board',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/data/langle.json',
  '/app/dictionary',
  '/app/speaking',
];

const NEVER_CACHE_PREFIXES = [
  '/socket.io',
  '/api/auth',
  '/api/sessions',
  '/api/attendance',
  '/api/mading',
  '/api/challenges',
  '/api/submissions',
  '/api/dashboard',
  '/api/classes',
  '/api/materials',
  '/api/quizzes',
  '/api/ai',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          fetch(url)
            .then((response) => {
              if (response.ok) {
                return cache.put(url, response);
              }
              return undefined;
            })
            .catch(() => undefined)
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

function isNeverCachedPath(pathname) {
  return NEVER_CACHE_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function createHonestOfflineResponse() {
  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>NoLa — Sedang Offline</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #faf8f5; color: #1a1918; margin: 0; padding: 2rem; display: grid; place-items: center; min-height: 100dvh; }
    main { max-width: 30rem; background: #fff; border: 1px solid #e5dfd5; border-radius: 0.75rem; padding: 1.5rem; }
    h1 { color: #c2410c; margin-top: 0; font-size: 1.375rem; }
    p, li { line-height: 1.6; color: #4a4640; }
    a { display: inline-block; margin-top: 0.75rem; padding: 0.625rem 1rem; background: #c2410c; color: #fff; text-decoration: none; border-radius: 0.5rem; font-weight: 600; }
  </style>
</head>
<body>
  <main>
    <h1>Koneksi Internet Terputus</h1>
    <p>Halaman ini membutuhkan jaringan aktif. Sinkronisasi papan tulis langsung, Mading kelas, dan penyimpanan poin hanya tersedia saat online.</p>
    <p>Saat offline, Anda tetap dapat menggunakan fitur lokal yang sudah dimuat sebelumnya:</p>
    <ul>
      <li>Papan tulis Offline Mode via WebRTC (QR Hotspot, kuis, presensi, suara)</li>
      <li>Kamus bahasa offline</li>
      <li>Latihan pelafalan</li>
    </ul>
    <a href="/app/offline/board">Buka Papan Tulis Offline</a>
    <a href="/app" style="background:#0B1A33;margin-left:0.5rem;">Kembali ke Beranda</a>
  </main>
</body>
</html>`;

  return new Response(html, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isNeverCachedPath(url.pathname)) return;

  // 1. Static assets: network-first with cache fallback so dev/rebuilds never serve stale chunks
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.json'
  ) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((c) => c || Response.error()))
    );
    return;
  }

  if (url.pathname === '/data/langle.json') {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok) caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()));
      return response;
    })));
    return;
  }

  // 2. Dictionary GET data: network-first, cache fallback for honest offline lookup
  if (url.pathname.startsWith('/api/dictionary')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then(
            (cached) =>
              cached ||
              new Response(
                JSON.stringify({
                  offline: true,
                  error: 'Offline: data kamus belum tersimpan di cache perangkat.',
                  customEntries: [],
                  bundledEntries: [],
                  totalBundled: 0,
                }),
                {
                  status: 503,
                  headers: { 'Content-Type': 'application/json; charset=utf-8' },
                }
              )
          )
        )
    );
    return;
  }

  // 3. Offline-capable page navigations: network-first, fall back to cached shell or honest offline page
  if (request.mode === 'navigate') {
    if (url.pathname !== '/app' && !url.pathname.startsWith('/app/')) return;

    const isOfflineCapableRoute =
      url.pathname === '/app' ||
      url.pathname.startsWith('/app/offline/board') ||
      url.pathname.startsWith('/app/dictionary') ||
      url.pathname.startsWith('/app/speaking');

    const isClassBoardRoute =
      url.pathname.startsWith('/app/teacher/class/') ||
      url.pathname.startsWith('/app/class/');

    if (!isOfflineCapableRoute && !isClassBoardRoute) {
      event.respondWith(
        fetch(request).catch(() => createHonestOfflineResponse())
      );
      return;
    }

    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches
            .match(isClassBoardRoute ? '/app/offline/board' : request)
            .then((cached) => cached || caches.match('/app/offline/board'))
            .then((cached) => cached || createHonestOfflineResponse())
        )
    );
  }
});
