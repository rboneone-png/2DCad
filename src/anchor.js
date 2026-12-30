// 手動尺寸與引線的端點要跟著特徵走:記下它指的是哪個孔、哪條邊,模型改過後重新算座標
import { AXES, VIEW_AXES, extent } from './drawing.js';
import { isOnGeometry } from './snap.js';
import { releaseDims, viewMap } from './viewaxes.js';
import { sectionSide } from './projected.js';

const EPS = 1e-3;
const near = (a, b) => Math.abs(a - b) < EPS;
const holesOf = (features) => features.holes.filter((h) => h.axis && h.id !== undefined);

/** 模型某一軸向上可以被量的座標,依優先順序排列 */
function references(k, { features, bbox }) {
  const holes = holesOf(features);
  const across = holes.filter((h) => AXES.indexOf(h.axis) !== k);
  const hole = (side) => across.map((h) => ({ ref: { t: 'hole', id: h.id, side }, value: h.start[k] + side * h.radius, hole: h }));
  const levels = features.levels?.[AXES[k]] || [];
  const outlines = features.outlines || [];
  return [
    ...hole(0),
    { ref: { t: 'min' }, value: bbox.min[k] },
    { ref: { t: 'max' }, value: bbox.max[k] },
    ...hole(-1), ...hole(1),
    ...holes.filter((h) => AXES.indexOf(h.axis) === k).flatMap((h) => ['start', 'end'].map((at) => ({ ref: { t: 'end', id: h.id, at }, value: h[at][k], hole: h }))),
    ...levels.map((value, i) => ({ ref: { t: 'level', i, n: levels.length }, value })),
    ...outlines.flatMap((o, i) => ['min', 'max'].map((at) => ({ ref: { t: 'outline', i, n: outlines.length, at }, value: o[at][k] }))),
  ];
}

/** 視圖座標 p 指到的東西 */
export function anchorPoint(view, p, snap) {
  const axes = VIEW_AXES[view];
  const distance = (h) => Math.hypot(...axes.map((k, i) => h.start[k] - p[i]));
  // 正對著孔看:圓心或圓周上的點
  for (const h of holesOf(snap.features)) {
    if (axes.includes(AXES.indexOf(h.axis))) continue;
    const d = distance(h);
    if (d < EPS) return { hole: h.id, axis: h.axis, dir: [0, 0] };
    if (near(d, h.radius)) return { hole: h.id, axis: h.axis, dir: axes.map((k, i) => (p[i] - h.start[k]) / h.radius) };
  }
  return {
    coords: axes.map((k, i) => {
      const hits = references(k, snap).filter((r) => near(r.value, p[i]));
      if (!hits.length) return null;
      // 同一座標有好幾個孔時,取最靠近的那個
      const first = hits[0];
      if (first.ref.t !== 'hole' || first.ref.side !== 0) return first.ref;
      return hits.filter((r) => r.ref.t === 'hole' && r.ref.side === 0).sort((a, b) => distance(a.hole) - distance(b.hole))[0].ref;
    }),
  };
}

const sameRef = (a, b) => ['t', 'id', 'side', 'at', 'i', 'n'].every((key) => a[key] === b[key]);

/** 依目前模型重算座標。full = 兩個座標都找得到原本指的東西 */
export function followPoint(view, p, anchor, snap) {
  if (!anchor) return { p, full: false, ok: [false, false] };
  const axes = VIEW_AXES[view];
  if (anchor.hole !== undefined) {
    const h = holesOf(snap.features).find((x) => x.id === anchor.hole && x.axis === anchor.axis);
    return h ? { p: axes.map((k, i) => h.start[k] + anchor.dir[i] * h.radius), full: true, ok: [true, true] } : { p, full: false, ok: [false, false] };
  }
  const found = axes.map((k, i) => anchor.coords[i] && references(k, snap).find((r) => sameRef(r.ref, anchor.coords[i])));
  return { p: found.map((r, i) => (r ? r.value : p[i])), full: found.every(Boolean), ok: found.map(Boolean) };
}

/** 直徑/半徑尺寸:跟著孔的圓心與大小 */
export function anchorCircle(view, c, r, snap) {
  const normal = [0, 1, 2].find((k) => !VIEW_AXES[view].includes(k));
  const h = holesOf(snap.features).find((x) => x.axis === AXES[normal] && near(x.radius, r) && VIEW_AXES[view].every((k, i) => near(x.start[k], c[i])));
  return h ? { hole: h.id, axis: h.axis } : null;
}

export function followCircle(view, c, r, anchor, snap) {
  const h = anchor && holesOf(snap.features).find((x) => x.id === anchor.hole && x.axis === anchor.axis);
  return h ? { c: VIEW_AXES[view].map((k) => h.start[k]), r: h.radius, full: true } : { c, r, full: false };
}

/**
 * 手動尺寸 → 依目前模型更新後的尺寸。舊專案的尺寸還沒記下所指的東西,
 * 端點仍在圖形上時補記 (寫回 m),之後改模型就會跟著走。
 */
export function followManual(m, snap, data, back = (p) => p) {
  const on = (p) => isOnGeometry(data, back(p));
  if (m.c) {
    const c = back(m.c);
    const found = data.curves.some((x) => Math.abs(x.r - m.r) < 1e-3 && Math.hypot(x.c[0] - c[0], x.c[1] - c[1]) < 0.01);
    if (!m.a && found) m.a = anchorCircle(m.view, m.c, m.r, snap);
    const now = followCircle(m.view, m.c, m.r, m.a, snap);
    return { ...m, c: now.c, r: now.r, stale: !now.full && !found };
  }
  if (!m.a1 && on(m.p1) && on(m.p2)) Object.assign(m, { a1: anchorPoint(m.view, m.p1, snap), a2: anchorPoint(m.view, m.p2, snap) });
  const a = followPoint(m.view, m.p1, m.a1, snap);
  const b = followPoint(m.view, m.p2, m.a2, snap);
  const stale = [a, b].some((x) => !x.full && !on(x.p));
  // 由自動尺寸轉來的:尺寸線放在視圖外側
  const outside = m.outside ? { edge: extent(snap.views[m.view]).hi[m.kind === 'h' ? 1 : 0], out: 30 } : {};
  // 使用者放置的尺寸線:跟著第一點移動
  const j = m.kind === 'h' ? 1 : 0;
  const placed = m.gap !== undefined ? { edge: a.p[j] + m.gap, out: 0 } : {};
  return { ...m, ...outside, ...placed, p1: a.p, p2: b.p, stale };
}

/** 引線指向的點也一樣跟著走 */
export function followTip(n, snap, data) {
  const { view, uv } = n.tip;
  if (!n.tip.a && isOnGeometry(data, uv)) n.tip.a = anchorPoint(view, uv, snap);
  const now = followPoint(view, uv, n.tip.a, snap);
  return { ...n, tip: { ...n.tip, uv: now.p }, stale: !now.full && !isOnGeometry(data, now.p) };
}

// 繞軸轉 90 度 (與 kernel.rotate 同方向)
export const TURN = { x: ([x, y, z]) => [x, -z, y], y: ([x, y, z]) => [z, y, -x], z: ([x, y, z]) => [-y, x, z] };

/** 視圖上的點轉向後落在哪個視圖、哪個座標 */
export function turnPoint(view, p, axis) {
  const q = [0, 0, 0];
  VIEW_AXES[view].forEach((k, i) => { q[k] = p[i]; });
  const out = TURN[axis](q);
  const depth = TURN[axis]([0, 1, 2].map((k) => Number(!VIEW_AXES[view].includes(k)))).findIndex(Boolean);
  const to = Object.keys(VIEW_AXES).find((v) => !VIEW_AXES[v].includes(depth));
  return { view: to, p: VIEW_AXES[to].map((k) => out[k] || 0) };
}

/** 自訂剖面轉向:剖切面跟著模型轉,主視圖換成看得到剖切線的那一個 */
export function turnSection(v, extras, axis) {
  const i = AXES.indexOf(v.axis);
  const out = TURN[axis]([0, 1, 2].map((k) => Number(k === i)));
  const j = out.findIndex(Boolean);
  const map = viewMap(v.parent, extras);
  if (!map) return null;
  const parent = turnPoint(map.view, [0, 0], axis).view;
  const to = AXES[j];
  const [sx, sy] = VIEW_AXES[parent].indexOf(j) === 0 ? [1, 0] : [0, 1];
  const aligned = sectionSide({ view: parent, swap: false, s: [1, 1] }, VIEW_AXES, sx, sy)(to);
  return { ...v, parent, axis: to, at: out[j] * v.at || 0, ...(aligned ? { sx, sy, off: 30 } : { sx: 1, sy: 1, off: [90, -60] }) };
}

/**
 * 模型轉向時,手動尺寸、引線、局部放大圈一起轉到對應的視圖;
 * 拖曳過的位置不再適用而清除,輔助視圖 (綁定斜面) 移除。
 */
export function rotateAnnotations(state, axis) {
  // 新增視圖上的尺寸先換到主視圖再一起轉
  // (斜向視圖的實長尺寸留在原視圖,下面連同 3D 點一起轉)
  releaseDims(state, (state.extraViews || []).filter((v) => viewMap(v.id, state.extraViews)).map((v) => v.id));
  // 自訂剖面跟著轉;由剖面再投影的視圖方向已固定,移除
  const extras = state.extraViews || [];
  const sections = new Set(extras.filter((v) => v.kind === 'section').map((v) => v.id));
  state.extraViews = extras.flatMap((v) => {
    if (sections.has(v.parent)) return [];
    if (v.kind !== 'section') return [v];
    delete state.offsets?.[`view:${v.id}`];
    const turned = turnSection(v, extras, axis);
    return turned ? [turned] : [];
  });
  // 拖曳過的位置在別的視圖不適用;公差等設定由 carryAnnotations 對應到轉向後的尺寸
  const settings = (id) => {
    const { drag, ...rest } = state.overrides[id] || {};
    if (Object.keys(rest).length) state.overrides[id] = rest;
    else delete state.overrides[id];
  };
  state.lines = (state.lines || []).map(({ a1, a2, ...l }) => {
    const [s, e] = [l.p1, l.p2].map((p) => turnPoint(l.view, p, axis));
    return { ...l, view: s.view, p1: s.p, p2: e.p };
  });
  state.manual = state.manual.map(({ a, a1, a2, ...m }) => {
    settings(m.id);
    if (m.q) return { ...m, q: m.q.map((p) => TURN[axis](p).map((n) => n || 0)) };
    if (m.c) {
      const c = turnPoint(m.view, m.c, axis);
      if (m.angle === undefined) return { ...m, view: c.view, c: c.p };
      const edge = turnPoint(m.view, [m.c[0] + Math.cos(m.angle), m.c[1] + Math.sin(m.angle)], axis);
      return { ...m, view: c.view, c: c.p, angle: Math.atan2(edge.p[1] - c.p[1], edge.p[0] - c.p[0]) };
    }
    const s = turnPoint(m.view, m.p1, axis);
    const e = turnPoint(m.view, m.p2, axis);
    // 水平尺寸轉成垂直 (或相反)
    const flat = turnPoint(m.view, [m.p1[0] + 1, m.p1[1]], axis).p;
    const swapped = Math.abs(flat[0] - s.p[0]) < EPS;
    const kind = swapped && m.kind !== 'aligned' ? { h: 'v', v: 'h' }[m.kind] : m.kind;
    const out = { ...m, view: s.view, kind, p1: s.p, p2: e.p };
    if (m.gap !== undefined) {
      const at = [...m.p1];
      at[m.kind === 'h' ? 1 : 0] += m.gap;
      const k = kind === 'h' ? 1 : 0;
      out.gap = turnPoint(m.view, at, axis).p[k] - s.p[k];
    }
    return out;
  });
  for (const id of Object.keys(state.overrides)) settings(id);
  state.notes = state.notes.filter((n) => n.type !== 'aux').map((n) => {
    if (n.type === 'detail') {
      const c = turnPoint(n.view, n.c, axis);
      return { ...n, view: c.view, c: c.p };
    }
    if (!n.tip) return n;
    const tip = turnPoint(n.tip.view, n.tip.uv, axis);
    return { ...n, tip: { view: tip.view, uv: tip.p } };
  });
}
