// ISO 286 常用配合公差 (單位 µm,尺寸 ≤500 mm)
const LIMITS = [3, 6, 10, 18, 30, 50, 80, 120, 180, 250, 315, 400, 500];
const IT = {
  6: [6, 8, 9, 11, 13, 16, 19, 22, 25, 29, 32, 36, 40],
  7: [10, 12, 15, 18, 21, 25, 30, 35, 40, 46, 52, 57, 63],
  8: [14, 18, 22, 27, 33, 39, 46, 54, 63, 72, 81, 89, 97],
  9: [25, 30, 36, 43, 52, 62, 74, 87, 100, 115, 130, 140, 155],
  11: [60, 75, 90, 110, 130, 160, 190, 220, 250, 290, 320, 360, 400],
};
// 軸的基本偏差:負值類為上偏差 es,正值類為下偏差 ei
const ES = {
  f: [-6, -10, -13, -16, -20, -25, -30, -36, -43, -50, -56, -62, -68],
  g: [-2, -4, -5, -6, -7, -9, -10, -12, -14, -15, -17, -18, -20],
  h: Array(13).fill(0),
};
const EI = {
  k: [0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4, 5],
  m: [2, 4, 6, 7, 8, 9, 11, 13, 15, 17, 20, 21, 23],
  n: [4, 8, 10, 12, 15, 17, 20, 23, 27, 31, 34, 37, 40],
  p: [6, 12, 15, 18, 22, 26, 32, 37, 43, 50, 56, 62, 68],
};
export const FITS = ['H7', 'H8', 'H9', 'H11', 'f7', 'g6', 'h6', 'h7', 'js6', 'k6', 'm6', 'n6', 'p6'];

/** 回傳 [上偏差, 下偏差] (mm);超出範圍回傳 null */
export function deviations(fit, size) {
  const i = LIMITS.findIndex((v) => size <= v + 1e-9);
  const [, letter, grade] = /^(js|[a-zA-Z])(\d+)$/.exec(fit) || [];
  const t = IT[grade]?.[i];
  if (!t || !(size > 0)) return null;
  let pair = null;
  if (letter === 'H') pair = [t, 0];
  else if (letter === 'js') pair = [t / 2, -t / 2];
  else if (ES[letter]) pair = [ES[letter][i], ES[letter][i] - t];
  else if (EI[letter]) pair = [EI[letter][i] + t, EI[letter][i]];
  return pair && pair.map((v) => v / 1000);
}

export function fitText(fit, size) {
  const d = deviations(fit, size);
  if (!d) return fit;
  const sign = (v) => (v > 0 ? `+${Number(v.toFixed(4))}` : String(Number(v.toFixed(4)) || 0));
  return `${fit} (${sign(d[0])}/${sign(d[1])})`;
}
