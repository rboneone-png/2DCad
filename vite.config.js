import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const occ = createRequire(import.meta.url).resolve('replicad-opencascadejs');
const wasmBytes = statSync(path.join(path.dirname(occ), 'replicad_single.wasm')).size;

/** 產生 service worker:首次開啟後把所有檔案存起來,之後離線也能用 */
function offline() {
  return {
    name: 'offline',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'THIRD_PARTY_NOTICES.txt',
        ...Object.keys(bundle).filter((f) => f !== 'index.html')];
      const version = createHash('sha256').update(files.join() + Object.values(bundle).map((b) => b.code || b.source || '').join()).digest('hex').slice(0, 12);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `const CACHE = '2dcad-${version}';
const FILES = ${JSON.stringify(files)};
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
`,
      });
    },
  };
}

export default {
  base: './',
  define: { __WASM_BYTES__: wasmBytes },
  plugins: [offline()],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
};
