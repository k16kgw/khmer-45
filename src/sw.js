/* Khmer 45 Service Worker。ビルド時に版とファイル一覧を埋め込む。 */
const VERSION = '__VERSION__';
const FILES = ['__FILES__'];
const PREFIX = `khmer-45:${new URL(self.registration.scope).pathname}:`;
const APP = `${PREFIX}app:${VERSION}`;
const AUDIO = `${PREFIX}audio`;

self.addEventListener('install', (e) => {
  // 新しい版は待機し、利用者が画面で更新を選んだときに切り替える。
  e.waitUntil(caches.open(APP).then((c) => c.addAll(FILES.map((f) => new Request(new URL(f, self.registration.scope), { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // 自分のアプリの古い版だけを消す。保存済み音声と、同じオリジンの他アプリは残す。
    for (const k of await caches.keys()) if (k.startsWith(`${PREFIX}app:`) && k !== APP) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url), scope = new URL(self.registration.scope);
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length);
  if (path.startsWith('audio/')) { e.respondWith(audio(request, url)); return; }
  if (request.mode === 'navigate' && (path === '' || path === 'index.html')) { e.respondWith(app(new URL('index.html', scope).href, request)); return; }
  if (FILES.includes(path)) e.respondWith(app(url.origin + url.pathname, request));
});

async function app(key, request) {
  const c = await caches.open(APP);
  return (await c.match(key)) ?? fetch(request);
}

/** 保存済み音声を返す。Safari は Range を必ず使うため、206 を自分で組み立てる。 */
async function audio(request, url) {
  const hit = await (await caches.open(AUDIO)).match(url.origin + url.pathname);
  if (!hit) return fetch(request);
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  if (!range || (!range[1] && !range[2])) return hit;
  const buf = await hit.arrayBuffer(), size = buf.byteLength;
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
  });
}
