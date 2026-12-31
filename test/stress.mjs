// 版面組合壓力測試:隨機組合新增視圖、分頁、紙張等,檢查版面規則
// 用法:node test/stress.mjs [次數] [STEP 檔…]   (不給檔案時用範例零件)
import fs from 'node:fs';
import { makeCylinder } from 'replicad';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { loadStep, project, sectionView } from '../src/kernel.js';
import { autoDims, PAPERS } from '../src/drawing.js';
import { addedDims } from '../src/added.js';
import { moveDims } from '../src/hideview.js';
import { direction, sectionLetter } from '../src/extraviews.js';
import { projectedSpec, parentSpec, viewTitle, namedView } from '../src/projected.js';
import { pageSheet, pageCount, setPage, MAIN } from '../src/pages.js';
import { samplePart } from '../src/sample.js';
import { DEFAULT_STYLE } from '../src/units.js';

const [count = 300, ...files] = process.argv.slice(2);
await init();

let seed = 1;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pick = (list) => list[Math.floor(rand() * list.length)];
const chance = (p) => rand() < p;

/** 一組隨機的新增視圖 (投影與剖面可以接在前面的視圖上) */
function randomViews(bbox, angle) {
  const views = [];
  const n = pick([0, 1, 1, 2, 2, 3, 4, 6]);
  for (let i = 0; i < n; i++) {
    const id = `x${i}`;
    const kind = pick(['left', 'back', 'bottom', 'custom', 'proj', 'proj', 'section', 'section']);
    const parents = ['front', 'top', 'right'].concat(views.filter((v) => parentSpec(v.id, views)).map((v) => v.id));
    if (kind === 'proj') {
      const parent = pick(parents);
      const [sx, sy] = pick([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]);
      const spec = projectedSpec(parentSpec(parent, views), sx, sy, angle);
      if (namedView(spec)?.standard) continue;
      views.push({ id, kind, parent, sx, sy, off: sx && sy ? [sx * (60 + rand() * 80), sy * (50 + rand() * 60)] : 15 + rand() * 40, ...spec });
    } else if (kind === 'section') {
      const parent = pick(['front', 'top', 'right']);
      const axis = pick({ front: ['x', 'z'], top: ['x', 'y'], right: ['y', 'z'] }[parent]);
      const k = 'xyz'.indexOf(axis);
      const at = bbox.min[k] + (bbox.max[k] - bbox.min[k]) * (0.2 + rand() * 0.6);
      const [sx, sy] = pick([[1, 0], [-1, 0], [0, 1], [0, -1]]);
      const diagonal = chance(0.3);
      views.push({ id, kind, parent, axis, at, sx: diagonal ? 1 : sx, sy: diagonal ? 1 : sy, off: diagonal ? [90, -60] : 20 + rand() * 30 });
    } else if (kind === 'custom') views.push({ id, kind, az: pick([30, 45, 135]), el: pick([20, 30, 60]) });
    else views.push({ id, kind });
  }
  return views;
}

async function parts() {
  if (!files.length) return [['範例零件', samplePart()], ['細長軸', makeCylinder(8, 900, [0, 0, 0], [1, 0, 0]).cut(makeCylinder(2, 20, [0, 0, 0], [1, 0, 0]))]];
  const out = [];
  for (const f of files) out.push([f.split('/').at(-1), await loadStep(new Blob([fs.readFileSync(f)]))]);
  return out;
}

const box = (v) => [v.x, v.y, v.x + v.w * v.scale, v.y + v.h * v.scale];
const hit = (a, b) => a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5;
const found = new Map(); // 問題類型 → { n, 第一個例子 }
const report = (type, detail) => {
  const e = found.get(type) || found.set(type, { n: 0, detail }).get(type);
  e.n++;
};

let runs = 0;
for (const [name, shape] of await parts()) {
  const model = new Model(shape);
  const snap = model.snapshot([], null, 0, true);
  const cache = new Map();
  const geometry = (v) => {
    const key = JSON.stringify(v.kind === 'section' ? [v.axis, v.at] : direction(v));
    if (!cache.has(key)) {
      try { cache.set(key, v.kind === 'section' ? sectionView(model.current.shape, v) : project(model.current.shape, direction(v))); } catch { cache.set(key, null); }
    }
    return cache.get(key);
  };
  for (let i = 0; i < Number(count); i++) {
    runs++;
    const start = seed;
    const paper = pick(['A4', 'A3', 'A3', 'A2']);
    const angle = pick(['third', 'third', 'first']);
    const views = randomViews(snap.bbox, angle);
    const hidden = chance(0.15) ? [pick(MAIN)] : [];
    const state = { extraViews: views, hiddenViews: hidden, pageOf: {}, offsets: {} };
    if (chance(0.25)) for (const id of [...views.map((v) => v.id), ...MAIN]) if (chance(0.25)) setPage(state, id, pick([2, 3]));
    const where = `${name} #${i} seed=${start} ${paper} ${angle} ${views.map((v) => `${v.kind}${v.parent ? `<${v.parent}` : ''}${v.sx !== undefined ? `(${v.sx},${v.sy})` : ''}`).join(' ')} 刪=${hidden} 頁=${JSON.stringify(state.pageOf)}`;
    try {
      const extras = views.flatMap((v) => (geometry(v) ? [{ ...v, geo: geometry(v), letter: sectionLetter(views, v.id), title: viewTitle(v, views) }] : []));
      const style = { ...DEFAULT_STYLE };
      const auto = autoDims(snap, { style });
      const added = addedDims(views, auto, { ...snap, extras }, hidden, snap.features.parts.length > 1);
      const { dims, unplaced } = moveDims([...auto.filter((d) => !added.drop.has(d.id)), ...added.dims].map((d) => ({ ...d, style })), hidden, snap.views);
      const args = { views: snap.views, dims, overrides: {}, notes: [], features: snap.features, section: snap.section, bom: {}, names: [], bbox: snap.bbox, angle, holeTable: chance(0.15), paper, title: { name: 'x'.repeat(pick([4, 40])) }, autoDetail: true, style, offsets: {}, viewScale: {}, hidden, unplaced, lines: [], extras };
      const total = pageCount(state);
      const seen = new Map();
      const alone = pageSheet({ ...args, extras: [], dims: auto }, { ...state, extraViews: [], pageOf: {} }, 1);
      for (let no = 1; no <= total; no++) {
        const s = pageSheet(args, state, no);
        const [W, H] = PAPERS[paper];
        const shown = Object.entries(s.views).filter(([, v]) => !v.off);
        const crowded = new Set(s.crowded);
        for (const [id] of shown) seen.set(id, (seen.get(id) || 0) + 1);
        const bad = s.prims.filter((p) => [p.a, p.b, p.c, p.p, ...(p.pts || [])].some((q) => q && !q.every(Number.isFinite)));
        if (bad.length) report('座標不是數字', where);
        for (const [id, v] of shown) {
          const r = box(v);
          if ((r[0] < 9.5 || r[1] < 9.5 || r[2] > W - 9.5 || r[3] > H - 9.5)) report(`視圖超出圖框:${MAIN.includes(id) ? id : views.find((x) => x.id === id).kind}`, `${where} 第${no}頁 ${id} ${r.map(Math.round)} 圖紙 ${W}x${H} 比例 ${s.scale}`);
          if (!crowded.has(id) && hit(r, [W - 150, 10, W - 10, 50])) report(`視圖壓到標題欄:${MAIN.includes(id) ? id : views.find((x) => x.id === id).kind}`, `${where} 第${no}頁 ${id} 比例 ${s.scale}`);
        }
        for (const [k, [a, va]] of shown.entries()) {
          for (const [b, vb] of shown.slice(k + 1)) {
            if (crowded.has(a) || crowded.has(b) || !hit(box(va), box(vb))) continue;
            const kind = (id) => (MAIN.includes(id) ? id : views.find((x) => x.id === id).kind);
            report(`視圖重疊沒回報:${[kind(a), kind(b)].sort().join('+')}`, `${where} 第${no}頁 ${a} ${b} 比例 ${s.scale}`);
          }
        }
        // 該頁視圖的尺寸都要畫得出來 (搬到放大圖或刪掉視圖的除外)
        const drawn = new Set(s.prims.filter((p) => p.dim).map((p) => p.dim));
        const missing = dims.filter((d) => s.views[d.view] && !s.views[d.view].off && !drawn.has(d.id));
        if (missing.length) report('尺寸沒畫出來', `${where} 第${no}頁 ${missing.map((d) => d.id)}`);
        const out = s.prims.filter((p) => p.type === 'text' && p.dim && !crowded.has(p.view) && (p.p[0] < 0 || p.p[1] < 0 || p.p[0] > W || p.p[1] > H));
        if (out.length && !crowded.size) report('尺寸文字跑到紙外', `${where} 第${no}頁 ${out.map((p) => `${p.dim} ${p.p.map(Math.round)}`)}`);
        if (total === 1 && !views.some((v) => ['left', 'back', 'bottom'].includes(v.kind)) && s.scale < alone.scale / 4) report('比例縮到四分之一以下', `${where} ${alone.scale} → ${s.scale}`);
      }
      for (const id of [...MAIN.filter((m) => !hidden.includes(m)), ...extras.map((v) => v.id)]) {
        if ((seen.get(id) || 0) !== 1) report(`視圖出現 ${seen.get(id) || 0} 次:${MAIN.includes(id) ? id : views.find((x) => x.id === id).kind}`, where);
      }
    } catch (e) {
      report(`例外:${e.message}`, `${where}\n${e.stack.split('\n').slice(1, 4).join('\n')}`);
    }
  }
}
console.log(`共 ${runs} 組`);
for (const [type, { n, detail }] of [...found].sort((a, b) => b[1].n - a[1].n)) console.log(`${String(n).padStart(5)}  ${type}\n       ${detail}`);
process.exit(found.size ? 1 : 0);
