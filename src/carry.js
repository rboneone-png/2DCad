// 改模型後,加在尺寸上的公差/螺紋/文字要跟著原本的特徵走。
// 自動尺寸的編號是依順序給的,改模型後同一編號可能變成另一個尺寸,所以依「量的是什麼」重新對應。
import { autoDims } from './drawing.js';
import { anchorPoint, followPoint, followManual, turnPoint, TURN } from './anchor.js';
import { snapData } from './snap.js';

const EPS = 1e-3;
const TEXT_KEYS = ['tol', 'fit', 'prefix', 'suffix', 'text', 'thread'];
const isLinear = (d) => d.kind === 'h' || d.kind === 'v' || d.kind === 'aligned';
const measured = (d, p1, p2) => (d.kind === 'aligned' ? [Math.hypot(p2[0] - p1[0], p2[1] - p1[1])] : [p1, p2].map((p) => p[d.kind === 'h' ? 0 : 1]).sort((a, b) => a - b));
const same = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < EPS);

/** 舊的線性尺寸在新模型上量的是哪兩點;原本指的特徵不見了回傳 null */
function moved(d, before, after, axis) {
  if (axis) {
    const [a, b] = [d.p1, d.p2].map((p) => turnPoint(d.view, p, axis));
    const flat = turnPoint(d.view, [d.p1[0] + 1, d.p1[1]], axis).p;
    const kind = d.kind !== 'aligned' && Math.abs(flat[0] - a.p[0]) < EPS ? { h: 'v', v: 'h' }[d.kind] : d.kind;
    return { view: a.view, kind, p1: a.p, p2: b.p };
  }
  const ends = [d.p1, d.p2].map((p) => {
    const anchor = anchorPoint(d.view, p, before);
    const now = followPoint(d.view, p, anchor, after);
    const found = d.kind === 'aligned' ? now.full : now.ok[d.kind === 'h' ? 0 : 1];
    return found ? { p: now.p, anchor } : null;
  });
  if (ends.includes(null)) return null;
  return { view: d.view, kind: d.kind, p1: ends[0].p, p2: ends[1].p, a1: ends[0].anchor, a2: ends[1].anchor };
}

// ---- 引線標註:依所含的特徵對應 ----
const spots = (d) => d.link?.points || [d.c];
const size = (d) => d.size ?? d.r;
const family = (d) => `${d.kind}:${d.link?.type || d.id.split(':')[0]}`;

function leaderTargets(d, list, axis) {
  const candidates = list.filter((x) => !isLinear(x) && family(x) === family(d));
  if (d.link?.ids) {
    const shared = candidates.map((x) => ({ x, n: x.link.ids.filter((id) => d.link.ids.includes(id)).length })).filter((c) => c.n);
    const alike = shared.filter((c) => Math.abs(size(c.x) - size(d)) < EPS);
    return (alike.length ? alike : shared.sort((a, b) => b.n - a.n).slice(0, 1)).map((c) => c.x);
  }
  const turned = axis && !d.link?.points ? turnPoint(d.view, d.c, axis) : null;
  const from = turned ? [turned.p] : axis ? d.link.points.map((p) => TURN[axis](p)) : spots(d);
  const distance = (x) => from.reduce((sum, p) => sum + Math.min(...spots(x).map((q) => Math.hypot(...p.map((v, i) => v - q[i])))), 0) / from.length;
  const near = candidates.filter((x) => !turned || x.view === turned.view)
    .map((x) => ({ x, score: distance(x) + Math.abs(size(x) - size(d)) * 1e-3 })).sort((a, b) => a.score - b.score);
  return near.slice(0, 1).map((c) => c.x);
}

/**
 * prev → next 多了一步修改 (before/after 是修改前後的模型),就地更新 next.overrides 與 next.manual。
 * 找不到對應的自動尺寸時 (例如對稱變成不對稱),把有公差的尺寸轉成手動尺寸保留下來。
 */
export function carryAnnotations(prev, next, before, after) {
  const step = next.steps[prev.steps.length];
  if (!step) return;
  const axis = step[0].type === 'rotate' ? step[0].axis : null;
  const options = { holeTable: next.holeTable, style: next.dimStyle };
  const fresh = autoDims(after, options);
  // 先前轉成手動的尺寸,特徵回到原狀時要能變回自動尺寸
  const converted = prev.manual.filter((m) => m.outside).map((m) => followManual({ ...m }, before, snapData(before.views[m.view])));
  const old = [...autoDims(before, options), ...converted].filter((d) => prev.overrides[d.id]);
  if (!old.length) return;
  const ids = new Set(old.map((d) => d.id));
  for (const id of ids) delete next.overrides[id];
  next.manual = next.manual.filter((m) => !ids.has(m.id));

  // 大小沒變的先對應,合併成同一組時以它的設定為準
  const unchanged = (d) => !isLinear(d) && fresh.some((x) => family(x) === family(d) && Math.abs(size(x) - size(d)) < EPS);
  for (const d of [...old].sort((a, b) => Number(unchanged(b)) - Number(unchanged(a)))) {
    const { drag, ...rest } = prev.overrides[d.id];
    const settings = axis || !drag ? rest : { ...rest, drag };
    if (!Object.keys(settings).length) continue;
    const give = (id) => { next.overrides[id] ||= { ...settings }; };
    if (!isLinear(d)) {
      for (const x of leaderTargets(d, fresh, axis)) give(x.id);
      continue;
    }
    const now = moved(d, before, after, axis);
    if (!now) continue;
    const value = measured(now, now.p1, now.p2);
    const matches = fresh.filter((x) => isLinear(x) && x.view === now.view && x.kind === now.kind && same(measured(x, x.p1, x.p2), value));
    const match = matches.find((x) => x.id === d.id) || matches.find((x) => x.link?.type === d.link?.type) || matches[0];
    if (match) give(match.id);
    else if (TEXT_KEYS.some((key) => settings[key])) {
      const id = d.outside ? d.id : `kept-${next.steps.length}-${d.id}`;
      next.manual.push({ id, ...now, outside: true });
      next.overrides[id] = { ...settings };
    }
  }
}
