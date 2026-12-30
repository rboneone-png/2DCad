// 參考線:使用者畫在視圖上的線 (視圖座標),尺寸可以掛在上面並改它的長度或位置
const EPS = 1e-3;

export const at = (line, t) => [0, 1].map((i) => line.p1[i] + (line.p2[i] - line.p1[i]) * t);

/** 點 p 落在哪些參考線上;回傳 [{ id, t }],端點吸附成 0 或 1 */
export function refsAt(lines, view, p) {
  return lines.filter((l) => l.view === view).flatMap((l) => {
    const d = [l.p2[0] - l.p1[0], l.p2[1] - l.p1[1]];
    let t = ((p[0] - l.p1[0]) * d[0] + (p[1] - l.p1[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1);
    if (t < -EPS || t > 1 + EPS) return [];
    const q = at(l, t);
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) > EPS) return [];
    if (Math.abs(t) < EPS) t = 0;
    if (Math.abs(t - 1) < EPS) t = 1;
    return [{ id: l.id, t }];
  });
}

/** 新的手動尺寸要掛在哪些參考線上。onModel(p) = 這個點本來就在模型圖形上 */
export function attachDim(lines, dim, onModel = () => false) {
  if (!dim.p1) return dim;
  const [r1, r2] = [dim.p1, dim.p2].map((p) => refsAt(lines, dim.view, p));
  // 兩端在同一條線上:量的就是這條線
  for (const a of r1) {
    const b = r2.find((x) => x.id === a.id && Math.abs(x.t - a.t) > EPS);
    if (b) return { ...dim, l1: a, l2: b };
  }
  const out = { ...dim };
  if (r1[0] && !onModel(dim.p1)) out.l1 = r1[0];
  if (r2[0] && !onModel(dim.p2)) out.l2 = r2[0];
  return out;
}

/** 改端點後不再跟著原本的模型特徵 */
const move = (line, end, delta) => {
  const { [`a${end}`]: _, ...rest } = line;
  return { ...rest, [`p${end}`]: line[`p${end}`].map((v, i) => v + delta[i]) };
};

/**
 * 把尺寸 d (含目前座標) 改成 value,回傳新的 lines。
 * 兩端在同一條線 → 第一點不動、線變長或變短;只有一端在線上 → 整條線平移。
 */
export function setLength(lines, d, value) {
  const span = [d.p2[0] - d.p1[0], d.p2[1] - d.p1[1]];
  let delta;
  if (d.kind === 'aligned') {
    const len = Math.hypot(...span) || 1;
    delta = span.map((v) => v * (value / len - 1));
  } else {
    const i = d.kind === 'h' ? 0 : 1;
    delta = [0, 0];
    delta[i] = (span[i] < 0 ? -value : value) - span[i];
  }
  const same = d.l1 && d.l2 && d.l1.id === d.l2.id;
  const target = d.l2 || d.l1;
  return lines.map((line) => {
    if (line.id !== target?.id) return line;
    if (same) {
      const k = d.l2.t - d.l1.t;
      return move(line, k > 0 ? 2 : 1, delta.map((v) => v / Math.abs(k)));
    }
    const shift = d.l2 ? delta : delta.map((v) => -v);
    return move(move(line, 1, shift), 2, shift);
  });
}

/** 整條線平移 (拖曳);端點不再跟著原本的模型特徵 */
export const shift = (lines, id, delta) => lines.map((l) => (l.id === id ? move(move(l, 1, delta), 2, delta) : l));

/** 只移動一個端點 (end = 1 或 2) 到 p;另一端不動 */
export const stretch = (lines, id, end, p) => lines.map((l) => (l.id === id ? move(l, end, [p[0] - l[`p${end}`][0], p[1] - l[`p${end}`][1]]) : l));

/** 線的角度 (度,水平向右為 0,逆時針) */
export const angleOf = (l) => ((Math.atan2(l.p2[1] - l.p1[1], l.p2[0] - l.p1[0]) * 180) / Math.PI + 360) % 360;

/** 改角度:起點與長度不動 */
export function turnLine(lines, id, degrees) {
  return lines.map((l) => {
    if (l.id !== id) return l;
    const len = Math.hypot(l.p2[0] - l.p1[0], l.p2[1] - l.p1[1]);
    const a = (degrees * Math.PI) / 180;
    const to = [l.p1[0] + len * Math.cos(a), l.p1[1] + len * Math.sin(a)];
    return move(l, 2, [to[0] - l.p2[0], to[1] - l.p2[1]]);
  });
}

/** 整條線改長度:起點不動,沿原方向 */
export function resize(lines, id, value) {
  return lines.map((l) => {
    if (l.id !== id) return l;
    const len = Math.hypot(l.p2[0] - l.p1[0], l.p2[1] - l.p1[1]) || 1;
    return move(l, 2, [0, 1].map((i) => (l.p2[i] - l.p1[i]) * (value / len - 1)));
  });
}
