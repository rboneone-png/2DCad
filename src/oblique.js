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

/** 可以點選的模型點:稜線端點與孔的兩端圓心 */
export function vertices({ edges, features }) {
  const found = new Map();
  const put = (q) => found.set(q.map((v) => v.toFixed(3)).join(), q.map(r4));
  const lines = edges?.lines || [];
  for (const g of edges?.edgeGroups || []) {
    for (const i of [g.start, g.start + g.count - 1]) put([lines[i * 3], lines[i * 3 + 1], lines[i * 3 + 2]]);
  }
  for (const h of features?.holes || []) { put(h.start); put(h.end); }
  return [...found.values()];
}

/** 依目前模型更新:找不到原本的點時標成橘色提醒 */
export function followOblique(m, view, points) {
  const found = m.q.every((q) => points.some((p) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-2));
  return { ...m, p1: projectPoint(view, m.q[0]), p2: projectPoint(view, m.q[1]), stale: !found };
}
