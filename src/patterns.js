// 孔的排列:圓周均佈 (PCD) 與左右/上下對稱
const EPS = 1e-3;
const same = (a, b) => Math.abs(a - b) < EPS;

/**
 * 找出均佈在同一個圓上的同型孔。cross = 該視圖的兩個座標軸,axes = 所有可當圓心的圓柱特徵。
 * 3 孔、5 孔以上,或十字排列且圓心上有同軸特徵的 4 孔才算 (矩形排列的 4 孔照 X、Y 孔距標)。
 */
export function boltCircles(holes, cross, axes) {
  const groups = new Map();
  for (const h of holes) {
    const key = [h.radius, h.through || h.depth].join();
    groups.set(key, [...(groups.get(key) || []), h]);
  }
  const out = [];
  for (const list of groups.values()) {
    if (list.length < 3) continue;
    const c = cross.map((i) => list.reduce((s, h) => s + h.start[i], 0) / list.length);
    const polar = list.map((h) => {
      const [x, y] = cross.map((i, k) => h.start[i] - c[k]);
      return { r: Math.hypot(x, y), a: (Math.atan2(y, x) * 180) / Math.PI };
    });
    const R = polar[0].r;
    if (R <= list[0].radius || polar.some((p) => Math.abs(p.r - R) > 0.01)) continue;
    const angles = polar.map((p) => p.a).sort((m, n) => m - n);
    const step = 360 / list.length;
    if (angles.some((a, i) => Math.abs((i ? a - angles[i - 1] : a + 360 - angles.at(-1)) - step) > 0.5)) continue;
    const coaxial = axes.some((f) => cross.every((i, k) => Math.abs(f.start[i] - c[k]) < 0.01));
    // 斜 45° 的 4 孔就是正方形孔距 (例如馬達座)
    if (list.length === 4 && (!coaxial || Math.abs((((angles[0] % 90) + 90) % 90) - 45) < 1)) continue;
    out.push({ holes: list, c, R, coaxial });
  }
  return out;
}

/** 第一孔由 +X 逆時針量的角度;有孔落在 0/90/180/270° 時不需要,回傳 null */
export function startAngle({ holes, c, cross: axes }) {
  const angles = holes.map((h) => ((Math.atan2(h.start[axes[1]] - c[1], h.start[axes[0]] - c[0]) * 180) / Math.PI + 360) % 360);
  if (angles.some((a) => Math.abs(a - Math.round(a / 90) * 90) < 0.5)) return null;
  return Math.round(Math.min(...angles) * 100) / 100;
}

/**
 * 沿座標軸 i 是否以 mid 為中心對稱。成立時回傳成對的孔 [{ d, low, high }],否則 null。
 */
export function mirrored(holes, i, mid) {
  if (!holes.length) return null;
  const at = (v) => holes.filter((h) => same(h.start[i], v));
  const sizes = (list) => list.map((h) => h.radius).sort().join();
  const positions = holes.map((h) => h.start[i]).filter((v, k, a) => a.findIndex((w) => same(v, w)) === k);
  if (positions.some((v) => sizes(at(v)) !== sizes(at(2 * mid - v)))) return null;
  const pairs = positions.filter((v) => v < mid - EPS).map((v) => ({ d: 2 * (mid - v), low: at(v), high: at(2 * mid - v) }));
  return pairs.length ? pairs : null;
}
