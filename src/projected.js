// 投影視圖:以某個視圖為主視圖,往滑鼠的方向投影出新視圖
import { VIEWS } from './kernel.js';
import { direction, extraTitle, sectionLetter } from './extraviews.js';

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const k = Math.hypot(...v) || 1; return v.map((n) => Math.round((n / k) * 1e9) / 1e9 || 0); };
const add = (...list) => [0, 1, 2].map((i) => list.reduce((s, [v, k]) => s + v[i] * k, 0));
const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

/** 可以當主視圖的觀察方向;立體圖與斜向視圖不行 */
export function parentSpec(name, extras = []) {
  if (['front', 'top', 'right'].includes(name)) return VIEWS[name];
  const v = extras.find((x) => x.id === name);
  if (!v || v.kind === 'custom' || (v.kind === 'proj' && v.sx && v.sy)) return null;
  return direction(v);
}

/** 主視圖往 (sx, sy) 方向 (右、上為 +1) 投影出的觀察方向;斜向得到立體圖 */
export function projectedSpec(parent, sx, sy, angle = 'third') {
  const { dir: d, x } = parent;
  const y = cross(d, x);
  if (sx && sy) return { dir: unit(add([d, 1], [x, sx], [y, sy])), x: unit(add([x, 1], [d, -sx])), pictorial: true };
  // 第三角法:放在哪一側就看哪一側;第一角法相反
  const k = angle === 'first' ? -1 : 1;
  const dir = unit(add([x, sx * k], [y, sy * k]));
  return { dir, x: sy ? x : add([d, -sx * k]).map((n) => n || 0) };
}

const NAMED = [['front', '前視圖'], ['top', '上視圖'], ['right', '右視圖']].map(([k, title]) => ({ title, standard: k, ...VIEWS[k] }))
  .concat([['left', '左視圖'], ['back', '後視圖'], ['bottom', '仰視圖']].map(([kind, title]) => ({ title, ...direction({ kind }) })));

/** 對應到哪個標準視圖;斜向或轉了角度的回傳 null */
export const namedView = (spec) => NAMED.find((n) => same(n.dir, spec.dir) && same(n.x, spec.x)) || null;

export const projectedTitle = (v) => namedView(v)?.title ?? (v.sx && v.sy ? '立體圖' : '投影視圖');

/** 側欄與圖上的視圖名稱 */
export function viewTitle(v, extras = []) {
  if (v.kind === 'section') { const l = sectionLetter(extras, v.id); return `剖面 ${l}-${l}`; }
  return v.kind === 'proj' ? projectedTitle(v) : extraTitle(v);
}

/** 剖面放在主視圖某一側時能不能投影對齊;不能就自由擺放 */
export function sectionSide(map, mainAxes, sx, sy) {
  const own = (i) => mainAxes[map.view][map.swap ? 1 - i : i];
  return (axis) => {
    const view = { y: 'front', x: 'right', z: 'top' }[axis];
    if (sx && !sy) return own(1) === mainAxes[view][1] && map.s[1] > 0;
    if (sy && !sx) return own(0) === mainAxes[view][0] && map.s[0] > 0;
    return false;
  };
}

/**
 * 紙面位置 (左下角)。P = 主視圖, e = 新視圖的範圍, off = 和主視圖的間距;
 * 斜向時 off = [dx, dy] 是兩個視圖中心的距離。非斜向的另一軸和主視圖對齊。
 */
export function placeProjected(P, e, sx, sy, off, s = P.scale) {
  const p = P.scale;
  // 比例不同時改用中心對齊
  const align = (i, size) => (s === p ? (e.lo[i] - P.lo[i]) * s : (P[size] * p - e[size] * s) / 2);
  if (sx && sy) return { x: P.x + (P.w * p) / 2 + off[0] - (e.w * s) / 2, y: P.y + (P.h * p) / 2 + off[1] - (e.h * s) / 2 };
  if (sx) return { x: sx > 0 ? P.x + P.w * p + off : P.x - off - e.w * s, y: P.y + align(1, 'h') };
  return { x: P.x + align(0, 'w'), y: sy > 0 ? P.y + P.h * p + off : P.y - off - e.h * s };
}

/** 和主視圖的最小間距:不壓到主視圖的尺寸和名稱 (斜向不限制) */
export function spaced(view, depth) {
  const { sx, sy, off, parent } = view;
  if (sx && sy) return off;
  const side = sx > 0 ? 'right' : sx < 0 ? 'left' : sy > 0 ? 'top' : 'bottom';
  const dims = depth?.[parent]?.[side] || 0;
  return Math.max(off, sy < 0 ? Math.max(21, dims + 7) + 6 : dims + 6);
}

/** 指標位置 → 投影方向與間距 (新視圖中心跟著指標);指標在主視圖上回傳 null */
export function aim(P, e, [px, py]) {
  const s = P.scale;
  const [x1, y1] = [P.x + P.w * s, P.y + P.h * s];
  const sx = px < P.x ? -1 : px > x1 ? 1 : 0;
  const sy = py < P.y ? -1 : py > y1 ? 1 : 0;
  if (!sx && !sy) return null;
  const gap = (v) => Math.round(Math.max(2, v) * 10) / 10;
  if (sx && sy) return { sx, sy, off: [px - (P.x + x1) / 2, py - (P.y + y1) / 2].map((v) => Math.round(v * 10) / 10) };
  const off = sx > 0 ? px - x1 - (e.w * s) / 2 : sx < 0 ? P.x - px - (e.w * s) / 2 : sy > 0 ? py - y1 - (e.h * s) / 2 : P.y - py - (e.h * s) / 2;
  return { sx, sy, off: gap(off) };
}
