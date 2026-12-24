// 自動決定要不要剖面、剖哪裡
const AXES = ['x', 'y', 'z'];
const EPS = 1e-3;

/** 需要剖面才看得清楚的內部特徵:沉頭孔、盲孔、盲口袋、圓形零件的內孔 */
function internals(features, bbox) {
  const round = (h) => features.bosses.some((b) => b.axis === h.axis
    && [0, 1, 2].every((i) => AXES[i] === h.axis || (Math.abs(b.start[i] - h.start[i]) < EPS && Math.abs(2 * b.radius - (bbox.max[i] - bbox.min[i])) < 1e-2)));
  const holes = features.holes.filter((h) => h.axis).map((h) => ({
    id: h.id, axis: h.axis, at: h.start, half: [h.radius, h.radius, h.radius], need: !h.through || round(h),
  }));
  const pockets = (features.outlines || []).filter((o) => o.blind).map((o) => ({
    axis: o.axis, at: o.min.map((v, i) => (v + o.max[i]) / 2), half: o.min.map((v, i) => (o.max[i] - v) / 2), need: true,
  }));
  return [...holes, ...pockets];
}

/** 回傳 section = { axis, at, parts?, through? };不需要剖面時回傳 null */
export function autoSection(features, bbox) {
  if (features.parts.length > 1) return null; // 組合件不自動剖
  const items = internals(features, bbox);
  if (!items.some((x) => x.need)) return null;
  const inside = (i, v) => v > bbox.min[i] + EPS && v < bbox.max[i] - EPS;
  const weight = (x) => (x.need ? 10 : 1);

  // 直線剖切:找通過最多 (重要) 特徵的平面;同分時依前視、右視、上視
  let best = null;
  for (const axis of ['y', 'x', 'z']) {
    const i = AXES.indexOf(axis);
    const usable = items.filter((x) => x.axis !== axis && inside(i, x.at[i]));
    for (const x of usable) {
      const hit = usable.filter((o) => Math.abs(o.at[i] - x.at[i]) < EPS);
      const score = hit.reduce((s, o) => s + weight(o), 0);
      if (hit.some((o) => o.need) && (!best || score > best.score)) best = { axis, at: x.at[i], hit, score };
    }
  }
  if (!best) return null;
  if (best.axis === 'z') return { axis: 'z', at: best.at };

  // 還有重要特徵不在這個平面上:改用階梯剖面依序通過
  const i = AXES.indexOf(best.axis);
  const u = best.axis === 'y' ? 0 : 1;
  const span = (x) => [x.at[u] - x.half[u], x.at[u] + x.half[u]];
  const chosen = [];
  const free = (x) => chosen.every((c) => span(x)[1] < span(c)[0] - EPS || span(x)[0] > span(c)[1] + EPS);
  // 直線平面上的特徵先佔位 (同軸的只需一個代表)
  for (const x of [...best.hit].sort((a, b) => b.half[u] - a.half[u])) if (free(x)) chosen.push(x);
  const rest = items.filter((x) => x.need && x.axis !== best.axis && inside(i, x.at[i]) && Math.abs(x.at[i] - best.at) >= EPS);
  let stepped = false;
  for (const x of rest.sort((a, b) => b.half[u] - a.half[u])) if (free(x)) { chosen.push(x); stepped = true; }
  if (!stepped) return { axis: best.axis, at: best.at };

  chosen.sort((a, b) => a.at[u] - b.at[u]);
  const parts = chosen.map((x, k) => ({
    at: x.at[i],
    to: k < chosen.length - 1 ? (span(x)[1] + span(chosen[k + 1])[0]) / 2 : bbox.max[u],
  }));
  // 相鄰且位置相同的段落併起來
  const merged = parts.filter((p, k) => k === parts.length - 1 || Math.abs(p.at - parts[k + 1].at) >= EPS);
  return { axis: best.axis, at: best.at, parts: merged, through: chosen.filter((x) => x.id !== undefined).map((x) => x.id) };
}
