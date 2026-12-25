// 自動鎖點:由投影圖形找出可鎖定的點 (座標單位為模型 mm)
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const rad = (d) => (d * Math.PI) / 180;
const onArc = (g, deg) => g.t === 'circle' || (deg - g.a0 + 720) % 360 <= ((g.a1 - g.a0 + 360) % 360) + 1e-6;
const at = (g, deg) => [g.c[0] + g.r * Math.cos(rad(deg)), g.c[1] + g.r * Math.sin(rad(deg))];

export const SNAP_NAMES = { end: '端點', int: '交點', center: '圓心', mid: '中點', quad: '四分點', on: '線上點' };
// 數字越小越優先
const RANK = { end: 0, int: 0, center: 0, mid: 1, quad: 1 };

function segments(geo) {
  return geo.flatMap((g) => (g.t === 'line' || g.t === 'poly' ? g.p.slice(1).map((p, i) => [g.p[i], p]) : []));
}

function intersection([a, b], [c, d]) {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6 ? [a[0] + r[0] * t, a[1] + r[1] * t] : null;
}

export function snapData(view) {
  const geo = [...view.visible, ...view.hidden];
  const found = new Map();
  const put = (p, type) => {
    const key = `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
    const old = found.get(key);
    if (!old || RANK[type] < RANK[old.type]) found.set(key, { p, type });
  };
  const curves = geo.filter((g) => g.t === 'circle' || g.t === 'arc');
  for (const g of geo) {
    if (g.t === 'line' || g.t === 'poly') {
      put(g.p[0], 'end');
      put(g.p.at(-1), 'end');
      if (g.t === 'line') put([(g.p[0][0] + g.p[1][0]) / 2, (g.p[0][1] + g.p[1][1]) / 2], 'mid');
    } else {
      put(g.c, 'center');
      if (g.t === 'arc') { put(at(g, g.a0), 'end'); put(at(g, g.a1), 'end'); }
      for (const a of [0, 90, 180, 270]) if (onArc(g, a)) put(at(g, a), 'quad');
    }
  }
  const segs = segments(geo);
  // 線段太多時略過交點,避免卡頓
  if (segs.length <= 1500) {
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        const p = intersection(segs[i], segs[j]);
        if (p) put(p, 'int');
      }
    }
  }
  const lines = geo.filter((g) => g.t === 'line').map((g) => [g.p[0], g.p[1]]);
  return { points: [...found.values()], segments: segs, curves, lines };
}

function closestOnSegment(p, [a, b]) {
  const d = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1)));
  return [a[0] + d[0] * t, a[1] + d[1] * t];
}

function nearest(list, p, pointOf) {
  let best = null;
  let d = Infinity;
  for (const item of list) {
    const q = pointOf(item);
    const e = q ? dist(p, q) : Infinity;
    if (e < d) { d = e; best = item; }
  }
  return { best, d };
}

/** 在半徑 tol 內找鎖點:端點/交點/圓心 > 中點/四分點 > 線上任一點 */
export function findSnap(data, p, tol) {
  for (const rank of [0, 1]) {
    const { best, d } = nearest(data.points.filter((s) => RANK[s.type] === rank), p, (s) => s.p);
    if (d <= tol) return best;
  }
  const onCurve = (g) => {
    const deg = (Math.atan2(p[1] - g.c[1], p[0] - g.c[0]) * 180) / Math.PI;
    return onArc(g, deg) ? at(g, deg) : null;
  };
  const points = [...data.segments.map((s) => closestOnSegment(p, s)), ...data.curves.map(onCurve).filter(Boolean)];
  const { best, d } = nearest(points, p, (q) => q);
  return d <= tol ? { p: best, type: 'on' } : null;
}

/** 直徑/半徑用:鎖定最近的圓或圓弧 (點在圓周或圓心附近皆可) */
export function findCurve(data, p, tol) {
  const score = (g) => Math.min(Math.abs(dist(p, g.c) - g.r), dist(p, g.c));
  let best = null;
  for (const g of data.curves) if (score(g) <= tol && (!best || score(g) < score(best))) best = g;
  return best;
}

/** 點是否仍落在圖形上 (用來判斷手動尺寸是否過期) */
export function isOnGeometry(data, p) {
  return findSnap(data, p, 0.01) !== null;
}
