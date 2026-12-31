// 新增視圖與自訂剖面的自動尺寸。只標還沒標到的尺寸,重複的不畫
import { attach, extent, VIEW_AXES, AXES } from './drawing.js';
import { viewMap, fromMain } from './viewaxes.js';
import { redundant } from './redundant.js';

const LOW = 9;
const STEP = 7;

/** 主視圖的尺寸換算到新增視圖 */
function mirror(d, map, id) {
  const out = { ...d, id: `${id}|${d.id}`, view: id };
  if (d.c) {
    out.c = fromMain(map, d.c);
    if (d.centers) out.centers = d.centers.map((c) => fromMain(map, c));
    if (d.angle !== undefined) {
      const [x, y] = fromMain(map, [Math.cos(d.angle), Math.sin(d.angle)]);
      out.angle = Math.atan2(y, x);
    }
    return out;
  }
  if (map.swap) out.kind = { h: 'v', v: 'h' }[d.kind] || d.kind;
  out.p1 = fromMain(map, d.p1);
  out.p2 = fromMain(map, d.p2);
  const j = out.kind === 'h' ? 1 : 0;
  if (d.edge !== undefined) Object.assign(out, { edge: map.s[j] * d.edge, out: map.s[j] * d.out });
  if (d.mirror) {
    const i = map.swap ? 1 - d.mirror.i : d.mirror.i;
    out.mirror = { i, at: map.s[i] * d.mirror.at };
  }
  return out;
}

/** 某一側的下一個尺寸排在最外層之外 */
function outer(list, kind, sign) {
  const used = list.filter((d) => d.kind === kind && Math.sign(d.out) === sign).map((d) => Math.abs(d.out));
  return sign * (used.length ? Math.max(...used) + STEP : LOW);
}

/** 剖到的孔:直徑,盲孔加深度 */
function cutHoles(x, map, features, e, auto) {
  const list = [];
  const plane = AXES.indexOf(x.axis);
  const seen = new Set();
  for (const h of features.holes) {
    const a = AXES.indexOf(h.axis);
    const i = VIEW_AXES[map.view].indexOf(a);
    if (i < 0 || Math.abs(h.start[plane] - x.at) > 1e-3) continue;
    // 主視圖的孔標註已含直徑和深度
    const face = { x: 'right', y: 'front', z: 'top' }[h.axis];
    if (auto.some((d) => d.c && d.view === face && Math.abs(d.r - h.radius) < 1e-3)) continue;
    const key = [h.axis, h.radius, h.through || h.depth].join();
    if (seen.has(key)) continue;
    seen.add(key);
    const j = 1 - i;
    const across = VIEW_AXES[map.view][j];
    const point = (along, c) => (i === 0 ? [along, c] : [c, along]);
    const add = (id, kind, p1, p2, high, extra) => {
      const k = kind === 'h' ? 1 : 0;
      list.push({ id: `${x.id}|${id}:${h.id}`, view: x.id, kind, p1, p2, edge: high ? e.hi[k] : e.lo[k], out: outer(list, kind, high ? 1 : -1), ...extra });
    };
    const near = h.start[a] >= (e.lo[i] + e.hi[i]) / 2;
    add('cut', j === 0 ? 'h' : 'v', point(h.start[a], h.start[across] - h.radius), point(h.start[a], h.start[across] + h.radius), near, { dia: true });
    if (!h.through) add('dp', i === 0 ? 'h' : 'v', point(h.start[a], h.start[across]), point(h.end[a], h.start[across]), h.start[across] >= (e.lo[j] + e.hi[j]) / 2);
  }
  return list;
}

/** 整體寬高;已經有相同的就不重複 */
function overall(id, geo, list) {
  const e = extent(geo);
  for (const [kind, i] of [['h', 0], ['v', 1]]) {
    const has = list.some((d) => d.kind === kind && !d.dia && Math.abs(Math.abs(d.p2[i] - d.p1[i]) - (e.hi[i] - e.lo[i])) < 1e-3);
    if (has) continue;
    const side = i === 0 ? 'b' : 'l';
    const point = (v) => (i === 0 ? [v, e.lo[1]] : [e.lo[0], v]);
    list.push({ id: `${id}|ov:${kind}`, view: id, kind, p1: attach(geo, point(e.lo[i]), i, side), p2: attach(geo, point(e.hi[i]), i, side), edge: e.lo[1 - i], out: outer(list, kind, -1) });
  }
}

/** 拿掉部分尺寸後,剩下的重新往內靠 */
function restack(list) {
  const used = {};
  return list.map((d) => {
    if (!d.out) return d;
    const sign = Math.sign(d.out);
    const key = `${d.kind}:${sign}`;
    used[key] = (used[key] ?? -1) + 1;
    return { ...d, out: sign * (LOW + STEP * used[key]) };
  });
}

/**
 * 回傳 { dims, drop }:dims 是新增視圖上的自動尺寸;drop 是改由新增視圖表示的主視圖尺寸
 * (主視圖刪掉時,尺寸直接標在對應的新增視圖)。
 */
export function addedDims(extras, auto, { features, extras: views = [] }, hidden = [], assembly = false) {
  const drop = new Set();
  const taken = new Set();
  const moved = []; // 取代刪掉的主視圖
  const rest = [];
  for (const x of extras) {
    const map = viewMap(x.id, extras);
    const geo = views.find((v) => v.id === x.id)?.geo;
    if (!map || !geo) continue;
    const section = x.kind === 'section';
    const primary = !section && hidden.includes(map.view) && !taken.has(map.view);
    const source = auto.filter((d) => d.view === map.view && d.kind !== 'ang' && (!section || /^(lvl|od):/.test(d.id)));
    if (primary) {
      taken.add(map.view);
      for (const d of source) drop.add(d.id);
    }
    const list = source.map((d) => mirror(d, map, x.id));
    const mirrored = list.length;
    if (section && !assembly) list.push(...cutHoles(x, map, features, extent(geo), auto));
    overall(x.id, geo, list);
    // 照主視圖搬過來的尺寸本來就重複,只有取代主視圖時才畫
    if (primary) moved.push(...list);
    else rest.push(...list.slice(mirrored));
  }
  // 剩下的 (整體寬高、剖到的孔) 和已標的尺寸比對,能推得出來的也不標
  const shown = [...auto.filter((d) => !drop.has(d.id)), ...moved];
  const again = redundant([...shown, ...rest], {}, extras);
  return { dims: [...moved, ...restack(rest.filter((d) => !again.has(d.id)))], drop };
}
