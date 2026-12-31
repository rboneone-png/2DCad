// 第三角法工程圖:版面、自動標註、輸出成線段/圓/文字等圖元 (單位: 紙面 mm, y 向上)
import { textWidth, textBox, overlapArea, centerlines, threadArcs, notePrims, THREAD_PITCH } from './annot.js';
import { redundant } from './redundant.js';

import { hatch, detailPrims, detailLetter, cutLine, bomRows, bomTable, balloons, BOM_ROW, holeRows, holeTableSize, holeTable, holeTags, sectionAt, revisionRows, revisionTable, auxPrims, auxLetter } from './views.js';
import { fitText } from './fits.js';
import { num } from './units.js';
import { boltCircles, mirrored, startAngle } from './patterns.js';
import { toleranceClass, toleranceTable, TOL_WIDTH, TOL_HEIGHT } from './tolerance.js';
import { autoDetails, movedDims } from './autodetail.js';
import { turned } from './turned.js';
import { placeProjected, spaced } from './projected.js';
import { viewMap } from './viewaxes.js';

export const PAPERS = { A4: [297, 210], A3: [420, 297], A2: [594, 420] };
export const SCALES = [20, 10, 5, 4, 2, 1.5, 1, 0.75, 0.5, 0.4, 0.25, 0.2, 0.1, 0.05, 0.02, 0.01];
export const VIEW_AXES = { front: [0, 2], top: [0, 1], right: [1, 2] };
export const AXES = ['x', 'y', 'z'];
const VIEW_OF_AXIS = { z: 'top', y: 'front', x: 'right' };
const NAMES = { front: '前視圖', top: '上視圖', right: '右視圖', iso: '立體圖' };
export const fmt = (v) => String(Math.round(v * 100) / 100 || 0);
export const ratio = (s) => (s >= 1 ? `${fmt(s)}:1` : `1:${fmt(1 / s)}`);
const uniq = (a) => a.filter((v, i) => a.findIndex((w) => Math.abs(w - v) < 1e-3) === i);

export function extent(geo) {
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  const put = (x, y) => { lo[0] = Math.min(lo[0], x); lo[1] = Math.min(lo[1], y); hi[0] = Math.max(hi[0], x); hi[1] = Math.max(hi[1], y); };
  for (const g of [...geo.visible, ...geo.hidden]) {
    if (g.p) g.p.forEach(([x, y]) => put(x, y));
    else if (g.t === 'arc') {
      // 只算圓弧實際走過的部分;當整圓算會把視圖撐大,投影就對不齊
      const sweep = (((g.a1 - g.a0) % 360) + 360) % 360;
      const quarters = [0, 90, 180, 270].filter((a) => (((a - g.a0) % 360) + 360) % 360 <= sweep);
      for (const a of [g.a0, g.a1, ...quarters]) put(g.c[0] + g.r * Math.cos((a * Math.PI) / 180), g.c[1] + g.r * Math.sin((a * Math.PI) / 180));
    } else { put(g.c[0] - g.r, g.c[1] - g.r); put(g.c[0] + g.r, g.c[1] + g.r); }
  }
  return { lo, hi, w: hi[0] - lo[0], h: hi[1] - lo[1] };
}

export function layout(views, paper, reserve = 0, angle = 'third', topReserve = 0, depth = {}, custom = {}) {
  const [W, H] = PAPERS[paper];
  const e = Object.fromEntries(Object.entries(views).map(([k, g]) => [k, extent(g)]));
  const first = angle === 'first';
  // 尺寸堆疊越多層,留白越大,才不會超出圖框或蓋到隔壁視圖
  const deep = (view, side) => depth[view]?.[side] || 0;
  const own = custom.own || {};
  const left = Math.max(45, deep(first ? 'right' : 'front', 'left') + 18, first ? 0 : deep('top', 'left') + 18, first ? 0 : Math.max(own.left?.left || 0, own.bottom?.left || 0) + 18);
  const bottom = Math.max(76, deep(first ? 'top' : 'front', 'bottom') + 32);
  const gap = Math.max(38, first ? deep('front', 'left') + 16 : 0, first ? 0 : deep('top', 'right') + 8);
  // 新增的左/仰/後視圖依投影法排列:第三角法左視圖在左、仰視圖在下;第一角法相反;後視圖在最右
  const extra = custom.aligned || {};
  const gapL = custom.gapL ?? Math.max(30, deep('front', 'left') + 16, deep('top', 'left') + 16);
  const gapB = custom.gapB ?? Math.max(34, deep('front', 'bottom') + 26);
  const place = (s) => {
    const at = (name, x, y, size = e[name]) => ({ name, x, y, scale: s, ...size });
    const out = {};
    const lw = extra.left ? extra.left.w * s : 0;
    const bh = extra.bottom ? extra.bottom.h * s : 0;
    let end;
    if (first) {
      // 第一角法:右側視圖放左邊,上視圖放下面
      const fx = left + e.right.w * s + gap;
      out.top = at('top', fx, bottom);
      out.front = at('front', fx, bottom + e.top.h * s + gap);
      out.right = at('right', left, out.front.y);
      end = fx + e.front.w * s;
      if (extra.left) { out.left = at('left', end + gapL, out.front.y, extra.left); end = out.left.x + lw; }
      if (extra.bottom) out.bottom = at('bottom', fx, out.front.y + e.front.h * s + gapB, extra.bottom);
    } else {
      const fx = extra.left ? left + lw + gapL : left;
      const fy = Math.max(bottom, extra.bottom ? Math.max(30, (own.bottom?.bottom || 0) + 22) + bh + gapB : 0);
      out.front = at('front', fx, fy);
      out.top = at('top', fx, fy + e.front.h * s + gap);
      out.right = at('right', fx + e.front.w * s + gap, fy);
      if (extra.left) out.left = at('left', left, fy, extra.left);
      if (extra.bottom) out.bottom = at('bottom', fx, fy - gapB - bh, extra.bottom);
      end = out.right.x + e.right.w * s;
    }
    if (extra.back) { out.back = at('back', end + 30, out.front.y, extra.back); end = out.back.x + extra.back.w * s; }
    return { out, end };
  };
  const fits = (s) => {
    const { out, end } = place(s);
    const high = Math.max(...Object.values(out).map((v) => v.y + v.h * s));
    return end <= W - 40 + 1e-9 && high <= H - 40 - topReserve + 1e-9;
  };
  // 三視圖要投影對齊,只能共用一個比例;立體圖可以另外指定
  const scale = custom.main || (SCALES.find(fits) ?? SCALES.at(-1));
  const at = (name, x, y, s = scale) => ({ name, x, y, scale: s, ...e[name] });
  const placed = place(scale).out;
  const { front, top, right } = placed;
  // 立體圖放右上角
  const x0 = first ? front.x + front.w * scale + gap : Math.max(right.x, top.x + top.w * scale + deep('top', 'right') + 6);
  // 第一角法的左/後視圖和前視圖同一列,立體圖要讓到它們上面
  const side = first ? [placed.left, placed.back].filter(Boolean) : [];
  const y0 = first ? Math.max(front.y, ...side.map((v) => v.y + v.h * scale + 8)) : top.y;
  const box = [x0, y0, W - 15, Math.max(y0 + 30, H - 18 - reserve)];
  const isoScale = custom.iso || (custom.crowded ? 0.6 : 1) * Math.max(Math.min(scale, (box[2] - box[0]) / e.iso.w, (box[3] - box[1]) / e.iso.h), scale / 20);
  // 上方空間不足時往下移,不超出圖框
  const isoY = Math.min((box[1] + box[3] - e.iso.h * isoScale) / 2, H - 12 - e.iso.h * isoScale);
  const isoX = Math.min((box[0] + box[2] - e.iso.w * isoScale) / 2, W - 12 - e.iso.w * isoScale);
  const iso = at('iso', isoX, isoY, isoScale);
  return { W, H, scale, views: { ...placed, iso } };
}

/**
 * 使用者拖曳過的視圖位置。三視圖要維持投影對齊:拖前視圖三個一起動,
 * 上視圖只能上下、右視圖只能左右;立體圖自由移動。
 */
function shiftViews(views, offsets) {
  const of = (name) => offsets[`view:${name}`] || [0, 0];
  const [fx, fy] = of('front');
  const shift = { front: [fx, fy], top: [fx, fy + of('top')[1]], right: [fx + of('right')[0], fy], iso: of('iso') };
  for (const [name, [dx, dy]] of Object.entries(shift)) {
    views[name].x += dx;
    views[name].y += dy;
    views[name].dy = dy;
  }
}

/** 各視圖每一側自動尺寸最外層離輪廓多遠 (mm) */
function dimDepth(dims) {
  const out = {};
  for (const d of dims.filter((x) => x.out)) {
    const side = d.kind === 'h' ? (d.out < 0 ? 'bottom' : 'top') : (d.out < 0 ? 'left' : 'right');
    out[d.view] ||= {};
    out[d.view][side] = Math.max(out[d.view][side] || 0, Math.abs(d.out));
  }
  return out;
}

/** 找不重疊的位置 (左下角),越靠圖紙右側中段越好;放不下回傳 null */
function freeSpot(w, h, W, H, blocked) {
  const want = [W * 0.7, H * 0.45];
  let best = null;
  for (let x = 12; x + w <= W - 12; x += 4) {
    for (let y = 12; y + h <= H - 12; y += 4) {
      if (blocked.some((b) => x < b[2] && b[0] < x + w && y < b[3] && b[1] < y + h)) continue;
      const far = Math.hypot(x + w / 2 - want[0], y + h / 2 - want[1]);
      if (!best || far < best.far) best = { far, p: [x, y] };
    }
  }
  return best?.p ?? null;
}

/** 版面上已有東西的矩形,自動放大圖要避開 */
function occupied(L, depth, { notes, bomHeight, tableHeight, revisions, logo, extra }) {
  const { W, H } = L;
  const out = Object.entries(L.views).filter(([, v]) => !v.off).map(([name, v]) => {
    const pad = (side) => (name === 'iso' ? 3 : (depth[name]?.[side] || 0) + 12);
    const label = name === 'iso' ? 3 : Math.max(26, pad('bottom'));
    return [v.x - pad('left'), v.y - label, v.x + v.w * v.scale + pad('right'), v.y + v.h * v.scale + pad('top')];
  });
  out.push([W - (logo ? 200 : 150) - 10, 10, W - 10, 50]); // 標題欄
  if (bomHeight || tableHeight) out.push([W - 150, H - 16 - bomHeight - tableHeight, W - 10, H - 10]);
  if (revisions.length) out.push([10, H - 16 - (revisions.length + 1) * 5.5, 150, H - 10]);
  if (extra) out.push(extra);
  for (const n of notes) if (n.p) out.push([n.p[0] - 20, n.p[1] - 20, n.p[0] + 20, n.p[1] + 20]);
  return out;
}

/**
 * 投影視圖/剖面的位置:預設貼著主視圖,壓到別的視圖時沿投影方向往外移;
 * 斜向的 (本來就自由擺放) 改找空位。clear = 有沒有找到不重疊的位置。
 */
function clearPlace(L, x, P, e, depth, blocked, s) {
  const pad = (side) => (depth[x.id]?.[side] ? depth[x.id][side] + 3 : 2);
  const [w, h] = [e.w * s, e.h * s];
  const rect = (at) => [at.x - pad('left'), at.y - Math.max(9, pad('bottom') + 7), at.x + w + pad('right'), at.y + h + Math.max(9, pad('top') + 7)];
  // 視圖連同它的尺寸要在圖框內
  const dim = (side) => (depth[x.id]?.[side] ? depth[x.id][side] + 2 : 0);
  const inside = (at) => at.x - dim('left') >= 10 && at.y - dim('bottom') >= 10 && at.x + w + dim('right') <= L.W - 10 && at.y + h + dim('top') <= L.H - 10;
  const free = (at) => {
    const r = rect(at);
    return inside(at) && !blocked.some((b) => r[0] < b[2] && b[0] < r[2] && r[1] < b[3] && b[1] < r[3]);
  };
  const off = spaced(x, depth);
  const base = placeProjected(P, e, x.sx, x.sy, off, s);
  // inFrame = 貼著主視圖的預設位置是否在圖框內
  const inFrame = inside(base);
  const done = (at, clear) => ({ at, clear, inFrame, s, rect: rect(at) });
  // 找不到不重疊的位置時,至少拉回圖框內
  const within = (v, low, high) => Math.max(low, Math.min(v, high));
  const kept = () => (inFrame ? base : {
    x: within(base.x, 10 + dim('left'), L.W - 10 - w - dim('right')),
    y: within(base.y, 10 + dim('bottom'), L.H - 10 - h - dim('top')),
  });
  if (free(base)) return done(base, true);
  if (x.sx && x.sy) {
    const r = rect(base);
    const spot = freeSpot(r[2] - r[0], r[3] - r[1], L.W, L.H, blocked);
    return spot ? done({ x: spot[0] + base.x - r[0], y: spot[1] + base.y - r[1] }, true) : done(kept(), false);
  }
  for (let more = 3; more <= 300; more += 3) {
    const at = placeProjected(P, e, x.sx, x.sy, off + more, s);
    if (free(at)) return done(at, true);
  }
  return done(kept(), false);
}

/** 剖切線:j = 固定的視圖座標 (0 = 直線), look = 觀察方向 */
function sectionLine(v, j, u, look, letter, [before, after]) {
  const at = toPaper(v, j === 0 ? [u, v.lo[1]] : [v.lo[0], u])[j];
  const from = Math.max(17, (j === 0 ? v.y : v.x) - before); // 不超出圖框
  const to = (j === 0 ? v.y + v.h * v.scale : v.x + v.w * v.scale) + after;
  const P = (s, t) => (j === 0 ? [t, s] : [s, t]); // s 沿剖切線, t 垂直於剖切線
  // 中心線只畫過視圖本身,不穿過尺寸數字
  const near = (j === 0 ? v.y : v.x) - 3;
  const far = (j === 0 ? v.y + v.h * v.scale : v.x + v.w * v.scale) + 3;
  const list = [{ type: 'line', a: P(near, at), b: P(far, at), layer: 'CENTER' }];
  for (const [s, out] of [[from, -1], [to, 1]]) {
    list.push({ type: 'line', a: P(s, at), b: P(s - out * 4, at), layer: 'OUTLINE' },
      { type: 'line', a: P(s, at), b: P(s, at + look * 6), layer: 'DIM' },
      { type: 'tri', pts: [P(s, at + look * 6), P(s - 0.8, at + look * 3), P(s + 0.8, at + look * 3)], layer: 'DIM' },
      { type: 'text', p: P(s + out * 4, at - (j === 0 ? 0 : 1.5)), text: letter, h: 4, anchor: 'middle', rot: 0, layer: 'TEXT' });
  }
  return list;
}

export const toPaper = (v, [u, w]) => [v.x + (u - v.lo[0]) * v.scale, v.y + (w - v.lo[1]) * v.scale];

/**
 * 延伸線要接到實際圖形上:在量測座標 (i) 相同的圖形點中,挑最靠近尺寸線那一側的點。
 * 實線優先,沒有才用虛線;都找不到就維持原點。
 */
export function attach(geo, p, i, side) {
  const j = 1 - i;
  const sign = side === 'b' || side === 'l' ? 1 : -1;
  for (const list of [geo.visible, geo.hidden]) {
    const hits = list.flatMap((g) => {
      if (g.t === 'line' || g.t === 'poly') return [g.p[0], g.p.at(-1)];
      const angles = g.t === 'arc' ? [g.a0, g.a1] : [0, 90, 180, 270];
      return angles.map((a) => [g.c[0] + g.r * Math.cos((a * Math.PI) / 180), g.c[1] + g.r * Math.sin((a * Math.PI) / 180)]);
    }).filter((q) => Math.abs(q[i] - p[i]) < 1e-3);
    if (hits.length) {
      const q = hits.reduce((best, h) => (sign * h[j] < sign * best[j] ? h : best));
      return i === 0 ? [p[0], q[1]] : [q[0], p[1]];
    }
  }
  return p;
}

/** 孔是否位在圓形外形的中心 (車削件):外圓直徑等於整個外形時,同心孔不需定位 */
function centered(hole, features, bbox) {
  const cross = VIEW_AXES[VIEW_OF_AXIS[hole.axis]];
  return features.bosses.some((b) => b.axis === hole.axis
    && cross.every((i) => Math.abs(b.start[i] - hole.start[i]) < 1e-3 && Math.abs(2 * b.radius - (bbox.max[i] - bbox.min[i])) < 1e-2));
}

/** 依特徵產生尺寸;id 盡量穩定,讓使用者的調整在改模型後仍然保留 */
export function autoDims({ views, features: all, bbox }, { holeTable: useTable = false, style = null } = {}) {
  // 組合圖依慣例只標外形尺寸,零件用件號與零件表表示 (各零件的尺寸用「各零件出圖」)
  const features = style?.asm && all.parts?.length > 1
    ? { ...all, holes: [], bosses: [], fillets: [], chamfers: [], outlines: [], levels: { x: [], y: [], z: [] } }
    : all;
  const dims = [];
  const ext = Object.fromEntries(['front', 'top', 'right'].map((k) => [k, extent(views[k])]));
  const stacks = {};
  const linear = (id, view, kind, from, to, side, link) => {
    const i = kind === 'h' ? 0 : 1;
    const p1 = attach(views[view], from, i, side);
    // 孔的定位尺寸終點是孔中心,不需移動
    const p2 = link?.type === 'holepos' || link?.type === 'holespan' ? to : attach(views[view], to, i, side);
    const e = ext[view];
    const edge = { b: e.lo[1], t: e.hi[1], l: e.lo[0], r: e.hi[0] }[side];
    const d = { id, view, kind, p1, p2, edge, out: 0, link };
    const span = [p1[i], p2[i]].sort((a, b) => a - b);
    (stacks[view + side] ||= { room: 0.15 * (e.hi[i] - e.lo[i]), sign: side === 'b' || side === 'l' ? -1 : 1, list: [] }).list.push({ d, span });
    dims.push(d);
    return d;
  };

  // 圓周均佈的孔:標節圓直徑,不逐一標 X、Y
  const onCircle = new Set();
  const circles = [];
  if (style?.pcd && !useTable) {
    for (const axis of ['z', 'y', 'x']) {
      const view = VIEW_OF_AXIS[axis];
      const cross = VIEW_AXES[view];
      const same = features.holes.filter((h) => h.axis === axis);
      for (const g of boltCircles(same, cross, [...features.holes, ...features.bosses].filter((f) => f.axis === axis))) {
        g.holes.forEach((h) => onCircle.add(h.id));
        circles.push({ ...g, view, axis, cross });
      }
    }
  }

  // 孔的定位尺寸:由左下角基準到孔中心
  for (const axis of ['z', 'y', 'x']) {
    const view = VIEW_OF_AXIS[axis];
    const all = useTable ? [] : features.holes.filter((h) => h.axis === axis && !centered(h, features, bbox));
    const holes = all.filter((h) => !onCircle.has(h.id));
    const [a, b] = VIEW_AXES[view];
    // 節圓圓心不在零件中心、也沒有同軸特徵時,要標它的位置
    for (const g of circles.filter((x) => x.view === view && !x.coaxial)) {
      if (g.cross.every((i, k) => Math.abs(g.c[k] - (bbox.min[i] + bbox.max[i]) / 2) < 1e-3)) continue;
      const ids = g.holes.map((h) => h.id);
      linear(`pcdx:${view}:${Math.min(...ids)}`, view, 'h', [bbox.min[a], ext[view].hi[1]], g.c, 't', { type: 'holepos', axis: AXES[a], ids, from: bbox.min[a], center: true });
      linear(`pcdy:${view}:${Math.min(...ids)}`, view, 'v', [ext[view].hi[0], bbox.min[b]], g.c, 'r', { type: 'holepos', axis: AXES[b], ids, from: bbox.min[b], center: true });
    }
    for (const [dirIndex, ai, kind, side] of [[0, a, 'h', 't'], [1, b, 'v', 'r']]) {
      const datum = bbox.min[ai];
      const mid = (bbox.min[ai] + bbox.max[ai]) / 2;
      // 左右 (上下) 對稱:以中心線為基準標孔距
      const pairs = style?.sym ? mirrored(holes, ai, mid) : null;
      if (pairs) {
        const other = dirIndex === 0 ? b : a;
        for (const pair of pairs) {
          const ends = [pair.low, pair.high].map((g) => Math.max(...g.map((h) => h.start[other])));
          const point = (v, o) => (dirIndex === 0 ? [v, o] : [o, v]);
          const ids = [pair.low, pair.high].map((g) => g.map((h) => h.id));
          const d = linear(`sym:${view}:${kind}:${Math.min(...ids.flat())}`, view, kind,
            point(mid - pair.d / 2, ends[0]), point(mid + pair.d / 2, ends[1]), side, { type: 'holespan', axis: AXES[ai], low: ids[0], high: ids[1] });
          d.mirror = { i: dirIndex, at: mid };
        }
        continue;
      }
      for (const c of uniq(holes.map((h) => h.start[ai])).sort((m, n) => m - n)) {
        const group = holes.filter((h) => Math.abs(h.start[ai] - c) < 1e-3);
        const other = dirIndex === 0 ? b : a;
        const far = Math.max(...group.map((h) => h.start[other]));
        const p1 = dirIndex === 0 ? [datum, ext[view].hi[1]] : [ext[view].hi[0], datum];
        const p2 = dirIndex === 0 ? [c, far] : [far, c];
        linear(`pos:${view}:${kind}:${Math.min(...group.map((h) => h.id))}`, view, kind, p1, p2, side,
          { type: 'holepos', axis: AXES[ai], ids: group.map((h) => h.id), from: datum });
      }
    }
  }

  // 車削件:側視圖標各段直徑,階面長度由端面起算
  const shaft = turned(features, bbox);
  if (shaft) {
    const k = AXES.indexOf(shaft.axis);
    const i = VIEW_AXES[shaft.view].indexOf(k); // 主軸在視圖裡是水平 (0) 或垂直 (1)
    const j = 1 - i;
    const across = VIEW_AXES[shaft.view][j];
    const middle = (bbox.min[k] + bbox.max[k]) / 2;
    const point = (a, b) => (i === 0 ? [a, b] : [b, a]);
    for (const step of shaft.steps) {
      const at = (step.from + step.to) / 2;
      const low = i === 0 ? 'l' : 'b';
      const high = i === 0 ? 'r' : 't';
      const d = linear(`od:${shaft.axis}:${step.r}`, shaft.view, j === 0 ? 'h' : 'v',
        point(at, shaft.center[across] - step.r), point(at, shaft.center[across] + step.r), at < middle ? low : high, { type: 'outline' });
      d.dia = true;
    }
  }

  // 階高 / 板厚與外形
  const [mn, mx] = [bbox.min, bbox.max];
  const span = (axis) => ({ type: 'stretch', axis });
  for (const [view, kind, ai, side] of [['front', 'v', 2, 'l'], ['front', 'h', 0, 'b'], ['top', 'v', 1, 'l']]) {
    const e = ext[view];
    const point = (v) => (kind === 'h' ? [v, e.lo[1]] : [e.lo[0], v]);
    // 口袋/長槽的側壁已由輪廓尺寸標註,不再當成階高
    const walls = (features.outlines || []).filter((o) => AXES.indexOf(o.axis) !== ai).flatMap((o) => [o.min[ai], o.max[ai]]);
    const inner = features.levels[AXES[ai]].filter((v) => v > mn[ai] + 1e-3 && v < mx[ai] - 1e-3 && !walls.some((w) => Math.abs(w - v) < 1e-3));
    // 車削件已標最大直徑,不再重複標截面的外形
    const repeated = shaft && AXES[ai] !== shaft.axis && Math.abs(mx[ai] - mn[ai] - 2 * Math.max(...shaft.steps.map((s) => s.r))) < 0.02;
    // 階面太多時圖面會太亂;車削件的階長是必要尺寸,放寬上限
    if (inner.length <= (shaft?.axis === AXES[ai] ? 16 : 10)) inner.forEach((v, i) => linear(`lvl:${AXES[ai]}:${i}`, view, kind, point(mn[ai]), point(v), side, span(AXES[ai])));
    if (!repeated) linear(`ov:${AXES[ai]}`, view, kind, point(mn[ai]), point(mx[ai]), side, span(AXES[ai]));
  }

  // 口袋、長槽、方形凸台
  for (const [index, o] of (features.outlines || []).entries()) {
    const view = VIEW_OF_AXIS[o.axis];
    const [a, b] = VIEW_AXES[view];
    const lo = [o.min[a], o.min[b]];
    const hi = [o.max[a], o.max[b]];
    const datum = [bbox.min[a], bbox.min[b]];
    const link = { type: 'outline' };
    const add = (what, k, from, to, at) => {
      if (Math.abs(to - from) < 1e-3) return;
      const point = (v) => (k === 0 ? [v, at] : [at, v]);
      linear(`ol:${view}:${index}:${what}`, view, k === 0 ? 'h' : 'v', point(from), point(to), k === 0 ? 't' : 'r', link);
    };
    if (o.slot) {
      const long = hi[0] - lo[0] > hi[1] - lo[1] ? 0 : 1;
      const short = 1 - long;
      const r = (hi[short] - lo[short]) / 2;
      const mid = lo[short] + r;
      add('len', long, lo[long] + r, hi[long] - r, hi[short]);
      add('x', long, datum[long], lo[long] + r, mid);
      add('y', short, datum[short], mid, hi[long]);
    } else {
      add('w', 0, lo[0], hi[0], hi[1]);
      add('h', 1, lo[1], hi[1], hi[0]);
      add('x', 0, datum[0], lo[0], hi[1]);
      add('y', 1, datum[1], lo[1], hi[0]);
    }
  }

  // 排版:重複的尺寸去掉;短的放內側,互不干擾的排在同一列
  const drop = new Set();
  const seen = new Set();
  for (const { room, sign, list } of Object.values(stacks)) {
    const levels = [];
    for (const { d, span } of [...list].sort((m, n) => (m.span[1] - m.span[0]) - (n.span[1] - n.span[0]))) {
      const key = [d.view, d.kind, ...span.map((v) => v.toFixed(3))].join();
      if (seen.has(key)) { drop.add(d); continue; }
      seen.add(key);
      let level = levels.findIndex((row) => row.every(([s, t]) => span[0] >= t + room || span[1] <= s - room));
      if (level < 0) level = levels.push([]) - 1;
      levels[level].push(span);
      d.out = sign * (9 + 7 * level);
    }
  }
  for (let i = dims.length - 1; i >= 0; i--) if (drop.has(dims[i])) dims.splice(i, 1);

  // 直徑:同視圖、同直徑、同深度合併成 n×⌀d
  const lead = (id, view, kind, c, r, extra) => dims.push({ id, view, kind, c, r, ...extra });
  const uv = (view, p) => VIEW_AXES[view].map((i) => p[i]);
  const groups = (list, keyOf) => Object.values(list.reduce((m, f) => { (m[keyOf(f)] ||= []).push(f); return m; }, {}));
  for (const g of circles) {
    const ids = g.holes.map((h) => h.id);
    lead(`pcd:${g.view}:${Math.min(...ids)}`, g.view, 'dia', g.c, g.R, { pitch: true, note: '', angle: Math.PI / 4, link: { type: 'pcd', ids, c: g.c, cross: g.cross } });
    // 沒有孔落在水平或垂直方向時,標第一孔的起始角度
    const a = startAngle(g);
    if (a !== null) lead(`ang:${g.view}:${Math.min(...ids)}`, g.view, 'ang', g.c, g.R, { a, note: '', link: { type: 'pcdang', ids, c: g.c, cross: g.cross } });
  }
  for (const g of groups(features.holes.filter((h) => h.axis && !useTable), (h) => [h.axis, h.radius, h.through || h.depth].join())) {
    const h = g[0];
    const view = VIEW_OF_AXIS[h.axis];
    lead(`dia:${Math.min(...g.map((x) => x.id))}`, view, 'dia', uv(view, h.start), h.radius, {
      count: g.length,
      centers: g.map((x) => uv(view, x.start)),
      note: h.through ? '' : ` DP${fmt(h.depth)}`,
      depth: h.through ? undefined : h.depth,
      even: circles.some((c) => g.every((x) => c.holes.includes(x))),
      link: { type: 'holedia', ids: g.map((x) => x.id) },
    });
  }
  for (const [i, g] of groups(features.bosses.filter((h) => h.axis && !shaft?.coaxial(h)), (h) => [h.axis, h.radius].join()).entries()) {
    const view = VIEW_OF_AXIS[g[0].axis];
    lead(`boss:${i}`, view, 'dia', uv(view, g[0].start), g[0].radius, { count: g.length, note: '' });
  }
  for (const [i, g] of groups(features.fillets.filter((h) => h.axis && !(!h.internal && shaft?.coaxial(h))), (h) => [h.axis, h.radius].join()).entries()) {
    const view = VIEW_OF_AXIS[g[0].axis];
    const corner = (f) => uv(view, f.point)[0] + uv(view, f.point)[1];
    const first = [...g].sort((a, b) => corner(a) - corner(b))[0];
    const c = uv(view, first.start);
    const p = uv(view, first.point);
    const link = g.every((f) => f.editable) ? { type: 'fillet', points: g.map((f) => f.point), radius: g[0].radius } : undefined;
    lead(`rad:${i}`, view, 'r', c, g[0].radius, { count: g.length, angle: Math.atan2(p[1] - c[1], p[0] - c[0]), link });
  }
  for (const [i, g] of groups(features.chamfers, (h) => [h.axis, h.size].join()).entries()) {
    const view = VIEW_OF_AXIS[g[0].axis];
    lead(`chm:${i}`, view, 'note', uv(view, g[0].point), 0, { count: g.length, size: g[0].size, link: { type: 'chamfer', points: g.map((f) => f.point), size: g[0].size } });
  }
  // 可由其他尺寸推得的 (尺寸鏈封閉) 標成參考尺寸,不讓自動圖面一開始就重複定義
  const extra = redundant(dims);
  return dims.map((d) => (extra.has(d.id) ? { ...d, ref: true } : d));
}

export function valueOf(d) {
  if (d.kind === 'dia') return d.r * 2;
  if (d.kind === 'r') return d.r;
  if (d.kind === 'note') return d.size;
  if (d.kind === 'ang') return d.a;
  if (d.q) return Math.hypot(...d.q[0].map((v, i) => v - d.q[1][i])); // 斜向視圖:模型上兩點的實長
  const dx = d.p2[0] - d.p1[0];
  const dy = d.p2[1] - d.p1[1];
  return d.kind === 'h' ? Math.abs(dx) : d.kind === 'v' ? Math.abs(dy) : Math.hypot(dx, dy);
}

export function label(d, o = {}) {
  const s = d.style;
  if (d.kind === 'ang') return `${o.prefix ?? ''}${o.text || `${Number(d.a.toFixed(2))}°`}${o.tol ? ` ${o.tol}` : ''}${o.suffix ?? ''}`;
  const sign = d.dia ? `${d.pitch ? 'PCD ' : ''}⌀` : `${d.pitch ? 'PCD ' : ''}${{ dia: '⌀', r: 'R', note: 'C' }[d.kind] || ''}`;
  const count = d.count > 1 ? `${d.count}×` : '';
  const thread = o.thread && d.kind === 'dia' ? `${o.thread}×${THREAD_PITCH[o.thread]}` : null;
  const body = o.text || thread || `${sign}${num(valueOf(d), s)}`;
  // 偏差值是 mm;英制圖面只標等級代號
  const fit = o.fit && !thread && d.kind !== 'r' && d.kind !== 'note' ? ` ${s?.unit === 'inch' ? o.fit : fitText(o.fit, valueOf(d))}` : '';
  const note = d.depth !== undefined ? ` DP${num(d.depth, s)}` : d.note;
  const even = d.even ? ' 均佈' : '';
  const full = `${o.prefix ?? count}${body}${fit}${o.tol ? ` ${o.tol}` : ''}${o.suffix ?? `${note ?? ''}${even}`}`;
  return d.ref || o.ref ? `(${full})` : full;
}

const drag0 = (o) => Boolean(o.drag && (o.drag[0] || o.drag[1]));
const isLinear = (d) => d.kind === 'h' || d.kind === 'v' || d.kind === 'aligned';

/** 線段是否穿過矩形 (Liang-Barsky) */
function crosses([a, b], [x0, y0, x1, y1]) {
  let t0 = 0;
  let t1 = 1;
  const d = [b[0] - a[0], b[1] - a[1]];
  for (const [p, q] of [[-d[0], a[0] - x0], [d[0], x1 - a[0]], [-d[1], a[1] - y0], [d[1], y1 - a[1]]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/** 圖元 → 線段,供引線避讓 */
function segmentsOf(prims) {
  return prims.flatMap((p) => {
    if (p.type === 'line') return [[p.a, p.b]];
    if (p.type === 'poly') return p.pts.slice(1).map((q, i) => [p.pts[i], q]);
    if (p.type !== 'circle' && p.type !== 'arc') return [];
    const a0 = p.type === 'arc' ? p.a0 : 0;
    const sweep = p.type === 'arc' ? (p.a1 - p.a0 + 360) % 360 : 360;
    const at = (i) => { const a = ((a0 + (sweep * i) / 24) * Math.PI) / 180; return [p.c[0] + p.r * Math.cos(a), p.c[1] + p.r * Math.sin(a)]; };
    return Array.from({ length: 24 }, (_, i) => [at(i), at(i + 1)]);
  });
}

/** 引線標註自動找不重疊的方向與長度 */
function placeLeader(d, v, o, boxes, W, H, segments = []) {
  if (drag0(o)) return dimPrims(d, v, o);
  const base = d.angle ?? (d.kind === 'note' ? Math.PI / 4 : -Math.PI / 4);
  // 圓角與倒角的箭頭固定在特徵上,只能改長度
  const fixed = d.kind === 'note' || (d.kind === 'r' && d.angle !== undefined);
  const turns = fixed ? [0] : [0, 90, -90, 180, 45, -45, 135, -135];
  let best = null;
  for (const len of [9, 16, 24, 32]) {
    for (const turn of turns) {
      const prims = dimPrims(d, v, o, { angle: base + (turn * Math.PI) / 180, len });
      const box = textBox(prims.find((p) => p.type === 'text'));
      // 文字壓到文字最嚴重,其次是壓到圖線;同樣乾淨時取較短的引線
      const overlap = boxes.reduce((s, b) => s + overlapArea(box, b), 0);
      let score = (overlap > 0 ? 200 + overlap : 0) + segments.filter((g) => crosses(g, box)).length * 3;
      // 自己的引線也不能劃過別人的文字
      const own = segmentsOf(prims.filter((p) => p.type === 'line'));
      score += 100 * boxes.filter((b) => own.some((g) => crosses(g, b))).length;
      if (box[0] < 11 || box[1] < 11 || box[2] > W - 11 || box[3] > H - 11) score += 1000;
      if (score === 0) return prims;
      score += len / 100;
      if (!best || score < best.score) best = { score, prims };
    }
  }
  return best.prims;
}

/** 單一尺寸 → 圖元 */
const ARROWS_FIT = 6.5; // 尺寸線短於此 (mm) 放不下兩個箭頭

export function dimPrims(d, v, o, place = null) {
  const out = [];
  const [dx, dy] = o.drag || [0, 0];
  const text = label(d, o);
  const H = d.style?.h || 3.2;
  const tag = { dim: d.id, override: Boolean(o.text), stale: d.stale };
  const line = (a, b, extra) => out.push({ type: 'line', a, b, layer: 'DIM', ...tag, ...extra });
  const arrow = (tip, angle) => {
    const p = (a, r) => [tip[0] + Math.cos(a) * r, tip[1] + Math.sin(a) * r];
    out.push({ type: 'tri', pts: [tip, p(angle + 0.18, 2.8), p(angle - 0.18, 2.8)], layer: 'DIM', ...tag });
  };
  const put = (p, anchor, rot = 0) => out.push({ type: 'text', p, text, h: H, anchor, rot, layer: 'DIM', ...tag });

  if (d.kind === 'h' || d.kind === 'v' || d.kind === 'aligned') {
    const a = toPaper(v, d.p1);
    const b = toPaper(v, d.p2);
    let t;
    if (d.kind === 'h') t = [1, 0];
    else if (d.kind === 'v') t = [0, 1];
    else { const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]; }
    if (d.kind === 'aligned' && t[0] < 0) t = [-t[0], -t[1]];
    const n = [-t[1], t[0]]; // 文字在尺寸線上方/左方
    // 尺寸線位置 (沿法向量的座標)
    const dotn = (p) => p[0] * n[0] + p[1] * n[1];
    let level;
    if (d.edge !== undefined) {
      const edge = d.kind === 'h' ? toPaper(v, [v.lo[0], d.edge]) : toPaper(v, [d.edge, v.lo[1]]);
      level = dotn(edge) + (d.kind === 'h' ? d.out : -d.out);
    } else level = dotn(a) + (d.offset ?? 10);
    level += dx * n[0] + dy * n[1];
    const q = (p) => [p[0] + n[0] * (level - dotn(p)), p[1] + n[1] * (level - dotn(p))];
    const qa = q(a);
    const qb = q(b);
    for (const [p, end] of [[a, qa], [b, qb]]) {
      const s = Math.sign(level - dotn(p)) || 1;
      line([p[0] + n[0] * s, p[1] + n[1] * s], [end[0] + n[0] * s * 1.5, end[1] + n[1] * s * 1.5]);
    }
    line(qa, qb, { main: d.kind });
    const ang = Math.atan2(qb[1] - qa[1], qb[0] - qa[0]);
    const span = Math.hypot(qb[0] - qa[0], qb[1] - qa[1]);
    // 兩個箭頭在內側放不下時翻到外側;使用者可再反向
    const outward = (span < ARROWS_FIT) !== Boolean(o.flip);
    arrow(qa, outward ? ang + Math.PI : ang);
    arrow(qb, outward ? ang : ang + Math.PI);
    if (outward) {
      const u = [Math.cos(ang), Math.sin(ang)];
      for (const [p, s] of [[qa, -1], [qb, 1]]) line(p, [p[0] + u[0] * s * 5, p[1] + u[1] * s * 5]);
    }
    const slide = dx * t[0] + dy * t[1];
    const w = textWidth(text, H);
    // 文字放不下時移到尺寸線外側
    const out2 = !drag0(o) && w > span - 5 ? span / 2 + w / 2 + 3.5 : 0;
    const k = slide + out2 * (Math.sign((qb[0] - qa[0]) * t[0] + (qb[1] - qa[1]) * t[1]) || 1);
    const mid = [(qa[0] + qb[0]) / 2 + t[0] * k + n[0] * 1.1, (qa[1] + qb[1]) / 2 + t[1] * k + n[1] * 1.1];
    // 文字超出尺寸線兩端時 (放不下或被使用者拖出去),尺寸線跟著延伸到文字下方
    const u = [Math.cos(ang), Math.sin(ang)];
    const at = (mid[0] - qa[0]) * u[0] + (mid[1] - qa[1]) * u[1];
    const along = (s) => [qa[0] + u[0] * s, qa[1] + u[1] * s];
    if (at + w / 2 > span + 0.5) line(qb, along(at + w / 2));
    if (at - w / 2 < -0.5) line(qa, along(at - w / 2));
    put(mid, 'middle', (Math.atan2(t[1], t[0]) * 180) / Math.PI);
    out.push({ type: 'dimdef', kind: d.kind === 'aligned' ? 1 : 0, p13: a, p14: b, p10: qb, mid, angle: d.kind === 'v' ? 90 : 0, text, ...tag });
    return out;
  }

  if (d.kind === 'ang') {
    // 角度尺寸:由水平中心線到第一孔
    const o0 = toPaper(v, d.c);
    const R = d.r * v.scale + 7;
    const t = (d.a * Math.PI) / 180;
    const at = (a, r) => [o0[0] + r * Math.cos(a), o0[1] + r * Math.sin(a)];
    line(o0, at(0, R + 2));
    line(o0, at(t, R + 2));
    const steps = Math.max(4, Math.ceil(d.a / 5));
    for (let i = 0; i < steps; i++) line(at((t * i) / steps, R), at((t * (i + 1)) / steps, R));
    const head = Math.min(2.8 / R, t / 3);
    const toward = (from, to) => Math.atan2(to[1] - from[1], to[0] - from[0]);
    arrow(at(0, R), toward(at(0, R), at(head, R)));
    arrow(at(t, R), toward(at(t, R), at(t - head, R)));
    const mid = at(t / 2, R + 2.5);
    put([mid[0] + dx, mid[1] + dy], 'start');
    return out;
  }

  const c = toPaper(v, d.c);
  const r = d.r * v.scale;
  const angle = place?.angle ?? d.angle ?? (d.kind === 'note' ? Math.PI / 4 : -Math.PI / 4);
  const len = place?.len ?? 9;
  const onEdge = [c[0] + r * Math.cos(angle), c[1] + r * Math.sin(angle)];
  const elbow = [onEdge[0] + Math.cos(angle) * len + dx, onEdge[1] + Math.sin(angle) * len + dy];
  const right = elbow[0] >= c[0];
  // 拖曳後箭頭仍指向圓周上最靠近文字的方向
  const a2 = d.kind === 'note' || (d.kind === 'r' && d.angle !== undefined) ? angle : Math.atan2(elbow[1] - c[1], elbow[0] - c[0]);
  const tip = [c[0] + r * Math.cos(a2), c[1] + r * Math.sin(a2)];
  const end = [elbow[0] + (right ? 1 : -1) * (textWidth(text, H) + 1), elbow[1]];
  line(tip, elbow);
  line(elbow, end);
  arrow(tip, Math.atan2(elbow[1] - tip[1], elbow[0] - tip[0]));
  const mid = [(elbow[0] + end[0]) / 2, elbow[1] + 1];
  put(mid, 'middle');
  if (d.kind === 'dia') out.push({ type: 'dimdef', kind: 3, p10: [2 * c[0] - tip[0], 2 * c[1] - tip[1]], p15: tip, mid, text, ...tag });
  if (d.kind === 'r') out.push({ type: 'dimdef', kind: 4, p10: c, p15: tip, mid, text, ...tag });
  return out;
}

export function sheet({ views, dims, overrides, paper, title, notes = [], features = null, section = null, bom = {}, bbox = null, angle = 'third', holeTable: useTable = false, names = [], autoDetail = false, style = null, offsets = {}, viewScale = {}, hidden = [], unplaced = [], extras = [], lines = [], page = null, cuts = null, noBom = false }) {
  const rows = noBom ? [] : bomRows(features?.parts, bom, names, (v) => num(v, style));
  const holes = useTable && features && bbox ? holeRows(features.holes, bbox, (v) => num(v, style)) : [];
  const bomHeight = rows.length ? (rows.length + 1) * BOM_ROW + 2 : 0;
  const tableHeight = holes.length ? holeTableSize(holes.length, PAPERS[paper][1]).height + 2 : 0;
  const revisions = revisionRows(title.revisions);
  const depth = dimDepth(dims.filter((d) => !overrides[d.id]?.deleted));
  // 左/仰/後視圖各取第一個做投影對齊;自訂角度與重複的放空白處
  const aligned = {};
  const free = [];
  // 投影視圖與剖面跟著主視圖放;其餘對齊前視圖或找空位
  // loose = 主視圖不在同一頁,改成自由擺放
  const tied = (v) => !v.loose && (v.kind === 'proj' || v.kind === 'section');
  for (const x of extras.filter((v) => !tied(v))) {
    if (!x.loose && ['left', 'bottom', 'back'].includes(x.kind) && !aligned[x.kind]) aligned[x.kind] = x;
    else free.push(x);
  }
  const sizes = Object.fromEntries(Object.entries(aligned).map(([k, x]) => [k, extent(x.geo)]));
  // 前視圖往左/下投影的視圖:版面先讓出空間
  const room = {};
  if (angle !== 'first') {
    for (const x of extras.filter((v) => tied(v) && v.parent === 'front' && !(v.sx && v.sy))) {
      const [key, gap] = x.sy < 0 ? ['bottom', 'gapB'] : x.sx < 0 ? ['left', 'gapL'] : [];
      if (!key || sizes[key]) continue;
      sizes[key] = extent(x.geo);
      room[gap] = spaced(x, depth);
    }
  }
  const arrange = (main, sized = sizes, reserved = room) => layout(views, paper, bomHeight + tableHeight + (bomHeight || tableHeight ? 4 : 0), angle, revisions.length ? (revisions.length + 1) * 5.5 : 0, depth, { ...viewScale, main, crowded: free.length > 0, aligned: sized, own: Object.fromEntries(Object.entries(aligned).map(([k, x]) => [k, depth[x.id]])), ...reserved });
  // 單獨放都超過整張圖紙 (扣掉標題欄) 的新增視圖 (細長零件常見),只把它自己縮小
  const scaleFor = (L, x, e, wanted) => {
    const pad = (side) => (depth[x.id]?.[side] ? depth[x.id][side] + 5 : 0);
    const fits = (s) => e.w * s + pad('left') + pad('right') <= L.W - 24 && e.h * s + 9 + pad('bottom') + pad('top') <= L.H - 64;
    return fits(wanted) ? wanted : SCALES.find((s) => s < wanted && fits(s)) ?? SCALES.at(-1);
  };
  const centered = (L, { w, h }) => [(L.W - w) / 2, (L.H - h) / 2]; // 沒有空位時放中間,由使用者拖曳
  // 新增的視圖放在空白處;放不下時 (比例為自動) 逐級縮小,直到全部不重疊
  // 多頁時,放在別頁的視圖不佔空間
  const drawnViews = (L) => (page?.total > 1 ? { ...L, views: Object.fromEntries(Object.entries(L.views).filter(([k]) => !hidden.includes(k))) } : L);
  const spotsFor = (L) => {
    const blocked = occupied(drawnViews(L), depth, { notes, bomHeight, tableHeight, revisions, logo: title.company || title.logo });
    return free.map((x) => {
      const e = extent(x.geo);
      const pad = (side) => (depth[x.id]?.[side] ? depth[x.id][side] + 5 : 0);
      const s = scaleFor(L, x, e, L.scale);
      const [w, h] = [e.w * s + pad('left') + pad('right'), e.h * s + 9 + pad('bottom') + pad('top')];
      const spot = freeSpot(w, h, L.W, L.H, blocked);
      if (spot) blocked.push([spot[0], spot[1], spot[0] + w, spot[1] + h]);
      return { e, s, at: spot && [spot[0] + pad('left'), spot[1] + pad('bottom')], w, h };
    });
  };
  // 投影視圖與剖面:依序擺放,彼此和其他視圖都不重疊
  const tiedPlaces = (L, spots) => {
    const views = Object.fromEntries(Object.entries(L.views).filter(([k]) => !['left', 'bottom'].includes(k) || aligned[k]));
    const blocked = occupied(drawnViews({ ...L, views }), depth, { notes, bomHeight, tableHeight, revisions, logo: title.company || title.logo });
    for (const s of spots) if (s.at) blocked.push([s.at[0], s.at[1], s.at[0] + s.e.w * s.s, s.at[1] + s.e.h * s.s]);
    const out = new Map();
    const placed = { ...L.views };
    for (const [kind, x] of Object.entries(aligned)) placed[x.id] = L.views[kind];
    for (const [i, x] of free.entries()) {
      const [px, py] = spots[i].at ?? centered(L, spots[i]);
      placed[x.id] = { x: px, y: py, scale: spots[i].s, ...spots[i].e };
    }
    for (const x of extras.filter(tied)) {
      const P = placed[x.parent];
      if (!P) continue;
      const e = extent(x.geo);
      const spot = clearPlace(L, x, P, e, depth, blocked, scaleFor(L, x, e, P.scale));
      blocked.push(spot.rect);
      placed[x.id] = { ...spot.at, scale: spot.s, ...e };
      out.set(x.id, spot);
    }
    return out;
  };
  // 新增視圖最多讓整張圖縮到只有三視圖時的一半;放不下的改成回報,不再一直縮小
  const base = viewScale.main ? 0 : arrange(undefined, {}, {}).scale;
  const floor = base / 2;
  let L = arrange(viewScale.main);
  // 對齊的視圖放不進圖框時 (比例固定) 改為自由擺放
  const demote = (kind) => { free.push({ ...aligned[kind], loose: true }); delete aligned[kind]; delete sizes[kind]; };
  const outside = (v) => v.x < 10 || v.y < 10 || v.x + v.w * L.scale > L.W - 10 || v.y + v.h * L.scale > L.H - 10
    || (v.x + v.w * L.scale > L.W - 150 && v.y < 50); // 壓到標題欄
  for (let again = true; again;) {
    again = false;
    for (const kind of Object.keys(aligned)) {
      if (!L.views[kind] || !outside(L.views[kind])) continue;
      demote(kind);
      L = arrange(viewScale.main);
      again = true;
      break;
    }
  }
  let spots = spotsFor(L);
  let places = tiedPlaces(L, spots);
  if (!viewScale.main) {
    const fitted = () => spots.every((x) => x.at) && [...places.values()].every((x) => x.inFrame);
    const clear = () => spots.every((x) => x.at) && [...places.values()].every((x) => x.clear);
    const use = (scale) => { L = arrange(scale); spots = spotsFor(L); places = tiedPlaces(L, spots); };
    const smaller = (from) => SCALES.filter((v) => v < from && v >= floor);
    // 先縮到放得進圖框;到下限仍放不下就維持原比例
    const start = L.scale;
    for (const scale of smaller(start)) {
      if (fitted()) break;
      use(scale);
    }
    if (!fitted() && L.scale !== start) use(start);
    // 再試著避開重疊,避不開也維持原比例
    if (places.size && !clear()) {
      const keep = L.scale;
      for (const scale of smaller(keep).filter((v) => v >= keep / 2)) {
        use(scale);
        if (clear()) break;
      }
      if (!clear()) use(keep);
    }
  }
  shiftViews(L.views, offsets);
  // 刪除的視圖仍保留位置 (投影對齊用),只是不畫
  for (const name of hidden) if (L.views[name]) L.views[name].off = true;
  // 新增的視圖:和三視圖同比例,可拖曳
  const titles = {};
  // 比例和整張圖不同的視圖在名稱後標出
  const named = (x, s) => (s === L.scale ? x.title : `${x.title} (${ratio(s)})`);
  const below = new Set(); // 名稱放在視圖下方
  if (extras.length) {
    views = { ...views };
    for (const [i, x] of free.entries()) {
      const { e, s, at } = spots[i];
      const [px, py] = at ?? centered(L, spots[i]);
      const [dx, dy] = offsets[`view:${x.id}`] || [0, 0];
      views[x.id] = x.geo;
      titles[x.id] = named(x, s);
      L.views[x.id] = { name: x.id, x: px + dx, y: py + dy, scale: s, ...e };
    }
    // 對齊的視圖:只能沿投影方向移動,另一方向跟著前視圖
    const [fx, fy] = offsets['view:front'] || [0, 0];
    for (const [kind, x] of Object.entries(aligned)) {
      const [ox, oy] = offsets[`view:${x.id}`] || [0, 0];
      const v = L.views[kind];
      delete L.views[kind];
      const [dx, dy] = kind === 'bottom' ? [fx, oy] : [ox, fy];
      views[x.id] = x.geo;
      titles[x.id] = x.title;
      below.add(x.id);
      L.views[x.id] = { ...v, name: x.id, x: v.x + dx, y: v.y + dy, dy };
    }
    // 投影視圖:跟著主視圖,只能沿投影方向移動 (斜向的立體圖自由移動)
    for (const x of extras.filter(tied)) {
      const P = L.views[x.parent];
      if (!P) continue;
      const e = extent(x.geo);
      // 主視圖被拖過時跟著移動
      const main = places.get(x.id);
      const [mx, my] = offsets[`view:${x.parent}`] || [0, 0];
      const s = main?.s ?? scaleFor(L, x, e, P.scale);
      const at = main ? { x: main.at.x + mx, y: main.at.y + my } : placeProjected(P, e, x.sx, x.sy, spaced(x, depth), s);
      const [ox, oy] = offsets[`view:${x.id}`] || [0, 0];
      const [dx, dy] = [x.sx ? ox : 0, x.sy ? oy : 0];
      views[x.id] = x.geo;
      titles[x.id] = named(x, s);
      if (x.sy <= 0) below.add(x.id);
      L.views[x.id] = { name: x.id, x: at.x + dx, y: at.y + dy, scale: s, dy, ...e };
    }
  }
  // 只用來讓出空間的位置不畫
  for (const key of ['left', 'bottom']) if (!aligned[key]) delete L.views[key];
  const prims = [];
  const noHidden = style?.hideAsm && features?.parts?.length > 1;
  for (const [name, v] of Object.entries(L.views)) {
    if (v.off) continue;
    const start = prims.length;
    for (const [list, layer] of [[noHidden ? [] : views[name].hidden, 'HIDDEN'], [views[name].visible, 'OUTLINE']]) {
      for (const g of list) {
        if (g.t === 'circle') prims.push({ type: 'circle', c: toPaper(v, g.c), r: g.r * v.scale, layer });
        else if (g.t === 'arc') prims.push({ type: 'arc', c: toPaper(v, g.c), r: g.r * v.scale, a0: g.a0, a1: g.a1, layer });
        else if (g.t === 'line') prims.push({ type: 'line', a: toPaper(v, g.p[0]), b: toPaper(v, g.p[1]), layer });
        else prims.push({ type: 'poly', pts: g.p.map((p) => toPaper(v, p)), layer });
      }
    }
    if (views[name].cut) for (const [a, b] of hatch(views[name].cut, 3 / v.scale)) prims.push({ type: 'line', a: toPaper(v, a), b: toPaper(v, b), layer: 'HATCH' });
    for (const p of prims.slice(start)) p.view = name;
  }
  if (features) {
    const all = centerlines(features, L.views, toPaper);
    if (!section) prims.push(...all);
    else {
      // 剖面視圖只畫留下來那一半的中心線
      const i = AXES.indexOf(section.axis);
      const u = section.axis === 'x' ? 1 : 0;
      const kept = (f) => {
        const at = sectionAt(section, f.start[u]);
        // 保留的那一半:前視在剖面之後 (+Y),右視與上視在剖面之前
        return section.axis === 'y' ? Math.max(f.start[i], f.end[i]) >= at - f.radius : Math.min(f.start[i], f.end[i]) <= at + f.radius;
      };
      const v = L.views[{ y: 'front', x: 'right', z: 'top' }[section.axis]];
      const within = (p) => p.a[0] >= v.x - 4 && p.a[0] <= v.x + v.w * v.scale + 4 && p.a[1] >= v.y - 4 && p.a[1] <= v.y + v.h * v.scale + 4;
      const inside = centerlines({ holes: features.holes.filter(kept), bosses: features.bosses.filter(kept) }, L.views, toPaper);
      prims.push(...all.filter((p) => !within(p)), ...inside.filter(within));
    }
  }
  if (section && !L.views.top.off && !L.views[{ y: 'front', x: 'right', z: 'top' }[section.axis]].off) prims.push(...cutLine(section, L.views.top, toPaper, L.views.front, depth));

  // 參考線
  for (const l of lines) {
    const v = L.views[l.view];
    if (v && !v.off) prims.push({ type: 'line', a: toPaper(v, l.p1), b: toPaper(v, l.p2), layer: 'REF', ref: l.id, view: undefined });
  }
  // 自訂剖面的剖切線
  // cuts = 這一頁要畫剖切線的剖面 (剖面本身可能放在別頁)
  for (const x of cuts || extras.filter((v) => v.kind === 'section')) {
    const P = L.views[x.parent];
    const map = viewMap(x.parent, cuts || extras);
    if (!P || P.off || !map || (!cuts && !L.views[x.id])) continue;
    const k = VIEW_AXES[map.view].indexOf(AXES.indexOf(x.axis));
    if (k < 0) continue;
    const j = map.swap ? 1 - k : k;
    const reach = (side) => Math.max(26, (depth[x.parent]?.[side] || 0) + 20);
    const ends = j === 0 ? [reach('bottom'), reach('top')] : [reach('left'), reach('right')];
    prims.push(...sectionLine(P, j, map.s[j] * x.at, { y: 1, x: -1, z: -1 }[x.axis] * map.s[j], x.letter, ends));
  }

  const { W, H } = L;
  const visible = dims.filter((d) => !overrides[d.id]?.deleted && L.views[d.view] && !L.views[d.view].off).map((d) => ({ ...d, style }));
  // 局部放大:自動產生的放大圖,會把圈內太小的尺寸搬過去
  // 一般公差表:標題欄左邊放得下就放左邊,否則放在標題欄上方
  const tol = style?.tolTable ? toleranceClass(title.tolerance) : null;
  const beside = L.W - 150 - (title.company || title.logo ? 50 : 0) - TOL_WIDTH - 3;
  const tolAt = !tol ? null : beside >= 11 ? [beside, 10] : [L.W - 10 - TOL_WIDTH, 52];
  const auto = autoDetail && !(features?.parts?.length > 1)
    ? autoDetails(visible, L, occupied(L, depth, { notes, bomHeight, tableHeight, revisions, logo: title.company || title.logo, extra: tolAt && [tolAt[0], tolAt[1], tolAt[0] + TOL_WIDTH, tolAt[1] + TOL_HEIGHT] }),
      (id) => overrides[id]?.deleted || notes.some((n) => n.id === id))
    : [];
  const details = [...notes.filter((n) => n.type === 'detail'), ...auto].filter((n) => !L.views[n.view]?.off);
  const moved = new Map();
  for (const n of details) if (n.auto && L.views[n.view]) for (const d of movedDims(n, visible, L.scale)) if (!moved.has(d.id)) moved.set(d.id, n);
  const boxes = [];
  const put = (list) => {
    prims.push(...list);
    for (const p of list) if (p.type === 'text') boxes.push(textBox(p));
  };
  // 線性尺寸位置固定,先放;註解次之;引線標註最後找空位
  for (const d of visible.filter((x) => isLinear(x) && !moved.has(x.id))) put(dimPrims(d, L.views[d.view], overrides[d.id] || {}));
  // 使用者註解 (座標為紙面 mm);換紙張時限制在圖紙內
  for (const n of details) {
    const v = L.views[n.view];
    if (v) {
      // 名稱放在搬過來的尺寸下面
      const under = visible.filter((d) => moved.get(d.id) === n && d.kind === 'h' && d.out < 0).length;
      put(detailPrims(n, n.p, views[n.view], v, toPaper, detailLetter(details, n.id), { note: n.id }, under ? under * 7 + 2 : 0, offsets[`label:detail:${n.id}`]));
    }
  }
  for (const n of notes.filter((x) => x.type !== 'detail')) {
    const p = [Math.min(Math.max(n.p[0], 2), W - 8), Math.min(Math.max(n.p[1], 2), H - 6)];
    if (n.type === 'aux') {
      const face = features?.inclined?.find((f) => f.key === n.key);
      if (face) put(auxPrims(n, p, face, L.scale, L.views, toPaper, auxLetter(notes, n.id), { note: n.id }, (v) => num(v, style)));
      continue;
    }
    const tip = n.tip && L.views[n.tip.view] && !L.views[n.tip.view].off ? toPaper(L.views[n.tip.view], n.tip.uv) : null;
    put(notePrims(n, p, tip, { note: n.id, stale: n.stale }));
  }
  // 孔編號先放,引線標註才會避開
  if (holes.length) put(holeTags(holes, L.views, toPaper));
  // 節圓與對稱中心線
  const mirrors = new Set();
  for (const d of visible) {
    const v = L.views[d.view];
    if (d.pitch && d.c) prims.push({ type: 'circle', c: toPaper(v, d.c), r: d.r * v.scale, layer: 'CENTER', dim: d.id });
    const key = d.mirror && `${d.view}:${d.mirror.i}`;
    if (!key || mirrors.has(key)) continue;
    mirrors.add(key);
    const [x, y] = toPaper(v, d.mirror.i === 0 ? [d.mirror.at, v.lo[1]] : [v.lo[0], d.mirror.at]);
    prims.push(d.mirror.i === 0 ? { type: 'line', a: [x, y - 3], b: [x, y + v.h * v.scale + 3], layer: 'CENTER' }
      : { type: 'line', a: [x - 3, y], b: [x + v.w * v.scale + 3, y], layer: 'CENTER' });
  }
  for (const d of visible.filter((x) => !isLinear(x) && !moved.has(x.id))) {
    const o = overrides[d.id] || {};
    const v = L.views[d.view];
    put(placeLeader(d, v, o, boxes, W, H, segmentsOf(prims)));
    if (o.thread) prims.push(...threadArcs(d, v, o.thread, toPaper, { dim: d.id }));
  }

  // 搬到放大圖上的尺寸
  const stacked = {};
  for (const d of visible.filter((x) => moved.has(x.id))) {
    const n = moved.get(d.id);
    const v = L.views[n.view];
    const zoom = { ...v, x: n.p[0], y: n.p[1], lo: n.c, scale: v.scale * n.k };
    const o = overrides[d.id] || {};
    if (isLinear(d)) {
      const sign = Math.sign(d.out);
      const key = `${n.id}:${d.kind}:${sign}`;
      stacked[key] = (stacked[key] ?? -1) + 1;
      put(dimPrims({ ...d, edge: n.c[d.kind === 'h' ? 1 : 0] + sign * n.r, out: sign * (5 + 7 * stacked[key]) }, zoom, o));
    } else {
      put(placeLeader(d, zoom, o, boxes, W, H, segmentsOf(prims)));
      if (o.thread) prims.push(...threadArcs(d, zoom, o.thread, toPaper, { dim: d.id }));
    }
  }

  if (rows.length) prims.push(...bomTable(rows, W, H), ...(L.views.iso.off ? [] : balloons(rows, L.views.iso, toPaper, offsets)));
  if (holes.length) prims.push(...holeTable(holes, W, H - 10 - bomHeight, H));

  if (unplaced.length) prims.push({ type: 'text', p: [14, 14], text: `其他尺寸: ${unplaced.join('、')}`, h: 3.5, anchor: 'start', rot: 0, layer: 'TEXT' });

  if (revisions.length) prims.push(...revisionTable(revisions, H));
  if (tolAt) prims.push(...toleranceTable(tol, ...tolAt));

  // 圖框與標題欄
  const line = (a, b) => prims.push({ type: 'line', a, b, layer: 'FRAME' });
  const rect = (x0, y0, x1, y1) => { line([x0, y0], [x1, y0]); line([x1, y0], [x1, y1]); line([x1, y1], [x0, y1]); line([x0, y1], [x0, y0]); };
  const text = (p, t, h = 3, anchor = 'start') => prims.push({ type: 'text', p, text: t, h, anchor, rot: 0, layer: 'TEXT' });
  rect(10, 10, W - 10, H - 10);
  const x = W - 150;
  rect(x, 10, W - 10, 38);
  line([x, 24], [W - 10, 24]);
  line([x + 80, 10], [x + 80, 38]);
  text([x + 2, 33], '品名', 2.5);
  // 太長的文字先縮小字高,再截短,不超出欄位
  const fit = (p, value, h, width) => {
    let t = String(value || '-');
    const size = Math.max(2.2, Math.min(h, (h * width) / textWidth(t, h)));
    while (t.length > 1 && textWidth(t, size) > width) t = `${t.slice(0, -2)}…`;
    text(p, t, size);
  };
  fit([x + 4, 26.5], title.name, 4, 74);
  if (page && page.total > 1) text([x + 118, 27], `第 ${page.no} / ${page.total} 頁`, 3);
  text([x + 2, 19], '材料', 2.5);
  fit([x + 4, 12.5], title.material, 3.5, 74);
  text([x + 82, 33], `比例 ${ratio(L.scale)}    單位 ${style?.unit || 'mm'}    ${paper}`, 3);
  text([x + 82, 27], angle === 'first' ? '第一角法' : '第三角法', 3);
  if (title.company || title.logo) {
    rect(x - 50, 10, x, 50);
    if (title.logo) prims.push({ type: 'image', p: [x - 48, 20], w: 46, h: 28, href: title.logo });
    let company = title.company || '';
    while (company.length > 1 && textWidth(company, 3.5) > 46) company = company.slice(0, -1);
    text([x - 25, 13.5], company, 3.5, 'middle');
  }
  text([x + 82, 19], '繪圖', 2.5);
  fit([x + 92, 19], title.author, 3, 46);
  rect(x, 38, W - 10, 50);
  line([x + 80, 38], [x + 80, 50]);
  text([x + 2, 45.5], '通用公差', 2.5);
  fit([x + 4, 40.5], title.tolerance, 3.5, 74);
  text([x + 82, 45.5], '表面處理', 2.5);
  fit([x + 84, 40.5], title.finish, 3.5, 54);
  text([x + 82, 13], '日期', 2.5);
  text([x + 92, 13], title.date || '-', 3);
  const cutName = section && { y: 'front', x: 'right', z: 'top' }[section.axis];
  for (const [name, v] of Object.entries(L.views)) {
    if (v.off) continue;
    // 下排視圖的名稱在下方,上排在頂端
    const low = v.y < H / 2 || (aligned.bottom && (name === 'front' || name === 'right'));
    let y = low && name !== 'iso' ? v.y - Math.max(21, (depth[name]?.bottom || 0) + 7) : H - 15;
    if (angle === 'first' && (name === 'front' || name === 'right')) y = H - 15;
    // 有版次表時,左上角的名稱往下讓
    if (revisions.length && name !== 'iso' && y === H - 15) y = Math.min(y, H - 14 - (revisions.length + 1) * 5.5);
    if (name === 'iso') y = H - 15 - bomHeight - tableHeight;
    if (titles[name]) y = below.has(name) ? v.y - Math.max(8, (depth[name]?.bottom || 0) + 7) : v.y + v.h * v.scale + Math.max(4, (depth[name]?.top || 0) + 4);
    // 固定在頂端的名稱要跟著視圖上下移動 (其餘已隨 v.y 移動)
    if (name === 'iso' || y === H - 15) y += v.dy || 0;
    const [dx, dy] = offsets[`label:${name}`] || [0, 0]; // 使用者拖曳名稱
    // 比例和標題欄不同的視圖要另外註明
    const own = name === 'iso' && viewScale.iso ? ` (${ratio(v.scale)})` : '';
    text([v.x + (v.w * v.scale) / 2 + dx, y + dy], `${name === cutName ? '剖面 A-A' : titles[name] || NAMES[name]}${own}`, 3, 'middle');
    prims.at(-1).label = name;
  }
  // 放不下 (找不到不重疊位置) 的新增視圖,提示使用者移到別頁
  const crowded = [...free.filter((_, i) => !spots[i].at), ...extras.filter((x) => tied(x) && L.views[x.id] && places.get(x.id)?.clear !== true)].map((x) => x.id);
  return { ...L, prims, rows, details, depth, crowded };
}
