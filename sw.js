// 画面の部品だけを保存し、サーバーが止まっていても開けるようにする。
// 音源は扱わない（IndexedDB にあり、この処理を通らない）。
const CACHE = 'spoootify-0.3.0-emerald-v5-chords';
const FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './sonaris-64.png',
  './sonaris-192.png',
  './sonaris-512.png',
  './src/player.css',
  // 検索欄を一覧へ移動した版もオフライン用に更新
  './src/main.js',
  './src/library.js',
  './src/queue.js',
  './src/sheets.js',
  './src/estimate.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith('spoootify-') && name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// 通信できるときは常に新しい画面を使い、できないときだけ保存した画面を返す。
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (
    request.method !== 'GET' ||
    new URL(request.url).origin !== self.location.origin
  )
    return;
  event.respondWith(
    fetch(request).catch(
      async () =>
        (await caches.match(request, { ignoreSearch: true })) ??
        Response.error(),
    ),
  );
});
