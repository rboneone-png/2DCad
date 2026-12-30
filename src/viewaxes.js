// 新增視圖的座標和模型軸向的關係:和主視圖只差左右/上下顛倒或橫直對調時,尺寸可以互相換算
import { direction } from './extraviews.js';

const MAIN = { front: [0, 2], top: [0, 1], right: [1, 2] };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** 向量是否沿著某個軸;回傳 [軸, 正負] */
const along = (v) => {
  const i = v.findIndex((n) => Math.abs(Math.abs(n) - 1) < 1e-6);
  return i < 0 ? null : [i, Math.sign(v[i])];
};

/**
 * { view: 對應的主視圖, swap: 橫直是否對調, s: 視圖兩軸的正負 }。
 * 斜向視圖 (量出來不是實長) 與立體圖回傳 null。
 */
export function viewMap(name, extras = []) {
  if (MAIN[name]) return { view: name, swap: false, s: [1, 1] };
  const v = extras.find((e) => e.id === name);
  if (!v) return null;
  const { dir, x, pictorial } = direction(v);
  const [u, w] = [along(x), along(cross(dir, x))];
  if (pictorial || !u || !w) return null;
  const view = Object.keys(MAIN).find((k) => MAIN[k].includes(u[0]) && MAIN[k].includes(w[0]));
  return { view, swap: u[0] > w[0], s: [u[1], w[1]] };
}

export const toMain = ({ swap, s }, p) => (swap ? [s[1] * p[1], s[0] * p[0]] : [s[0] * p[0], s[1] * p[1]]);
export const fromMain = ({ swap, s }, q) => (swap ? [s[0] * q[1], s[1] * q[0]] : [s[0] * q[0], s[1] * q[1]]);

const flip = (kind) => ({ h: 'v', v: 'h' }[kind] || kind);

/** 斜向尺寸線的法線方向 (和 place.placeDim 相同) */
function normal(a, b) {
  const t = [b[0] - a[0], b[1] - a[1]];
  const k = (Math.hypot(...t) || 1) * (t[0] < 0 ? -1 : 1);
  return [-t[1] / k, t[0] / k];
}

/** 尺寸換到主視圖的座標 */
export function dimToMain(map, d) {
  const out = { ...d, view: map.view };
  if (d.c) {
    out.c = toMain(map, d.c);
    if (d.angle !== undefined) {
      const [x, y] = toMain(map, [Math.cos(d.angle), Math.sin(d.angle)]);
      out.angle = Math.atan2(y, x);
    }
    return out;
  }
  if (map.swap) out.kind = flip(d.kind);
  out.p1 = toMain(map, d.p1);
  out.p2 = toMain(map, d.p2);
  if (d.gap !== undefined) out.gap = map.s[d.kind === 'h' ? 1 : 0] * d.gap;
  // 斜向尺寸:尺寸線 (紙面 mm,在法線方向) 要跟著留在同一側
  if (d.offset !== undefined) {
    const [nx, ny] = normal(d.p1, d.p2);
    const [x, y] = toMain(map, [nx * d.offset, ny * d.offset]);
    const n = normal(out.p1, out.p2);
    out.offset = x * n[0] + y * n[1];
  }
  return out;
}

/** 視圖刪除或模型轉向時,上面的手動尺寸改標到對應的主視圖 */
export function releaseDims(state, ids) {
  const gone = new Set(ids);
  state.lines = (state.lines || []).map((l) => {
    const map = gone.has(l.view) && viewMap(l.view, state.extraViews);
    return map ? { ...l, view: map.view, p1: toMain(map, l.p1), p2: toMain(map, l.p2) } : l;
  });
  // 斜向視圖的實長尺寸沒有其他視圖可放,跟著視圖刪除
  state.manual = state.manual.filter((m) => !(m.q && gone.has(m.view) && !viewMap(m.view, state.extraViews))).map((m) => {
    if (!gone.has(m.view)) return m;
    const map = viewMap(m.view, state.extraViews);
    if (!map) return m;
    if (state.overrides[m.id]) delete state.overrides[m.id].drag;
    return dimToMain(map, m);
  });
}
