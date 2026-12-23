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
    for (let v = lo + gap / 2; v < hi; v += gap) {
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
export function detailPrims(n, p, geo, v, toPaper, letter, tag) {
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
  out.push({ type: 'text', p: [src[0] + rs * 0.75, src[1] + rs * 0.75], text: letter, h: 4, anchor: 'start', rot: 0, layer: 'TEXT', ...tag });
  out.push({ type: 'circle', c: p, r: n.r * scale, layer: 'DIM', ...tag });
  const ratio = scale >= 1 ? `${Math.round(scale * 100) / 100}:1` : `1:${Math.round(100 / scale) / 100}`;
  out.push({ type: 'text', p: [p[0], p[1] - n.r * scale - 5], text: `詳圖 ${letter} (${ratio})`, h: 3.5, anchor: 'middle', rot: 0, layer: 'TEXT', ...tag });
  return out;
}

/** 在上視圖畫剖切線 A-A */
export function cutLine(section, top, toPaper) {
  const out = [];
  const front = section.axis === 'y';
  const at = front ? toPaper(top, [top.lo[0], section.at])[1] : toPaper(top, [section.at, top.lo[1]])[0];
  const from = (front ? top.x : top.y) - 18;
  const to = front ? top.x + top.w * top.scale + 18 : top.y + top.h * top.scale + 18;
  const P = (s, off = 0) => (front ? [s, at + off] : [at - off, s]);
  const line = (a, b, layer) => out.push({ type: 'line', a, b, layer });
  line(P(from), P(to), 'CENTER');
  for (const [s, dir] of [[from, 1], [to, -1]]) {
    line(P(s), P(s + dir * 4), 'OUTLINE');
    line(P(s), P(s, 6), 'DIM');
    const tip = P(s, 6);
    out.push({ type: 'tri', pts: [tip, P(s - 0.8, 3), P(s + 0.8, 3)], layer: 'DIM' });
    out.push({ type: 'text', p: P(s - dir * 3, front ? 1 : -1), text: 'A', h: 4, anchor: 'middle', rot: 0, layer: 'TEXT' });
  }
  return out;
}

// ---- 組合件 ----
/** 尺寸、體積與面數都相同的視為同一種零件 */
export function bomRows(parts, names = {}) {
  if (!parts || parts.length < 2) return [];
  const rows = [];
  for (const part of parts) {
    const size = part.max.map((v, i) => v - part.min[i]);
    const dims = [...size].sort((a, b) => b - a).map((v) => Math.round(v * 100) / 100);
    const key = [...dims, Math.round(part.volume), part.faces].join('_');
    const row = rows.find((r) => r.key === key);
    if (row) row.qty++;
    else rows.push({ key, qty: 1, size: dims.join('×'), part });
  }
  return rows.map((r, i) => ({ ...r, no: i + 1, name: names[r.key]?.name || `零件 ${i + 1}`, material: names[r.key]?.material || '' }));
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
export function balloons(rows, iso, toPaper) {
  const out = [];
  const project = ([x, y, z]) => [(x + y) / Math.SQRT2, (-x + y + 2 * z) / Math.sqrt(6)];
  const mid = [iso.x + (iso.w * iso.scale) / 2, iso.y + (iso.h * iso.scale) / 2];
  for (const row of rows) {
    const from = toPaper(iso, project(row.part.min.map((v, i) => (v + row.part.max[i]) / 2)));
    const a = Math.atan2(from[1] - mid[1], from[0] - mid[0]) + (row.no - 1) * 0.15;
    const c = [from[0] + Math.cos(a) * 18, from[1] + Math.sin(a) * 18];
    out.push({ type: 'line', a: from, b: [c[0] - Math.cos(a) * 4, c[1] - Math.sin(a) * 4], layer: 'DIM' });
    out.push({ type: 'circle', c, r: 4, layer: 'DIM' });
    out.push({ type: 'text', p: [c[0], c[1] - 1.5], text: String(row.no), h: 3.5, anchor: 'middle', rot: 0, layer: 'TEXT' });
  }
  return out;
}
