// 車削件 (階梯軸):辨識主軸,讓側視圖能標各段直徑與階面長度
const AXES = ['x', 'y', 'z'];
const EPS = 0.02;
// 主軸在這個視圖裡看得到全長 (與外形總長尺寸同一個視圖)
const SIDE_VIEW = { x: 'front', y: 'top', z: 'front' };

/**
 * 同一軸線上有兩種以上直徑、且最大直徑就是整個外形 → 車削件。
 * 回傳 { axis, view, center (3D 軸線位置), steps: [{ r, from, to }] },否則 null。
 */
export function turned({ bosses, fillets, parts }, bbox) {
  if (parts?.length > 1) return null;
  for (const axis of AXES) {
    const k = AXES.indexOf(axis);
    const cross = [0, 1, 2].filter((i) => i !== k);
    const along = bosses.filter((b) => b.axis === axis);
    if (!along.length) continue;
    // 以最大直徑那一段的軸線為主軸
    const main = along.reduce((a, b) => (b.radius > a.radius ? b : a));
    if (!cross.every((i) => Math.abs(2 * main.radius - (bbox.max[i] - bbox.min[i])) < EPS)) continue;
    const coaxial = (f) => f.axis === axis && cross.every((i) => Math.abs(f.start[i] - main.start[i]) < EPS);
    // 被平面削過的那幾段只剩部分圓柱面,也算一段直徑
    const faces = [...along.filter(coaxial), ...fillets.filter((f) => !f.internal && coaxial(f))];
    const steps = [];
    for (const f of faces.sort((a, b) => b.depth - a.depth)) {
      if (!steps.some((s) => Math.abs(s.r - f.radius) < 1e-3)) steps.push({ r: f.radius, from: f.start[k], to: f.end[k] });
    }
    if (steps.length < 2) continue;
    return { axis, view: SIDE_VIEW[axis], center: main.start, steps: steps.sort((a, b) => a.from - b.from), coaxial };
  }
  return null;
}
