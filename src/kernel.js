// CAD kernel: STEP 特徵辨識、直接修改、隱藏線投影 (OpenCascade via replicad)
import { fastProject } from './fastview.js';
import { extent } from './extent.js';
import {
  getOC, importSTEP, makeBox, makeCylinder, basicFaceExtrusion,
  makeProjectedEdges, ProjectionCamera, measureVolume, measureArea, draw, Vector, makeCompound,
} from 'replicad';

const AXES = ['x', 'y', 'z'];
const EPS = 1e-4;
const r4 = (v) => Math.round(v * 1e4) / 1e4 || 0;
const arr = (v) => [v.x, v.y, v.z];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const axisIndex = (d) => d.findIndex((c) => Math.abs(Math.abs(c) - 1) < 1e-6);

function noSolidReason(text) {
  if (/=\s*DOCUMENT_FILE\s*\(/.test(text)) return '這是組合件的總表檔,零件放在其他檔案。請從 CAD 匯出成「單一 STEP 檔」';
  if (/SHELL_BASED_SURFACE_MODEL|GEOMETRIC_CURVE_SET|WIREFRAME/.test(text)) return '這是曲面或線框模型,沒有實體 (solid)。請在 CAD 轉成實體後再匯出';
  return 'STEP 檔裡沒有實體 (solid)';
}

export const loadStep = async (blob) => {
  const shape = await importSTEP(blob).catch(() => null);
  if (!shape || !shape.faces || solidCount(shape) < 1) throw new Error(noSolidReason(await blob.text()));
  return shape;
};

export function bbox(shape) {
  const [min, max] = shape.boundingBox.bounds;
  return { min: min.map(r4), max: max.map(r4) };
}

function count(shape, type) {
  const oc = getOC();
  const ex = new oc.TopExp_Explorer(shape.wrapped, oc.TopAbs_ShapeEnum[type], oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
  let n = 0;
  for (; ex.More(); ex.Next()) n++;
  ex.delete();
  return n;
}
const solidCount = (s) => count(s, 'TopAbs_SOLID');
const shellCount = (s) => count(s, 'TopAbs_SHELL');

function isValid(shape) {
  const oc = getOC();
  const a = new oc.BRepCheck_Analyzer(shape.wrapped, true, false, false);
  const ok = a.IsValid();
  a.delete();
  return ok;
}

function cylinderData(face) {
  const oc = getOC();
  const s = new oc.BRepAdaptor_Surface(face.wrapped, true);
  const cyl = s.Cylinder();
  const ax = cyl.Axis();
  const loc = ax.Location();
  const dir = ax.Direction();
  const out = {
    radius: cyl.Radius(),
    loc: [loc.X(), loc.Y(), loc.Z()],
    dir: [dir.X(), dir.Y(), dir.Z()],
    span: s.LastUParameter() - s.FirstUParameter(),
  };
  [loc, dir, ax, cyl, s].forEach((o) => o.delete());
  return out;
}

/**
 * 有些 CAD 把圓柱面輸出成 B-spline 或旋轉曲面。取樣法向量與點,判斷是否其實是圓柱。
 * 回傳格式與 cylinderData 相同;不是圓柱回傳 null。
 */
function fittedCylinder(face) {
  const at = [0.13, 0.5, 0.87];
  const samples = [];
  for (const u of at) {
    for (const v of at) {
      const p = arr(face.pointOnSurface(u, v));
      const n = arr(face.normalAt(p)); // 長度不一定是 1
      const l = Math.hypot(...n) || 1;
      samples.push({ p, n: n.map((c) => c / l) });
    }
  }
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let dir = [0, 0, 0];
  for (const s of samples) {
    const c = cross(samples[0].n, s.n);
    if (Math.hypot(...c) > Math.hypot(...dir)) dir = c;
  }
  const len = Math.hypot(...dir);
  if (len < 0.1) return null; // 平面
  dir = dir.map((v) => v / len);
  if (samples.some((s) => Math.abs(dot(s.n, dir)) > 1e-3)) return null;
  // 垂直軸向的平面座標
  const seed = Math.abs(dir[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const e1 = cross(dir, seed);
  const k = Math.hypot(...e1);
  const u = e1.map((v) => v / k);
  const w = cross(dir, u);
  const flat = (q) => [dot(q, u), dot(q, w)];
  // 圓心 = 各法線的最小平方交點
  let [a, b, c, x, y] = [0, 0, 0, 0, 0];
  for (const s of samples) {
    const p = flat(s.p);
    const n = flat(s.n);
    const m = [1 - n[0] * n[0], -n[0] * n[1], 1 - n[1] * n[1]];
    a += m[0]; b += m[1]; c += m[2];
    x += m[0] * p[0] + m[1] * p[1];
    y += m[1] * p[0] + m[2] * p[1];
  }
  const det = a * c - b * b;
  if (Math.abs(det) < 1e-6) return null;
  const center = [(c * x - b * y) / det, (a * y - b * x) / det];
  const radii = samples.map((s) => { const p = flat(s.p); return Math.hypot(p[0] - center[0], p[1] - center[1]); });
  const radius = radii.reduce((s, r) => s + r, 0) / radii.length;
  const tol = Math.max(1e-3, radius * 1e-4);
  if (radii.some((r) => Math.abs(r - radius) > tol)) return null;
  // 圓周角度範圍:邊界點之間最大的空隙以外
  const angles = face.edges.flatMap((e) => Array.from({ length: 17 }, (_, i) => flat(arr(e.pointAt(i / 16)))))
    .map((p) => Math.atan2(p[1] - center[1], p[0] - center[0])).sort((m, n) => m - n);
  const gap = angles.reduce((m, v, i) => Math.max(m, i ? v - angles[i - 1] : v + 2 * Math.PI - angles.at(-1)), 0);
  const span = gap < 0.6 ? 2 * Math.PI : 2 * Math.PI - gap;
  const loc = [0, 1, 2].map((i) => u[i] * center[0] + w[i] * center[1]);
  return { radius, loc, dir, span };
}

/** 辨識孔、圓柱凸台、圓角、倒角 */
export function features(shape) {
  const cyls = [];
  const chamfers = [];
  const levels = { x: new Set(), y: new Set(), z: new Set() };
  const outlines = new Map();
  const slanted = [];
  for (const face of shape.faces) {
    const fitted = ['BSPLINE_SURFACE', 'REVOLUTION_SURFACE'].includes(face.geomType) ? fittedCylinder(face) : null;
    if (face.geomType === 'CYLINDRE' || fitted) {
      const c = fitted || cylinderData(face);
      // 軸向正規化: 讓最大分量為正
      const big = c.dir.reduce((m, v, i) => (Math.abs(v) > Math.abs(c.dir[m]) ? i : m), 0);
      if (c.dir[big] < 0) c.dir = c.dir.map((v) => -v);
      const base = add(c.loc, c.dir, -dot(c.loc, c.dir)); // 軸線上最靠近原點的點
      const p = arr(face.pointOnSurface(0.5, 0.5));
      const n = arr(face.normalAt(p));
      const radial = sub(sub(p, base), c.dir.map((v) => v * dot(sub(p, base), c.dir)));
      const internal = dot(n, radial) < 0;
      const bb = face.boundingBox.bounds;
      const ts = [];
      const ai = axisIndex(c.dir);
      if (ai >= 0) ts.push(bb[0][ai], bb[1][ai]);
      else {
        for (const e of face.edges) for (const q of [0, 0.25, 0.5, 0.75]) ts.push(dot(arr(e.pointAt(q)), c.dir));
      }
      const t0 = Math.min(...ts);
      const t1 = Math.max(...ts);
      const flat = face.edges.every((e) => e.geomType === 'CIRCLE' || e.geomType === 'LINE');
      // 同一圓柱的兩半用容差比對 (四捨五入成字串會在進位邊界分成兩組)
      const near = (a, b) => Math.abs(a - b) < 1e-3;
      let g = cyls.find((o) => o.internal === internal && near(o.radius, c.radius) && near(o.t0, t0) && near(o.t1, t1)
        && o.dir.every((v, i) => near(v, c.dir[i]) && near(o.base[i], base[i])));
      if (!g) cyls.push(g = { internal, radius: c.radius, dir: c.dir, base, t0, t1, span: 0, flat: true, mid: p });
      g.span += c.span;
      g.flat &&= flat;
    } else if (face.geomType === 'PLANE') {
      const bb = face.boundingBox.bounds;
      const p = arr(face.center);
      const n = arr(face.normalAt(p));
      const flatAxis = axisIndex(n);
      if (flatAxis >= 0) {
        levels[AXES[flatAxis]].add(r4(p[flatAxis]));
        addOutlines(outlines, face, flatAxis, n);
      } else slanted.push({ face, n, p });
      const zero = n.findIndex((v) => Math.abs(v) < 1e-6);
      if (zero < 0) continue;
      const [a, b] = [0, 1, 2].filter((i) => i !== zero);
      if (Math.abs(Math.abs(n[a]) - Math.SQRT1_2) > 1e-4) continue;
      const la = bb[1][a] - bb[0][a];
      const lb = bb[1][b] - bb[0][b];
      const lz = bb[1][zero] - bb[0][zero];
      if (Math.abs(la - lb) < 1e-3 && la < lz) chamfers.push({ axis: AXES[zero], size: r4(la), point: p.map(r4), min: bb[0].map(r4), max: bb[1].map(r4), normal: n.map(r4) });
    }
  }

  // simplify 不一定能合併被切開的圓柱面,把首尾相接的同一圓柱併回一段
  const merged = [];
  for (const g of [...cyls].sort((a, b) => a.t0 - b.t0)) {
    const prev = merged.find((m) => m.internal === g.internal && Math.abs(m.radius - g.radius) < 1e-4
      && Math.abs(m.span - g.span) < 1e-3 && Math.abs(m.t1 - g.t0) < 1e-3
      && m.dir.every((v, i) => Math.abs(v - g.dir[i]) < 1e-6 && Math.abs(m.base[i] - g.base[i]) < 1e-3));
    if (prev) { prev.t1 = g.t1; prev.flat &&= g.flat; } else merged.push(g);
  }

  const holes = [];
  const bosses = [];
  const fillets = [];
  for (const g of merged) {
    const ai = axisIndex(g.dir);
    const f = {
      radius: r4(g.radius),
      axis: ai < 0 ? null : AXES[ai],
      dir: g.dir.map(r4),
      start: add(g.base, g.dir, g.t0).map(r4),
      end: add(g.base, g.dir, g.t1).map(r4),
      depth: r4(g.t1 - g.t0),
    };
    if (g.span < Math.PI * 2 - 1e-3) {
      // 只有四分之一圓、軸向平行座標軸的圓角可以修改
      const editable = ai >= 0 && Math.abs(g.span - Math.PI / 2) < 1e-3 && g.flat;
      fillets.push({ ...f, internal: g.internal, editable, point: g.mid.map(r4) });
    } else if (g.internal) {
      // 在孔壁內側(而非軸心)往外探,沉頭孔的底面才不會被當成通孔
      const k = [0, 1, 2].reduce((m, i) => (Math.abs(g.dir[i]) < Math.abs(g.dir[m]) ? i : m), 0);
      const u = [0, 0, 0];
      u[k] = 1;
      const rim = add(u, g.dir, -dot(u, g.dir));
      const off = (g.radius - 0.01) / Math.hypot(...rim);
      f.openStart = !inside(shape, add(add(f.start, rim, off), g.dir, -0.01));
      f.openEnd = !inside(shape, add(add(f.end, rim, off), g.dir, 0.01));
      // 很尖的鑽頭孔底,端點探測會落在尖角裡,誤判成通孔
      const tip = drillTip(shape, f);
      if (tip) f[tip.end === 'start' ? 'openStart' : 'openEnd'] = false;
      f.through = f.openStart && f.openEnd;
      f.editable = g.flat && ai >= 0;
      holes.push(f);
    } else bosses.push(f);
  }
  const order = (a, b) => (a.axis || '').localeCompare(b.axis || '') || a.start[0] - b.start[0]
    || a.start[1] - b.start[1] || a.start[2] - b.start[2] || a.radius - b.radius;
  holes.sort(order);
  const sorted = Object.fromEntries(AXES.map((a) => [a, [...levels[a]].sort((m, n) => m - n)]));
  const parts = shape.solids.map((s) => {
    const [min, max] = s.boundingBox.bounds;
    return { min: min.map(r4), max: max.map(r4), volume: r4(measureVolume(s)), faces: s.faces.length };
  });
  // 倒角已另外標註,其餘斜面提供輔助視圖
  const isChamfer = (p) => chamfers.some((c) => c.point.every((v, i) => Math.abs(v - p[i]) < 1e-3));
  const inclined = slanted.filter((f) => !isChamfer(f.p)).map(auxFace).filter(Boolean);
  const shapes = [...outlines.values()].map(({ probe, ends, ...o }) => ({ ...o, blind: ends === 1 && !inside(shape, probe) }));
  return { holes, bosses, fillets, chamfers, levels: sorted, parts, outlines: shapes, inclined };
}

/** 平面上非圓形的內框線 = 口袋、長槽、方孔或方形凸台 */
function addOutlines(map, face, axis, normal) {
  for (const wire of face.innerWires()) {
    const types = wire.edges.map((e) => e.geomType);
    const lines = types.filter((t) => t === 'LINE').length;
    if (!lines) continue;
    const [min, max] = wire.boundingBox.bounds.map((v) => v.map(r4));
    const [a, b] = [0, 1, 2].filter((i) => i !== axis);
    const size = [max[a] - min[a], max[b] - min[b]];
    if (Math.min(...size) < 0.05) continue;
    const slot = lines === 2 && types.includes('CIRCLE') && Math.abs(size[0] - size[1]) > 1e-3;
    // 同一輪廓在兩端各出現一次 (貫穿),只留一個
    const key = [axis, min[a], min[b], max[a], max[b]].join();
    const prev = map.get(key);
    // 開口往面的內側探一點:沒有材料表示是凹陷 (否則是凸台)
    const center = min.map((v, i) => (v + max[i]) / 2);
    map.set(key, { axis: AXES[axis], min, max, slot, probe: add(center, normal, -0.05), ends: (prev?.ends || 0) + 1 });
  }
}

/** 斜面的實形:把邊線投影到面自身的座標系 */
function auxFace({ face, n, p }) {
  const unit = (v) => { const k = Math.hypot(...v); return v.map((x) => x / k); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const zero = n.findIndex((v) => Math.abs(v) < 1e-6);
  const u = zero >= 0 ? [0, 1, 2].map((i) => (i === zero ? 1 : 0)) : unit(cross([0, 0, 1], n));
  const v = unit(cross(n, u));
  const to = (q) => [dot(q, u), dot(q, v)];
  const paths = [];
  const circles = [];
  for (const e of face.edges) {
    const count = e.geomType === 'LINE' ? 1 : 32;
    const pts = Array.from({ length: count + 1 }, (_, k) => to(arr(e.pointAt(k / count))));
    if (e.geomType === 'CIRCLE' && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 1e-3) {
      const c = [0, 1].map((i) => pts.slice(1).reduce((s, q) => s + q[i], 0) / count);
      circles.push({ c, r: Math.hypot(pts[0][0] - c[0], pts[0][1] - c[1]) });
    } else paths.push(pts);
  }
  const all = [...paths.flat(), ...circles.flatMap(({ c, r }) => [[c[0] - r, c[1] - r], [c[0] + r, c[1] + r]])];
  if (!all.length) return null;
  const lo = [0, 1].map((i) => Math.min(...all.map((q) => q[i])));
  const hi = [0, 1].map((i) => Math.max(...all.map((q) => q[i])));
  const move = (q) => [r4(q[0] - lo[0]), r4(q[1] - lo[1])];
  return {
    key: [...n, ...p].map((x) => Math.round(x * 100) / 100 || 0).join(),
    normal: n.map(r4),
    center: p.map(r4),
    tilt: r4((Math.acos(Math.min(1, Math.max(...n.map(Math.abs)))) * 180) / Math.PI),
    w: r4(hi[0] - lo[0]),
    h: r4(hi[1] - lo[1]),
    paths: paths.map((pts) => pts.map(move)),
    circles: circles.map(({ c, r }) => ({ c: move(c), r: r4(r) })),
  };
}

/** 同一個形狀、同一組參數只算一次 (組合件的精確投影一個視圖要好幾秒) */
const memo = new WeakMap();
function cached(shape, key, make) {
  let map = memo.get(shape);
  if (!map) memo.set(shape, map = new Map());
  if (!map.has(key)) {
    // 拖曳剖切位置之類會不斷產生新參數,只留最近的
    if (map.size >= 40) map.delete(map.keys().next().value);
    map.set(key, make());
  }
  return map.get(key);
}

// 用極小方塊求交,判斷點是否在實體內。組合件只需和外框包住該點的零件求交
function inside(shape, p) {
  const h = 0.002;
  const solids = cached(shape, 'solids', () => shape.solids.map((solid) => ({ solid, box: solid.boundingBox.bounds })));
  const near = solids.filter(({ box: [min, max] }) => p.every((v, i) => v > min[i] - h && v < max[i] + h));
  let volume = 0;
  for (const { solid } of near) {
    const probe = makeBox(p.map((v) => v - h), p.map((v) => v + h));
    volume += measureVolume((solids.length > 1 ? solid : shape).intersect(probe, { simplify: false }));
  }
  return volume > (2 * h) ** 3 / 2;
}

function check(result, before, what) {
  if (!result || !isValid(result) || solidCount(result) !== solidCount(before) || measureVolume(result) <= 0) {
    throw new Error(`${what}失敗: 會產生不正確或分離的實體,已保留原模型`);
  }
  return result;
}

const coaxial = (a, b) => a.axis === b.axis && [0, 1, 2].every((i) => AXES[i] === a.axis || Math.abs(a.start[i] - b.start[i]) < 1e-3);

/** 實體內部的密閉空洞 (各是一個實體) */
function voids(shape) {
  const { min, max } = bbox(shape);
  const rest = makeBox(min.map((v) => v - 5), max.map((v) => v + 5)).cut(shape);
  return rest.solids.filter((s) => {
    const [a, b] = s.boundingBox.bounds;
    return a.every((v, i) => v > min[i] - 4) && b.every((v, i) => v < max[i] + 4);
  });
}
const spot = (s) => s.boundingBox.bounds.flat().map((v) => v.toFixed(2)).join();

/**
 * 盲孔底部的鑽頭尖角:接在孔的某一端、和孔同軸同徑、收到一點的圓錐面。
 * 回傳 { end: 'start'|'end', ratio: 尖角深度 / 半徑 };沒有則 null
 */
function drillTip(shape, h) {
  const ai = AXES.indexOf(h.axis);
  if (ai < 0) return null;
  const cones = shape.faces.filter((f) => f.geomType === 'CONE').map((f) => ({ f, box: f.boundingBox.bounds }));
  for (const end of ['start', 'end']) {
    const at = h[end][ai];
    const out = (end === 'start' ? -1 : 1) * Math.sign(h.dir[ai]);
    const mine = cones.filter(({ box: [min, max] }) => Math.abs((out > 0 ? min : max)[ai] - at) < 1e-3
      && [0, 1, 2].every((i) => i === ai || (min[i] > h.start[i] - h.radius - 1e-3 && max[i] < h.start[i] + h.radius + 1e-3)));
    if (!mine.length) continue;
    const length = Math.max(...mine.map(({ box: [min, max] }) => (out > 0 ? max[ai] - at : at - min[ai])));
    const area = mine.reduce((sum, { f }) => sum + measureArea(f), 0);
    // 截頭圓錐 (沉頭、倒角) 的面積和收成一點的不同
    const pointed = Math.PI * h.radius * Math.hypot(h.radius, length);
    if (Math.abs(area - pointed) < pointed * 0.01) return { end, ratio: length / h.radius };
  }
  return null;
}

/** 尖角的實體:底面圓心在 base,朝 dir (座標軸方向) 收到一點 */
function tipSolid(base, dir, radius, length) {
  const cone = draw([0, 0]).lineTo([radius, 0]).lineTo([0, length]).close().sketchOnPlane('XZ').revolve([0, 0, 1]);
  const ai = axisIndex(dir);
  const up = dir[ai] > 0;
  const turn = [[up ? 90 : -90, [0, 1, 0]], [up ? -90 : 90, [1, 0, 0]], [up ? 0 : 180, [1, 0, 0]]][ai];
  return (turn[0] ? cone.rotate(turn[0], [0, 0, 0], turn[1]) : cone).translate(base);
}

/**
 * 修改孔。op = { type:'hole', at:[x,y,z] 原孔起點, radius, newRadius?, newDepth?, move?:[dx,dy,dz] }
 * 移動時,同軸的沉頭孔一起移動。鑽頭尖角跟著孔重做,角度不變 (深度指直孔部分)。
 */
export function editHole(shape, op) {
  const all = features(shape).holes;
  const target = all.find((h) => Math.abs(h.radius - op.radius) < 1e-3 && h.start.every((v, i) => Math.abs(v - op.at[i]) < 1e-3));
  if (!target) throw new Error('找不到要修改的孔');
  const group = op.move ? all.filter((h) => coaxial(h, target)) : [target];
  if (group.some((h) => !h.editable)) throw new Error('這個孔的端面不是平面、與其他孔相交,或軸向不平行座標軸,第一版無法修改');

  const tips = new Map();
  for (const h of group) {
    const tip = drillTip(shape, h);
    if (!tip) continue;
    tips.set(h, tip);
  }
  const outward = (h, end) => (end === 'start' ? h.dir.map((v) => -v) : h.dir);

  let filled = shape;
  // 孔的座標經過四捨五入,補料略大一點才會和周圍完全融合,不留薄片面
  for (const h of group) {
    filled = filled.fuse(makeCylinder(h.radius + 0.001, h.depth, h.start, h.dir));
    const tip = tips.get(h);
    if (tip) filled = filled.fuse(tipSolid(h[tip.end], outward(h, tip.end), h.radius + 0.001, (h.radius + 0.001) * tip.ratio));
  }
  filled = filled.simplify();
  // 孔底下面還有東西 (較小的盲孔、球形底…):補孔後成了密閉空洞,先一起補滿,最後原樣挖回
  let below = [];
  if (shellCount(filled) > shellCount(shape)) {
    const before = new Set(voids(shape).map(spot));
    below = voids(filled).filter((v) => !before.has(spot(v)));
    for (const v of below) filled = filled.fuse(v.clone());
    filled = filled.simplify();
    if (shellCount(filled) > shellCount(shape)) throw new Error('孔底形狀較複雜,無法修改');
  }

  let result = filled;
  let expected = 0;
  for (const h of group) {
    const radius = h === target && op.newRadius ? op.newRadius : h.radius;
    let start = add(h.start, op.move || [0, 0, 0]);
    let depth = h.depth;
    if (h === target && op.newDepth) {
      if (h.through) throw new Error('通孔的深度由板厚決定,請改外形尺寸');
      if (!h.openStart) start = add(h.start, h.dir, h.depth - op.newDepth); // 開口在 end 端
      depth = op.newDepth;
    }
    // 開口端多切一點,避免殘留薄皮
    const a = h.openStart ? 0.001 : 0;
    const b = h.openEnd ? 0.001 : 0;
    result = result.cut(makeCylinder(radius, depth + a + b, add(start, h.dir, -a), h.dir));
    const tip = tips.get(h);
    if (tip) {
      const base = tip.end === 'start' ? start : add(start, h.dir, depth);
      result = result.cut(tipSolid(base, outward(h, tip.end), radius, radius * tip.ratio));
    }
    expected = Math.max(expected, Math.PI * radius * radius * (depth + (tip ? (radius * tip.ratio) / 3 : 0)));
  }
  for (const v of below) {
    result = result.cut(op.move ? v.clone().translate(op.move) : v.clone());
    // 孔改淺時,下面的孔要跟著加長,否則中間會隔著一層料
    const ai = AXES.indexOf(target.axis);
    const [min, max] = v.boundingBox.bounds;
    if (op.newDepth && op.newDepth < target.depth && ai >= 0) {
      const radius = Math.max(...[0, 1, 2].filter((i) => i !== ai).map((i) => (max[i] - min[i]) / 2));
      const from = add(target.openStart ? add(target.start, target.dir, op.newDepth) : add(target.end, target.dir, -op.newDepth), op.move || [0, 0, 0]);
      const dir = target.openStart ? target.dir : target.dir.map((x) => -x);
      result = result.cut(makeCylinder(radius, target.depth - op.newDepth + 0.001, from, dir));
    }
  }
  result = check(result.simplify(), shape, '修改孔');
  if (shellCount(result) > shellCount(shape)) throw new Error('修改後孔底下方會變成密閉空洞,無法修改');
  const removed = measureVolume(filled) - measureVolume(result);
  const warning = removed < expected * 0.995 ? '新的孔超出零件邊界,或與其他特徵重疊,請確認'
    : below.length ? '孔底下方原有的形狀 (較小的孔、球面等) 保持原尺寸,請檢查' : null;
  return { shape: result, warning };
}

/** 沿軸向找出「截面固定」的區段,才能安全地拉長或縮短 */
function freeGap(shape, ai, from, to) {
  const blocked = [];
  for (const face of shape.faces) {
    const t = face.geomType;
    if (t === 'PLANE') {
      const n = arr(face.normalAt(face.center));
      if (Math.abs(n[ai]) < 1e-6) continue;
    } else if (t === 'CYLINDRE') {
      if (Math.abs(Math.abs(cylinderData(face).dir[ai]) - 1) < 1e-6) continue;
    }
    const bb = face.boundingBox.bounds;
    blocked.push([bb[0][ai], bb[1][ai]]);
  }
  blocked.sort((a, b) => a[0] - b[0]);
  let cursor = from;
  let best = [from, from];
  for (const [a, b] of [...blocked, [to, to]]) {
    const end = Math.min(a, to);
    if (end - cursor > best[1] - best[0]) best = [cursor, end];
    cursor = Math.max(cursor, b);
  }
  return best;
}

const slab = (box, ai, a, b) => {
  const lo = box.min.map((v) => v - 1);
  const hi = box.max.map((v) => v + 1);
  lo[ai] = a;
  hi[ai] = b;
  return makeBox(lo, hi);
};

/** 在 p 切開,座標大的一側移動 d:拉長時用切面填滿空隙,縮短時拿掉 p 起的一段 */
function slide(shape, ai, box, p, d) {
  const move = [0, 0, 0];
  move[ai] = d;
  const lower = shape.intersect(slab(box, ai, box.min[ai] - 1, p), { simplify: false });
  const upper = shape.intersect(slab(box, ai, d < 0 ? p - d : p, box.max[ai] + 1), { simplify: false }).translate(move);
  let result = lower.fuse(upper, { simplify: false });
  if (d > 0) {
    const section = lower.faces.filter((f) => {
      const bb = f.boundingBox.bounds;
      return Math.abs(bb[0][ai] - p) < 1e-3 && Math.abs(bb[1][ai] - p) < 1e-3;
    });
    for (const face of section) result = result.fuse(basicFaceExtrusion(face, new Vector(move)), { simplify: false });
  }
  return result;
}

/** 強制修改:沒有固定截面時,找受影響的面最少的位置硬插入或拿掉一段 */
function forceStretch(shape, op, ai, box) {
  const d = op.delta;
  const cut = Math.max(0, -d);
  const faces = shape.faces.map((f) => f.boundingBox.bounds.map((v) => v[ai]));
  const score = (p) => faces.reduce((n, [a, b]) => {
    if (a >= p && b <= p + cut && cut) return n + 10; // 整個特徵會被切掉
    return n + (a < p + cut && b > p ? 1 : 0);
  }, 0);
  const span = op.to - op.from - cut;
  const middle = op.from + span / 2;
  // 避開剛好落在既有面上的位置
  const places = Array.from({ length: 19 }, (_, k) => op.from + (span * (k + 1)) / 20 + Math.min(0.0137, span / 1000))
    .map((p) => ({ p, n: score(p) }))
    .sort((a, b) => a.n - b.n || Math.abs(a.p - middle) - Math.abs(b.p - middle));
  for (const { p } of places.slice(0, 8)) {
    try {
      const joined = slide(shape, ai, box, p, d);
      let result;
      try { result = check(joined.simplify(), shape, '修改尺寸'); } catch { result = check(joined, shape, '修改尺寸'); }
      // 結果的外形必須剛好改變指定的量
      const after = bbox(result);
      const was = box.max[ai] - box.min[ai];
      if (op.to >= box.max[ai] - 1e-3 && op.from <= box.min[ai] + 1e-3 && Math.abs(after.max[ai] - after.min[ai] - was - d) > 0.05) continue;
      return { shape: result, cut: p, warning: '已強制修改:切到斜面、圓角或孔的地方形狀會略有不同,請檢查' };
    } catch { /* 換下一個位置 */ }
  }
  throw new Error('強制修改也無法建立實體,已保留原模型');
}

/**
 * op = { type:'stretch', axis:'x'|'y'|'z', from, to, delta, force? }: 把 from~to 的距離改變 delta, 座標大的一側移動
 * force: 使用者同意改變形狀時,沒有固定截面的區段也照改
 */
export function stretch(shape, op) {
  const ai = AXES.indexOf(op.axis);
  const box = bbox(shape);
  const d = op.delta;
  if (op.to - op.from + d <= EPS) throw new Error('尺寸必須大於 0');
  const [a, b] = freeGap(shape, ai, op.from, op.to);
  const width = b - a;
  if (width < 0.02 || (d < 0 && -d > width - 0.01)) {
    if (op.force) return forceStretch(shape, op, ai, box);
    if (width < 0.02) throw new Error('這個方向沒有固定截面的區段 (有斜面、圓角或橫向孔),無法修改');
    throw new Error(`最多只能縮短 ${r4(width - 0.01)} mm,否則會切到特徵`);
  }
  const p = (a + b) / 2 - (d < 0 ? -d / 2 : 0);
  try {
    return { shape: check(slide(shape, ai, box, p, d).simplify(), shape, '修改尺寸'), cut: d < 0 ? p - d : p, warning: null };
  } catch (e) {
    if (op.force) return forceStretch(shape, op, ai, box);
    throw e;
  }
}

/** op = { type:'rotate', axis } 繞軸轉 90 度 (調整哪一面朝上) */
export function rotate(shape, op) {
  const dir = [0, 0, 0];
  dir[AXES.indexOf(op.axis)] = 1;
  return { shape: shape.clone().rotate(90, [0, 0, 0], dir), warning: null };
}

// 把一個直角區域補回或挖掉,再套上新的圓角/倒角
function reshapeCorner(shape, { k, lo, hi, corner, add: fill, expected, size, kind, what }) {
  const box = makeBox(lo, hi);
  const sharp = (fill ? shape.fuse(box) : shape.cut(box)).simplify();
  const change = Math.abs(measureVolume(sharp) - measureVolume(shape));
  if (Math.abs(change - expected) > expected * 0.02 + 1e-3) throw new Error(`${what}周圍形狀較複雜,無法修改`);
  check(sharp, shape, `修改${what}`);
  if (!(size > 0)) return { shape: sharp, warning: null };
  const mid = [...corner];
  mid[k] = (lo[k] + hi[k]) / 2;
  let result;
  try {
    result = sharp[kind](size, (e) => e.containsPoint(mid));
  } catch {
    throw new Error(`${what}尺寸太大或無法建立`);
  }
  return { shape: check(result, shape, `修改${what}`), warning: null };
}

const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-3);

/** op = { type:'fillet', point, radius, newRadius }  (newRadius 0 = 改回直角) */
export function editFillet(shape, op) {
  const f = features(shape).fillets.find((x) => Math.abs(x.radius - op.radius) < 1e-3 && near(x.point, op.point));
  if (!f || !f.editable) throw new Error('這個圓角無法修改');
  const k = AXES.indexOf(f.axis);
  const corner = [...f.start];
  const lo = [...f.start];
  const hi = [...f.end];
  for (const i of [0, 1, 2]) {
    if (i === k) continue;
    corner[i] = r4(f.start[i] + f.radius * Math.sign(f.point[i] - f.start[i]));
    lo[i] = Math.min(f.start[i], corner[i]);
    hi[i] = Math.max(f.start[i], corner[i]);
  }
  const expected = (1 - Math.PI / 4) * f.radius ** 2 * f.depth;
  return reshapeCorner(shape, { k, lo, hi, corner, add: !f.internal, expected, size: op.newRadius, kind: 'fillet', what: '圓角' });
}

/** op = { type:'chamfer', point, size, newSize }  (newSize 0 = 改回直角);僅外角 */
export function editChamfer(shape, op) {
  const c = features(shape).chamfers.find((x) => Math.abs(x.size - op.size) < 1e-3 && near(x.point, op.point));
  if (!c) throw new Error('找不到要修改的倒角');
  const k = AXES.indexOf(c.axis);
  const corner = [0, 1, 2].map((i) => (i === k ? c.min[i] : c.normal[i] > 0 ? c.max[i] : c.min[i]));
  const expected = (c.size ** 2 / 2) * (c.max[k] - c.min[k]);
  return reshapeCorner(shape, { k, lo: c.min, hi: c.max, corner, add: true, expected, size: op.newSize, kind: 'chamfer', what: '倒角' });
}

export function applyOp(shape, op) {
  if (op.type !== 'rotate' && solidCount(shape) > 1) throw new Error('組合件只能檢視與標註,不能修改模型');
  if (op.type === 'fillet') return editFillet(shape, op);
  if (op.type === 'chamfer') return editChamfer(shape, op);
  if (op.type === 'hole') return editHole(shape, op);
  if (op.type === 'stretch') return stretch(shape, op);
  if (op.type === 'rotate') return rotate(shape, op);
  throw new Error(`未知的操作 ${op.type}`);
}

// 第三角法視圖: dir 指向觀察者, x 為圖面向右
export const VIEWS = {
  front: { dir: [0, -1, 0], x: [1, 0, 0] },
  top: { dir: [0, 0, 1], x: [1, 0, 0] },
  right: { dir: [1, 0, 0], x: [0, 1, 0] },
  iso: { dir: [1, -1, 1], x: [1, 1, 0] },
};

function circle3(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-9) return null;
  const s = (p) => p[0] ** 2 + p[1] ** 2;
  const cx = (s(a) * (b[1] - c[1]) + s(b) * (c[1] - a[1]) + s(c) * (a[1] - b[1])) / d;
  const cy = (s(a) * (c[0] - b[0]) + s(b) * (a[0] - c[0]) + s(c) * (b[0] - a[0])) / d;
  return { c: [cx, cy], r: Math.hypot(a[0] - cx, a[1] - cy) };
}

function edge2d(e) {
  const at = (t) => { const p = e.pointAt(t); return [r4(p.x), r4(p.y)]; };
  const type = e.geomType;
  if (type === 'LINE') return { t: 'line', p: [at(0), at(1)] };
  if (type === 'CIRCLE') {
    const a = at(0);
    const b = at(1);
    const closed = Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-3;
    const m = at(closed ? 1 / 3 : 0.5);
    const c = circle3(a, m, closed ? at(2 / 3) : b);
    // 極短的邊用三點求圓會得到亂數的大圓,多取一點確認
    const q = at(0.25);
    if (c && Math.abs(Math.hypot(q[0] - c.c[0], q[1] - c.c[1]) - c.r) <= Math.max(0.01, Math.min(c.r * 1e-3, 0.1))) {
      const center = c.c.map(r4);
      if (closed) return { t: 'circle', c: center, r: r4(c.r) };
      const ang = (p) => (Math.atan2(p[1] - center[1], p[0] - center[0]) * 180) / Math.PI;
      const ccw = ((m[0] - a[0]) * (b[1] - m[1]) - (m[1] - a[1]) * (b[0] - m[0])) > 0;
      return { t: 'arc', c: center, r: r4(c.r), a0: r4(ang(ccw ? a : b)), a1: r4(ang(ccw ? b : a)) };
    }
  }
  return poly(at);
}

const poly = (at) => ({ t: 'poly', p: Array.from({ length: 33 }, (_, i) => at(i / 32)) });

/** 零件外框投影到視圖上的範圍 [[x0, x1], [y0, y1]] (稍微放寬) */
function viewLimits({ min, max }, { dir, x }) {
  const unit = (a) => a.map((v) => v / Math.hypot(...a));
  const n = unit(dir);
  const u = unit(x);
  const w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  const tol = 0.5 + Math.hypot(...max.map((v, i) => v - min[i])) * 0.005;
  const corners = Array.from({ length: 8 }, (_, k) => min.map((v, i) => ((k >> i) & 1 ? max[i] : v)));
  return [u, w].map((a) => [Math.min(...corners.map((c) => dot(c, a))) - tol, Math.max(...corners.map((c) => dot(c, a))) + tol]);
}

/**
 * 投影出的一條邊。隱藏線計算偶爾會生出伸到零件外面很遠的線,會把整個視圖撐出圖紙,
 * 超出零件外框的一律不畫。
 */
export function projectedEdge(e, [[x0, x1], [y0, y1]]) {
  const inside = (g) => {
    const { lo, hi } = extent({ visible: [g], hidden: [] });
    return lo[0] >= x0 && hi[0] <= x1 && lo[1] >= y0 && hi[1] <= y1;
  };
  const g = edge2d(e);
  if (inside(g)) return g;
  // 圓弧判斷錯誤時改用實際取樣點
  const sampled = poly((t) => { const p = e.pointAt(t); return [r4(p.x), r4(p.y)]; });
  return inside(sampled) ? sampled : null;
}

const length2d = (g) => (g.t === 'circle' ? g.r : g.p ? g.p.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - g.p[i - 1][0], p[1] - g.p[i - 1][1]) : 0), 0) : g.r);

/** 移除虛線中已被實線 (或其他虛線) 蓋住的直線段 */
export function trimHidden(visible, hidden) {
  const done = visible.filter((g) => g.t === 'line');
  const seen = new Set(visible.map((g) => JSON.stringify(g)));
  const out = [];
  for (const g of hidden) {
    if (g.t !== 'line') {
      const key = JSON.stringify(g);
      if (!seen.has(key)) out.push(g);
      seen.add(key);
      continue;
    }
    const [a, b] = g.p;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const along = (p) => (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1];
    const off = (p) => Math.abs((p[0] - a[0]) * u[1] - (p[1] - a[1]) * u[0]);
    let parts = [[0, len]];
    for (const o of done) {
      if (o.p.some((p) => off(p) > 1e-3)) continue;
      const [lo, hi] = o.p.map(along).sort((m, n) => m - n);
      parts = parts.flatMap(([s, e]) => [[s, Math.min(e, lo)], [Math.max(s, hi), e]]).filter(([s, e]) => e - s > 1e-2);
    }
    for (const [s, e] of parts) {
      const seg = { t: 'line', p: [s, e].map((k) => [r4(a[0] + u[0] * k), r4(a[1] + u[1] * k)]) };
      out.push(seg);
      done.push(seg);
    }
  }
  return out;
}

export function project(shape, name, fast = false) {
  const v = typeof name === 'string' ? VIEWS[name] : name;
  const lines = name !== 'iso' && !v.pictorial;
  return cached(shape, JSON.stringify([v.dir, v.x, lines, fast]), () => {
    if (fast) return fastProject(shape, v, lines);
    const cam = new ProjectionCamera([0, 0, 0], v.dir, v.x);
    const { visible, hidden } = makeProjectedEdges(shape, cam, lines);
    const limits = viewLimits(bbox(shape), v);
    const clean = (edges) => edges.map((e) => projectedEdge(e, limits)).filter((g) => g && length2d(g) > 1e-3);
    const vis = clean(visible);
    return { visible: vis, hidden: trimHidden(vis, clean(hidden)) };
  });
}

/**
 * 剖視圖:切掉靠近觀察者的一半。section = { axis:'y'(前視) | 'x'(右視), at }
 * 階梯剖面另帶 parts = [{ to, at }, …]:橫向座標到 to 為止使用 at 這個剖切位置。
 */
export function sectionView(shape, section, fast = false) {
  const { axis, at, parts } = section;
  return cached(shape, JSON.stringify(['section', axis, at, parts, fast]), () => cutView(shape, section, fast));
}

function cutView(shape, section, fast) {
  const { axis } = section;
  const ai = AXES.indexOf(axis);
  const ui = axis === 'x' ? 1 : 0;
  const box = bbox(shape);
  const parts = section.parts || [{ to: box.max[ui], at: section.at }];
  let from = box.min[ui] - 1;
  const spans = parts.map((p, i) => {
    const span = { from, to: i === parts.length - 1 ? box.max[ui] + 1 : p.to, at: p.at };
    from = span.to;
    if (!(p.at > box.min[ai] + 1e-3 && p.at < box.max[ai] - 1e-3)) throw new Error('剖切位置必須在零件範圍內');
    return span;
  });
  let half = shape;
  for (const s of spans) {
    const lo = box.min.map((v) => v - 1);
    const hi = box.max.map((v) => v + 1);
    lo[ui] = s.from;
    hi[ui] = s.to;
    // 前視的觀察者在 -Y,右視在 +X,上視在 +Z
    if (axis === 'y') hi[ai] = s.at;
    else lo[ai] = s.at;
    half = half.cut(makeBox(lo, hi));
  }
  const view = project(half, { y: 'front', x: 'right', z: 'top' }[axis], fast);
  const [i, j] = { y: [0, 2], x: [1, 2], z: [0, 1] }[axis];
  const flat = (f, at) => {
    const bb = f.boundingBox.bounds;
    // 匯入檔的公差會讓面的邊界框略大
    return Math.abs(bb[0][ai] - at) < 0.01 && Math.abs(bb[1][ai] - at) < 0.01;
  };
  const cut = half.faces
    .filter((f) => f.geomType === 'PLANE' && spans.some((s) => flat(f, s.at)))
    // 每個剖面的邊界線段 (含內孔),供畫剖面線
    .map((f) => f.edges.flatMap((e) => {
      const n = e.geomType === 'LINE' ? 1 : 32;
      const pts = Array.from({ length: n + 1 }, (_, k) => { const p = arr(e.pointAt(k / n)); return [r4(p[i]), r4(p[j])]; });
      return pts.slice(1).map((p, k) => [pts[k], p]);
    }));
  // 依製圖慣例,階梯轉折處不畫線
  const joints = spans.slice(0, -1).map((s) => s.to);
  const visible = view.visible.filter((g) => !(g.t === 'line' && joints.some((u) => g.p.every((p) => Math.abs(p[0] - u) < 1e-3))));
  return { visible, hidden: [], cut };
}

/** 爆炸圖:每個零件沿著離組合中心的方向移開。回傳組合後的形狀與各零件位移 */
export function explode(shape, factor) {
  return cached(shape, `explode ${factor}`, () => spread(shape, factor));
}

function spread(shape, factor) {
  const box = bbox(shape);
  const center = box.min.map((v, i) => (v + box.max[i]) / 2);
  const offsets = [];
  const moved = shape.solids.map((s) => {
    const [min, max] = s.boundingBox.bounds;
    const offset = min.map((v, i) => r4(((v + max[i]) / 2 - center[i]) * factor));
    offsets.push(offset);
    return s.clone().translate(offset);
  });
  return { shape: makeCompound(moved), offsets };
}
