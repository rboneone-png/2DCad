const CACHE = '2dcad-c54210864df8';
const FILES = ["./","manifest.webmanifest","icon-192.png","icon-512.png","THIRD_PARTY_NOTICES.txt","assets/index-CzdugvdU.js","assets/index-X17MRr5B.css","assets/worker-C41mfBKU.js","assets/__vite-browser-external-C4ToWCBA.js","assets/replicad_single-g5eiaENB.wasm"];
// 逐一下載並重試:一次全抓時,大檔案容易和頁面自己的下載衝突而整批失敗
async function store() {
  const c = await caches.open(CACHE);
  for (const f of FILES) {
    for (let i = 0; ; i++) {
      try { await c.add(f); break; } catch (err) {
        console.log('cache retry ' + f + ' ' + err.message);
        if (i === 4) throw err;
        await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
      }
    }
  }
  await self.skipWaiting();
}
self.addEventListener('install', (e) => e.waitUntil(store()));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((keys) => Promise.all(keys.filter((k) => k.startsWith('2dcad-') && k !== CACHE).map((k) => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  // 頁面先問網路 (才拿得到新版),離線時用快取;其他檔名帶雜湊,直接用快取
  if (request.mode === 'navigate') e.respondWith(fetch(request).catch(() => caches.match('./', { ignoreVary: true })));
  else e.respondWith(caches.match(request, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(request)));
});
