// 剖面線、剖切線、局部放大圖、組合件零件表 (單位: 紙面 mm)
import { textWidth } from './annot.js';

/** 以 45° 掃描線填滿剖面 (奇偶規則),回傳視圖座標的線段 */
export function hatch(faces, gap) {
  const out = [];
  const s = Math.SQRT1_2;
  const rot = ([x, y]) => [(x + y) * s, (y - x) * s];
  const back = ([u, v]) => [(u - v) * s, (u + v) * s];
  for (const face of faces) {
    const segs = face.map(([a, b]) => [rot(a), rot(b)]);
    const vs = segs.flat().map((p) => p[1]);
    const [lo, hi] = [Math.min(...vs), Math.max(...vs)];
    // 以固定相位起算,相鄰的剖面 (階梯剖面) 剖面線才會對齊
    for (let v = (Math.floor(lo / gap) + 0.5) * gap; v < hi; v += gap) {
      if (v <= lo) continue;
      const xs = segs
        .filter(([a, b]) => (a[1] <= v) !== (b[1] <= v))
        .map(([a, b]) => a[0] + ((v - a[1]) / (b[1] - a[1])) * (b[0] - a[0]))
        .sort((m, n) => m - n);
      for (let i = 0; i + 1 < xs.length; i += 2) out.push([back([xs[i], v]), back([xs[i + 1], v])]);
    }
  }
  return out;
}

function clip([a, b], c, r) {
  const d = [b[0] - a[0], b[1] - a[1]];
  const f = [a[0] - c[0], a[1] - c[1]];
  const A = d[0] ** 2 + d[1] ** 2;
  const B = 2 * (f[0] * d[0] + f[1] * d[1]);
  const disc = B * B - 4 * A * (f[0] ** 2 + f[1] ** 2 - r * r);
  if (A < 1e-12 || disc <= 0) return null;
  const t0 = Math.max(0, (-B - Math.sqrt(disc)) / (2 * A));
  const t1 = Math.min(1, (-B + Math.sqrt(disc)) / (2 * A));
  return t1 - t0 > 1e-6 ? [t0, t1].map((t) => [a[0] + d[0] * t, a[1] + d[1] * t]) : null;
}

function toSegments(g) {
  if (g.t === 'line' || g.t === 'poly') return g.p.slice(1).map((p, i) => [g.p[i], p]);
  const a0 = g.t === 'arc' ? g.a0 : 0;
  const sweep = g.t === 'arc' ? (g.a1 - g.a0 + 360) % 360 : 360;
  const n = Math.max(8, Math.ceil(sweep / 3));
  const pts = Array.from({ length: n + 1 }, (_, i) => { const a = ((a0 + (sweep * i) / n) * Math.PI) / 180; return [g.c[0] + g.r * Math.cos(a), g.c[1] + g.r * Math.sin(a)]; });
  return pts.slice(1).map((p, i) => [pts[i], p]);
}

export const detailLetter = (notes, id) => String.fromCharCode(66 + notes.filter((n) => n.type === 'detail').findIndex((n) => n.id === id));

/** 局部放大:n = { view, c, r (模型單位), k (倍率), p (紙面圓心) } */
export function detailPrims(n, p, geo, v, toPaper, letter, tag, below = 0, shift = [0, 0]) {
  const out = [];
  const scale = v.scale * n.k;
  const map = (q) => [p[0] + (q[0] - n.c[0]) * scale, p[1] + (q[1] - n.c[1]) * scale];
  const hatchGeo = geo.cut ? hatch(geo.cut, 3 / v.scale).map((s) => ({ t: 'line', p: s })) : [];
  for (const [list, layer] of [[geo.hidden, 'HIDDEN'], [geo.visible, 'OUTLINE'], [hatchGeo, 'HATCH']]) {
    for (const g of list) {
      for (const s of toSegments(g)) {
        const c = clip(s, n.c, n.r);
        if (c) out.push({ type: 'line', a: map(c[0]), b: map(c[1]), layer, ...tag });
      }
    }
  }
  const src = toPaper(v, n.c);
  const rs = n.r * v.scale;
  out.push({ type: 'circle', c: src, r: rs, layer: 'DIM', ...tag });
  // 原處的代號可以單獨拖曳 (不帶 note,才不會整張放大圖一起動)
  out.push({ type: 'text', p: [src[0] + rs * 0.75 + shift[0], src[1] + rs * 0.75 + shift[1]], text: letter, h: 4, anchor: 'start', rot: 0, layer: 'TEXT', label: `detail:${n.id}` });
  out.push({ type: 'circle', c: p, r: n.r * scale, layer: 'DIM', ...tag });
  const ratio = scale >= 1 ? `${Math.round(scale * 100) / 100}:1` : `1:${Math.round(100 / scale) / 100}`;
  out.push({ type: 'text', p: [p[0], p[1] - n.r * scale - 5 - below], text: `詳圖 ${letter} (${ratio})`, h: 3.5, anchor: 'middle', rot: 0, layer: 'TEXT', ...tag });
  return out;
}

/** 剖切位置:直線剖切為固定值,階梯剖切依橫向座標 u 決定 */
export function sectionAt(section, u) {
  return section.parts?.find((p) => u <= p.to)?.at ?? section.parts?.at(-1).at ?? section.at;
}

/** 在上視圖畫剖切線 A-A (階梯剖面為折線) */
export function cutLine(section, top, toPaper, frontView, depth = {}) {
  // 剖切箭頭畫在尺寸外側;中心線只畫過視圖本身,不穿過尺寸數字
  const reach = (view, side) => Math.max(18, (depth[view]?.[side] || 0) + 10);
  if (section.axis === 'z') {
    // 水平剖切畫在前視圖上,箭頭向下看
    const y = toPaper(frontView, [frontView.lo[0], section.at])[1];
    const from = Math.max(17, frontView.x - reach('front', 'left'));
    const to = frontView.x + frontView.w * frontView.scale + reach('front', 'right');
    const list = [{ type: 'line', a: [frontView.x - 3, y], b: [frontView.x + frontView.w * frontView.scale + 3, y], layer: 'CENTER' }];
    for (const [x, d] of [[from, 1], [to, -1]]) {
      list.push({ type: 'line', a: [x, y], b: [x + d * 4, y], layer: 'OUTLINE' }, { type: 'line', a: [x, y], b: [x, y - 6], layer: 'DIM' },
        { type: 'tri', pts: [[x, y - 6], [x - 0.8, y - 3], [x + 0.8, y - 3]], layer: 'DIM' },
        { type: 'text', p: [x - d * 3, y + 1], text: 'A', h: 4, anchor: 'middle', rot: 0, layer: 'TEXT' });
    }
    return list;
  }
  const out = [];
  const front = section.axis === 'y';
  // s: 沿剖切線方向的紙面座標, t: 垂直方向
  const P = (s, t) => (front ? [s, t] : [t, s]);
  const sOf = (u) => (front ? toPaper(top, [u, top.lo[1]])[0] : toPaper(top, [top.lo[0], u])[1]);
  const tOf = (at) => (front ? toPaper(top, [top.lo[0], at])[1] : toPaper(top, [at, top.lo[1]])[0]);
  const from = Math.max(17, (front ? top.x : top.y) - reach('top', front ? 'left' : 'bottom')); // 不超出圖框
  const to = (front ? top.x + top.w * top.scale : top.y + top.h * top.scale) + reach('top', front ? 'right' : 'top');
  const parts = section.parts || [{ to: Infinity, at: section.at }];
  const near = (front ? top.x : top.y) - 3;
  const far = (front ? top.x + top.w * top.scale : top.y + top.h * top.scale) + 3;
  const line = (a, b, layer) => out.push({ type: 'line', a, b, layer });
  let s = near;
  parts.forEach((part, i) => {
    const end = i === parts.length - 1 ? far : sOf(part.to);
    const t = tOf(part.at);
    line(P(s, t), P(end, t), 'CENTER');
    if (i < parts.length - 1) {
      const next = tOf(parts[i + 1].at);
      line(P(end, t), P(end, next), 'CENTER');
      for (const [a, b] of [[t, next], [next, t]]) {
        const d = Math.sign(b - a);
        line(P(end, a), P(end, a + d * Math.min(3, Math.abs(b - a))), 'OUTLINE');
      }
    }
    s = end;
  });
  // 箭頭指向觀察方向:前視看向 +Y,右視看向 -X
  const look = front ? 6 : -6;
  for (const [at, dir, part] of [[from, 1, parts[0]], [to, -1, parts.at(-1)]]) {
    const t = tOf(part.at);
    line(P(at, t), P(at + dir * 4, t), 'OUTLINE');
    line(P(at, t), P(at, t + look), 'DIM');
    out.push({ type: 'tri', pts: [P(at, t + look), P(at - 0.8, t + look / 2), P(at + 0.8, t + look / 2)], layer: 'DIM' });
    out.push({ type: 'text', p: P(at - dir * 3, t + (front ? 1 : -1)), text: 'A', h: 4, anchor: 'middle', rot: 0, layer: 'TEXT' });
  }
  return out;
}

// ---- 孔表 ----
const VIEW_OF_AXIS = { z: 'top', y: 'front', x: 'right' };
const VIEW_AXES = { top: [0, 1], front: [0, 2], right: [1, 2] };
const num = (v) => String(Math.round(v * 100) / 100 || 0);

/** 依直徑與深度分組編號 A1, A2, B1… 座標以零件左下角為基準 */
export function holeRows(holes, bbox, f = num) {
  const groups = new Map();
  for (const h of holes.filter((x) => x.axis)) {
    const key = [h.axis, h.radius, h.through ? 'T' : h.depth].join();
    groups.set(key, [...(groups.get(key) || []), h]);
  }
  return [...groups.values()].flatMap((list, g) => list.map((h, i) => {
    const view = VIEW_OF_AXIS[h.axis];
    const [a, b] = VIEW_AXES[view];
    const letter = String.fromCharCode(65 + (g % 26));
    return {
      tag: `${letter}${i + 1}`, view, hole: h,
      x: f(h.start[a] - bbox.min[a]), y: f(h.start[b] - bbox.min[b]),
      dia: `⌀${f(h.radius * 2)}`, depth: h.through ? '通' : f(h.depth),
    };
  }));
}

const HOLE_COLS = [['編號', 12], ['視圖', 12], ['X', 15], ['Y', 15], ['直徑', 15], ['深度', 13]];
const HOLE_WIDTH = HOLE_COLS.reduce((s, c) => s + c[1], 0);
const VIEW_SHORT = { top: '上', front: '前', right: '右' };

/** 列數多時改用較矮的列並分欄,避免佔滿整張圖 */
export function holeTableSize(count, H) {
  const row = count > 14 ? 4.5 : 6;
  const perColumn = Math.max(1, Math.floor((H * 0.45) / row) - 1);
  const columns = Math.ceil(count / perColumn);
  const rows = Math.min(count, perColumn);
  return { row, perColumn, columns, height: (rows + 1) * row };
}

export function holeTable(list, W, top, H) {
  const out = [];
  const { row, perColumn, columns } = holeTableSize(list.length, H);
  const line = (a, b) => out.push({ type: 'line', a, b, layer: 'FRAME' });
  for (let c = 0; c < columns; c++) {
    const part = list.slice(c * perColumn, (c + 1) * perColumn);
    const x0 = W - 10 - HOLE_WIDTH * (columns - c);
    const n = part.length + 1;
    for (let i = 0; i <= n; i++) line([x0, top - i * row], [x0 + HOLE_WIDTH, top - i * row]);
    let x = x0;
    for (const [, w] of [...HOLE_COLS, ['', 0]]) { line([x, top], [x, top - n * row]); x += w; }
    [HOLE_COLS.map((k) => k[0]), ...part.map((r) => [r.tag, VIEW_SHORT[r.view], r.x, r.y, r.dia, r.depth])].forEach((cells, i) => {
      let cx = x0;
      cells.forEach((value, k) => {
        out.push({ type: 'text', p: [cx + 1.2, top - (i + 1) * row + row * 0.28], text: String(value), h: row * 0.48, anchor: 'start', rot: 0, layer: 'TEXT' });
        cx += HOLE_COLS[k][1];
      });
    });
  }
  return out;
}

export function holeTags(list, views, toPaper) {
  const used = new Map();
  return list.filter((r) => !views[r.view].off).map((r) => {
    const v = views[r.view];
    const [a, b] = VIEW_AXES[r.view];
    const c = toPaper(v, [r.hole.start[a], r.hole.start[b]]);
    const k = r.hole.radius * v.scale * Math.SQRT1_2 + 0.8;
    // 同軸的孔 (沉頭孔) 編號往下錯開,避免疊在一起
    const spot = `${r.view},${c[0].toFixed(1)},${c[1].toFixed(1)}`;
    const n = used.get(spot) || 0;
    used.set(spot, n + 1);
    return { type: 'text', p: [c[0] + k, n ? c[1] - k - 3 * n : c[1] + k], text: r.tag, h: 3, anchor: 'start', rot: 0, layer: 'TEXT' };
  });
}

// ---- 組合件 ----
/** 尺寸、體積與面數都相同的視為同一種零件 */
export function bomRows(parts, names = {}, fileNames = [], f = num) {
  if (!parts || parts.length < 2) return [];
  const rows = [];
  for (const [index, part] of parts.entries()) {
    const size = part.max.map((v, i) => v - part.min[i]);
    const dims = [...size].sort((a, b) => b - a).map((v) => Math.round(v * 100) / 100);
    const shown = [...size].sort((a, b) => b - a).map(f).join('×');
    const key = [...dims, Math.round(part.volume), part.faces].join('_');
    const row = rows.find((r) => r.key === key);
    if (row) row.qty++;
    else rows.push({ key, qty: 1, size: shown, part, fileName: fileNames[index] });
  }
  return rows.map((r, i) => ({ ...r, no: i + 1, name: names[r.key]?.name || r.fileName || `零件 ${i + 1}`, material: names[r.key]?.material || '' }));
}

export const BOM_ROW = 6;

export function bomTable(rows, W, H) {
  const out = [];
  const cols = [['項次', 10], ['名稱', 40], ['外形尺寸', 45], ['數量', 10], ['材料', 30]];
  const width = cols.reduce((s, c) => s + c[1], 0);
  const x0 = W - 10 - width;
  const y0 = H - 10;
  const line = (a, b) => out.push({ type: 'line', a, b, layer: 'FRAME' });
  const n = rows.length + 1;
  for (let i = 0; i <= n; i++) line([x0, y0 - i * BOM_ROW], [W - 10, y0 - i * BOM_ROW]);
  let x = x0;
  for (const [, w] of [...cols, ['', 0]]) { line([x, y0], [x, y0 - n * BOM_ROW]); x += w; }
  [cols.map((c) => c[0]), ...rows.map((r) => [r.no, r.name, r.size, r.qty, r.material])].forEach((cells, i) => {
    let cx = x0;
    cells.forEach((value, k) => {
      let text = String(value);
      while (text.length > 1 && textWidth(text, 3) > cols[k][1] - 2) text = text.slice(0, -1);
      out.push({ type: 'text', p: [cx + 1.5, y0 - (i + 1) * BOM_ROW + 1.8], text, h: 3, anchor: 'start', rot: 0, layer: 'TEXT' });
      cx += cols[k][1];
    });
  });
  return out;
}

/** 立體圖上的件號球標 (投影方向與核心的 iso 視圖一致) */
export function balloons(rows, iso, toPaper, offsets = {}) {
  const out = [];
  const project = ([x, y, z]) => [(x + y) / Math.SQRT2, (-x + y + 2 * z) / Math.sqrt(6)];
  const mid = [iso.x + (iso.w * iso.scale) / 2, iso.y + (iso.h * iso.scale) / 2];
  for (const row of rows) {
    const offset = row.part.offset || [0, 0, 0]; // 爆炸圖的位移
    const from = toPaper(iso, project(row.part.min.map((v, i) => (v + row.part.max[i]) / 2 + offset[i])));
    const a = Math.atan2(from[1] - mid[1], from[0] - mid[0]) + (row.no - 1) * 0.15;
    const [dx, dy] = offsets[`bal:${row.key}`] || [0, 0];
    const c = [from[0] + Math.cos(a) * 18 + dx, from[1] + Math.sin(a) * 18 + dy];
    const to = Math.atan2(c[1] - from[1], c[0] - from[0]); // 引線指向拖曳後的圓心
    const balloon = row.key;
    out.push({ type: 'line', a: from, b: [c[0] - Math.cos(to) * 4, c[1] - Math.sin(to) * 4], layer: 'DIM', balloon });
    out.push({ type: 'circle', c, r: 4, layer: 'DIM', balloon });
    out.push({ type: 'text', p: [c[0], c[1] - 1.5], text: String(row.no), h: 3.5, anchor: 'middle', rot: 0, layer: 'TEXT', balloon });
  }
  return out;
}

// ---- 版次紀錄 ----
export const revisionRows = (text) => String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(-8)
  .map((l) => { const [rev, date = '', ...note] = l.split(/[,,]/).map((x) => x.trim()); return [rev, date, note.join(',')]; });

const REV_COLS = [['版次', 14], ['日期', 24], ['說明', 82]];

export function revisionTable(rows, H, row = 5.5) {
  const out = [];
  const line = (a, b) => out.push({ type: 'line', a, b, layer: 'FRAME' });
  const top = H - 10;
  const n = rows.length + 1;
  const width = REV_COLS.reduce((s, c) => s + c[1], 0);
  for (let i = 0; i <= n; i++) line([10, top - i * row], [10 + width, top - i * row]);
  let x = 10;
  for (const [, w] of [...REV_COLS, ['', 0]]) { line([x, top], [x, top - n * row]); x += w; }
  [REV_COLS.map((c) => c[0]), ...rows].forEach((cells, i) => {
    let cx = 10;
    cells.forEach((value, k) => {
      let text = value;
      while (text.length > 1 && textWidth(text, 2.8) > REV_COLS[k][1] - 2) text = text.slice(0, -1);
      out.push({ type: 'text', p: [cx + 1.2, top - (i + 1) * row + 1.6], text, h: 2.8, anchor: 'start', rot: 0, layer: 'TEXT' });
      cx += REV_COLS[k][1];
    });
  });
  return out;
}

// ---- 輔助視圖 (斜面實形) ----
export const auxLetter = (notes, id) => String.fromCharCode(80 + notes.filter((n) => n.type === 'aux').findIndex((n) => n.id === id));

const ARROW_VIEW = { x: ['right', 1, 2], y: ['front', 0, 2], z: ['top', 0, 1] };

/** n = { key, p (紙面中心) };face 來自 features.inclined */
export function auxPrims(n, p, face, scale, views, toPaper, letter, tag, f) {
  const out = [];
  const at = (q) => [p[0] + (q[0] - face.w / 2) * scale, p[1] + (q[1] - face.h / 2) * scale];
  const fmt = f || num;
  const line = (a, b, layer) => out.push({ type: 'line', a, b, layer, ...tag });
  const text = (q, t, h = 3.2, anchor = 'middle', rot = 0) => out.push({ type: 'text', p: q, text: t, h, anchor, rot, layer: 'DIM', ...tag });
  for (const path of face.paths) for (let i = 1; i < path.length; i++) line(at(path[i - 1]), at(path[i]), 'OUTLINE');
  for (const c of face.circles) {
    out.push({ type: 'circle', c: at(c.c), r: c.r * scale, layer: 'OUTLINE', ...tag });
    text([at(c.c)[0], at(c.c)[1] + c.r * scale + 1], `⌀${fmt(c.r * 2)}`);
  }
  const [x0, y0] = at([0, 0]);
  const [x1, y1] = at([face.w, face.h]);
  const arrow = (tip, a) => {
    const q = (d) => [tip[0] + Math.cos(a + d) * 2.8, tip[1] + Math.sin(a + d) * 2.8];
    out.push({ type: 'tri', pts: [tip, q(0.18), q(-0.18)], layer: 'DIM', ...tag });
  };
  // 寬與高
  line([x0, y0 - 1], [x0, y0 - 10], 'DIM'); line([x1, y0 - 1], [x1, y0 - 10], 'DIM'); line([x0, y0 - 8], [x1, y0 - 8], 'DIM');
  arrow([x0, y0 - 8], 0); arrow([x1, y0 - 8], Math.PI);
  text([(x0 + x1) / 2, y0 - 6.9], fmt(face.w));
  line([x0 - 1, y0], [x0 - 10, y0], 'DIM'); line([x0 - 1, y1], [x0 - 10, y1], 'DIM'); line([x0 - 8, y0], [x0 - 8, y1], 'DIM');
  arrow([x0 - 8, y0], Math.PI / 2); arrow([x0 - 8, y1], -Math.PI / 2);
  text([x0 - 9.1, (y0 + y1) / 2], fmt(face.h), 3.2, 'middle', 90);
  text([p[0], y0 - 15], `輔助視圖 ${letter} (傾斜 ${fmt(face.tilt)}°)`, 3.5);
  // 在看得到斜面傾角的視圖上畫觀察方向箭頭
  const axis = ['x', 'y', 'z'][face.normal.findIndex((v) => Math.abs(v) < 1e-6)];
  if (axis && !views[ARROW_VIEW[axis][0]].off) {
    const [name, i, j] = ARROW_VIEW[axis];
    const v = views[name];
    const c = toPaper(v, [face.center[i], face.center[j]]);
    const d = [face.normal[i], face.normal[j]];
    const tip = [c[0] + d[0] * 3, c[1] + d[1] * 3];
    const tail = [c[0] + d[0] * 14, c[1] + d[1] * 14];
    line(tail, tip, 'DIM');
    arrow(tip, Math.atan2(d[1], d[0]));
    text([c[0] + d[0] * 17, c[1] + d[1] * 17 - 1.5], letter, 4);
  }
  return out;
}
