// 重複定義檢查:同一個位置只能由一條尺寸路徑決定 (重複標註或封閉尺寸鏈都算)
import { VIEW_AXES, label } from './drawing.js';
import { viewMap, toMain } from './viewaxes.js';

const fix = (v) => (Math.round(v * 1000) / 1000 + 0).toFixed(3);

/** 回傳 Map(重複的尺寸 id → 和它衝突的尺寸文字)。排在前面的尺寸視為原本的定義 */
export function redundant(dims, overrides = {}, extras = []) {
  const found = new Map();
  const graph = new Map(); // 座標 → [{ to, text }]
  const marks = new Map(); // 圓、斜向尺寸 → 文字
  const path = (from, to) => {
    const queue = [[from, []]];
    const seen = new Set([from]);
    for (const [node, texts] of queue) {
      if (node === to) return texts;
      for (const edge of graph.get(node) || []) {
        if (seen.has(edge.to)) continue;
        seen.add(edge.to);
        queue.push([edge.to, [...texts, edge.text]]);
      }
    }
    return null;
  };
  const link = (a, b, text) => (graph.get(a) || graph.set(a, []).get(a)).push({ to: b, text });
  for (const d of dims) {
    const o = overrides[d.id] || {};
    const map = viewMap(d.view, extras);
    if (d.ref || d.l1 || d.l2 || o.ref || o.deleted || !map || d.kind === 'ang' || d.kind === 'note') continue;
    const text = label(d, o);
    if (d.c) {
      if (d.pitch) continue;
      const centers = (d.centers || [d.c]).map((c) => toMain(map, c).map(fix).join());
      const keys = centers.map((c) => `${d.kind}:${map.view}:${c}:${fix(d.r)}`);
      const same = keys.map((k) => marks.get(k)).find(Boolean);
      if (same) found.set(d.id, [same]);
      else for (const k of keys) marks.set(k, text);
      continue;
    }
    const [p, q] = [d.p1, d.p2].map((v) => toMain(map, v));
    if (d.kind === 'aligned') {
      const key = `a:${map.view}:${[p, q].map((v) => v.map(fix).join()).sort().join(':')}`;
      if (marks.has(key)) found.set(d.id, [marks.get(key)]);
      else marks.set(key, text);
      continue;
    }
    const view = d.kind === 'h' ? 0 : 1;
    const k = map.swap ? 1 - view : view;
    const axis = VIEW_AXES[map.view][k];
    const [a, b] = [p[k], q[k]].map((v) => `${axis}:${fix(v)}`);
    if (a === b) continue;
    const chain = path(a, b);
    if (chain) found.set(d.id, chain);
    else { link(a, b, text); link(b, a, text); }
  }
  return found;
}
