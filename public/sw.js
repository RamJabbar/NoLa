/**
 * NoLa Service Worker — Full Offline App Shell + Chunk Precaching
 *
 * Precache on install:
 * - Core app shells (/, /app, /app/offline/board, /app/dictionary, /app/speaking, /app/login)
 * - Manifest, real PNG icons, bundled dictionary (/data/langle.json)
 * - ALL /_next/static/* JS, CSS, and font URLs extracted directly from the HTML
 *   of every precached page so refreshing offline NEVER hits a ChunkLoadError!
 *
 * Explicitly NEVER cached (always network-only):
 * - Auth, classes, sessions, quizzes, attendance, AI APIs, Socket.IO
 */

const CACHE_NAME = 'nola-offline-v22';

const PRECACHE_PAGES = [
  '/',
  '/app',
  '/app/teacher',
  '/app/offline/board',
  '/app/dictionary',
  '/app/speaking',
  '/app/login',
  '/app/student/classes',
];

const PRECACHE_ASSETS = [
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/nola-logo.png',
  '/data/langle.json',
  '/wasm/nola_dsp.wasm',
  '/workers/pronunciation-worker.js',
  '/workers/on-device-llm-worker.js',
  '/worklets/pcm-capture-processor.js',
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
  '/api/admin',
  '/api/student',
  '/api/speaking',
];

function extractStaticUrlsFromHtml(html) {
  const found = new Set();
  const re = /\/_next\/static\/[A-Za-z0-9._\-/]+/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const clean = m[0].replace(/[\\",'>)]+$/g, '');
    if (clean.endsWith('.js') || clean.endsWith('.css') || clean.endsWith('.woff2') || clean.endsWith('.woff') || clean.endsWith('.png') || clean.endsWith('.svg')) {
      found.add(clean);
    }
  }
  return Array.from(found);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // 1. Cache static assets first
      await Promise.allSettled(
        PRECACHE_ASSETS.map(async (url) => {
          const res = await fetch(url, { cache: 'reload' }).catch(() => null);
          if (res && res.ok) await cache.put(url, res);
        })
      );

      // 2. Cache HTML pages AND extract every /_next/static/* chunk they depend on
      const chunkUrls = new Set();
      await Promise.allSettled(
        PRECACHE_PAGES.map(async (url) => {
          const res = await fetch(url, { cache: 'reload' }).catch(() => null);
          if (!res || !res.ok) return;
          const html = await res.clone().text().catch(() => '');
          await cache.put(url, res);
          for (const asset of extractStaticUrlsFromHtml(html)) {
            chunkUrls.add(asset);
          }
        })
      );

      // 3. Precache every discovered JS/CSS/font chunk so offline reload NEVER fails
      await Promise.allSettled(
        Array.from(chunkUrls).map(async (chunkUrl) => {
          const existing = await cache.match(chunkUrl);
          if (existing) return;
          const res = await fetch(chunkUrl).catch(() => null);
          if (res && res.ok) await cache.put(chunkUrl, res);
        })
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('nola-offline-') && key !== CACHE_NAME)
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
    body { font-family: system-ui, sans-serif; background: #FBF6EE; color: #0B1A33; margin: 0; padding: 2rem; display: grid; place-items: center; min-height: 100dvh; }
    main { max-width: 30rem; background: #fff; border: 1px solid #e5dfd5; border-radius: 1rem; padding: 1.5rem; box-shadow: 0 10px 30px rgba(11,26,51,0.08); }
    h1 { color: #c2410c; margin-top: 0; font-size: 1.3rem; }
    p, li { line-height: 1.6; color: #475569; font-size: 0.92rem; }
    a { display: inline-block; margin-top: 0.75rem; margin-right: 0.5rem; padding: 0.6rem 1rem; background: #c2410c; color: #fff; text-decoration: none; border-radius: 0.6rem; font-weight: 700; font-size: 0.85rem; }
  </style>
</head>
<body>
  <main>
    <h1>Koneksi Internet Terputus</h1>
    <p>Halaman ini belum tersimpan di cache perangkat. Anda tetap bisa membuka Papan Tulis Offline (WebRTC Hotspot), Kamus, dan Latihan Bicara.</p>
    <a href="/app/offline/board">Buka Papan Tulis Offline</a>
    <a href="/app" style="background:#0B1A33;">Kembali ke Beranda</a>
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

  // 1. Immutable hashed Next.js static chunks, icons, logo, manifest: CACHE-FIRST for instant offline reload
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/nola-logo.png' ||
    url.pathname === '/manifest.json'
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request)
            .then((response) => {
              if (response.ok) {
                const copy = response.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
              }
              return response;
            })
            .catch(() => caches.match(url.pathname).then((c) => c || Response.error()))
      )
    );
    return;
  }

  // 1b. Speaking MP3s (Supertonic 3 INT8): strictly LAZY — NEVER precached on install,
  // cached individually only after the user plays that exact sentence & voice.
  if (url.pathname.startsWith('/audio/speaking/')) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
      )
    );
    return;
  }

  // 1c. Live Pronunciation WASM / Worker / AudioWorklet: NETWORK-FIRST so rebuilt binaries
  // are never shadowed by stale cache, with cache fallback when completely offline.
  if (
    url.pathname.startsWith('/wasm/') ||
    url.pathname.startsWith('/workers/') ||
    url.pathname.startsWith('/worklets/')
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
        .catch(() => caches.match(request).then((cached) => cached || Response.error()))
    );
    return;
  }

  if (url.pathname === '/data/langle.json') {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()));
            }
            return response;
          })
      )
    );
    return;
  }

  // 2. Dictionary GET data: network-first, cache fallback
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

  // 3. Page navigations (including /, /app, /app/offline/board?classId=..., /app/teacher/class/*, /app/class/*)
  if (request.mode === 'navigate') {
    const isClassBoardRoute =
      url.pathname.startsWith('/app/teacher/class/') ||
      url.pathname.startsWith('/app/class/') ||
      url.pathname.startsWith('/app/offline/board');

    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            // Cache by clean pathname so ?classId=... reloads match offline!
            caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, copy));
          }
          return response;
        })
        .catch(async () => {
          // Try exact request -> clean pathname -> /app/offline/board (for class routes) -> /app
          const exact = await caches.match(request, { ignoreSearch: true });
          if (exact) return exact;
          const byPath = await caches.match(url.pathname);
          if (byPath) return byPath;
          if (isClassBoardRoute) {
            const boardShell = await caches.match('/app/offline/board');
            if (boardShell) return boardShell;
          }
          const appShell = await caches.match('/app');
          if (appShell) return appShell;
          return createHonestOfflineResponse();
        })
    );
  }
});
