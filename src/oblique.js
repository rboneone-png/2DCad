// 斜向視圖的尺寸:端點記模型上的 3D 點,圖上位置由投影算出,數值是實長
import { direction } from './extraviews.js';
import { viewMap } from './viewaxes.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const r4 = (v) => Math.round(v * 1e4) / 1e4 || 0;

/** 可以量實長的視圖:使用者新增、但量投影長度不準的斜向視圖 */
export const isOblique = (name, extras = []) => extras.some((v) => v.id === name) && !viewMap(name, extras);

/** 模型點在視圖上的座標 (和 kernel.project 相同) */
export function projectPoint(view, q) {
  const { dir, x } = direction(view);
  const len = Math.hypot(...x);
  const up = cross(dir, x);
  const k = Math.hypot(...up);
  return [r4(dot(q, x) / len), r4(dot(q, up) / k)];
}

/** 點是否落在模型稜線上 (稜線是網格折線,容許少許誤差) */
function onEdge(q, { lines = [], edgeGroups = [] }) {
  const at = (i) => [lines[i * 3], lines[i * 3 + 1], lines[i * 3 + 2]];
  return edgeGroups.some((g) => {
    for (let i = g.start; i + 1 < g.start + g.count; i++) {
      const [a, b] = [at(i), at(i + 1)];
      const d = b.map((v, k) => v - a[k]);
      const t = Math.max(0, Math.min(1, dot(q.map((v, k) => v - a[k]), d) / (dot(d, d) || 1)));
      if (Math.hypot(...q.map((v, k) => v - a[k] - d[k] * t)) < 0.15) return true;
    }
    return false;
  });
}

/** 圓柱面 (孔、凸台、圓角) 在這個視圖上的外形輪廓線端點 */
function silhouettes(view, { edges, features }) {
  const { dir } = direction(view);
  const out = [];
  for (const f of [...(features?.holes || []), ...(features?.bosses || []), ...(features?.fillets || [])]) {
    if (!f.start || !f.end || !f.radius) continue;
    const axis = f.end.map((v, i) => v - f.start[i]);
    const n = cross(axis, dir);
    const k = Math.hypot(...n);
    if (k < 1e-6) continue;
    for (const c of [f.start, f.end]) {
      for (const s of [1, -1]) {
        const q = c.map((v, i) => v + (s * f.radius * n[i]) / k);
        if (onEdge(q, edges || {})) out.push(q);
      }
    }
  }
  return out;
}

const cache = new WeakMap(); // 模型 → 視圖方向 → 點

/** 可以點選的模型點:稜線端點、孔的兩端圓心,給定視圖時加上圓柱輪廓端點 */
export function vertices(snap, view = null) {
  if (!cache.has(snap)) cache.set(snap, new Map());
  const key = view ? direction(view).dir.join() : '';
  if (!cache.get(snap).has(key)) cache.get(snap).set(key, collect(snap, view));
  return cache.get(snap).get(key);
}

function collect(snap, view) {
  const { edges, features } = snap;
  const found = new Map();
  const put = (q) => found.set(q.map((v) => v.toFixed(3)).join(), q.map(r4));
  const lines = edges?.lines || [];
  for (const g of edges?.edgeGroups || []) {
    for (const i of [g.start, g.start + g.count - 1]) put([lines[i * 3], lines[i * 3 + 1], lines[i * 3 + 2]]);
  }
  for (const h of features?.holes || []) { put(h.start); put(h.end); }
  if (view) for (const q of silhouettes(view, snap)) put(q);
  return [...found.values()];
}

/** 依目前模型更新:找不到原本的點時標成橘色提醒 */
export function followOblique(m, view, points) {
  const found = m.q.every((q) => points.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-2));
  return { ...m, p1: projectPoint(view, m.q[0]), p2: projectPoint(view, m.q[1]), stale: !found };
}
