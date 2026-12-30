// 刪除視圖:原本標在該視圖的尺寸,改標到其他看得到同一方向的視圖
import { VIEW_AXES, extent, attach, label } from './drawing.js';

export const ORTHO = ['front', 'top', 'right'];
const LINEAR = ['h', 'v', 'aligned'];
const SIDE = ['b', 'l'];

/**
 * 回傳 { dims, unplaced }。unplaced 是其他視圖無法表示的尺寸文字 (例如圓角、倒角),
 * 圖面上以文字列出。尺寸的 id 不變,使用者的公差、文字等設定會跟著走。
 */
export function moveDims(dims, hidden, views) {
  const kept = ORTHO.filter((v) => !hidden.includes(v));
  const stays = dims.filter((d) => !hidden.includes(d.view));
  const moving = [];
  const unplaced = [];
  const note = (d) => unplaced.push(label(d));
  for (const d of dims.filter((x) => hidden.includes(x.view))) {
    let axis;
    let ends;
    const extra = {};
    if (d.kind === 'h' || d.kind === 'v') {
      const i = d.kind === 'h' ? 0 : 1;
      axis = VIEW_AXES[d.view][i];
      ends = [d.p1[i], d.p2[i]];
    } else if (d.kind === 'dia') {
      // 圓在其他視圖看不到,改成跨越直徑的線性尺寸;優先用圓的水平方向
      const i = kept.some((k) => VIEW_AXES[k].includes(VIEW_AXES[d.view][0])) ? 0 : 1;
      axis = VIEW_AXES[d.view][i];
      ends = [d.c[i] - d.r, d.c[i] + d.r];
      extra.dia = true;
    }
    const view = axis !== undefined && kept.find((k) => VIEW_AXES[k].includes(axis));
    if (!view) { note(d); continue; }
    moving.push({ d, view, i: VIEW_AXES[view].indexOf(axis), ends, extra });
  }

  const span = (d) => {
    const i = d.kind === 'h' ? 0 : 1;
    return [d.p1[i], d.p2[i]].sort((a, b) => a - b);
  };
  const seen = new Set(stays.filter((x) => LINEAR.includes(x.kind)).map((x) => [x.view, x.kind, ...span(x).map((v) => v.toFixed(3))].join()));
  const moved = [];
  for (const { d, view, i, ends, extra } of moving) {
    const kind = i === 0 ? 'h' : 'v';
    const range = [...ends].sort((a, b) => a - b);
    const key = [view, kind, ...range.map((v) => v.toFixed(3))].join();
    if (seen.has(key) && !extra.dia) continue; // 已經標過同一段
    seen.add(key);
    const e = extent(views[view]);
    const [p1, p2] = ends.map((v) => attach(views[view], i === 0 ? [v, e.lo[1]] : [e.lo[0], v], i, SIDE[i]));
    const { c, r, centers, angle, mirror, offset, outside, l1, l2, ...rest } = d;
    moved.push({ ...rest, ...extra, view, kind, p1, p2, edge: i === 0 ? e.lo[1] : e.lo[0], out: -1, moved: true });
  }

  // 收到尺寸的那一側整排重排:短的在內側,尺寸線才不會交叉
  const out = [...stays, ...moved];
  for (const key of new Set(moved.map((d) => d.view + d.kind))) {
    const list = out.map((d, n) => ({ d, n })).filter(({ d }) => d.view + d.kind === key && d.out < 0);
    const e = extent(views[list[0].d.view]);
    const k = list[0].d.kind === 'h' ? 0 : 1;
    const room = 0.15 * (e.hi[k] - e.lo[k]);
    const rows = [];
    for (const { d, n } of list.sort((a, b) => (span(a.d)[1] - span(a.d)[0]) - (span(b.d)[1] - span(b.d)[0]))) {
      const [from, to] = span(d);
      let level = 0;
      while ((rows[level] || []).some(([s, t]) => !(from >= t + room || to <= s - room))) level++;
      (rows[level] ||= []).push([from, to]);
      out[n] = { ...d, out: -(9 + 7 * level) };
    }
  }
  return { dims: out, unplaced };
}
