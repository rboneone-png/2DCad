// 手動線性尺寸:選線、點到線的量測,以及由放置位置決定水平或垂直
const EPS = 1e-6;
const SNAP_KINDS = ['end', 'int', 'center', 'quad'];

export const isHorizontal = ([a, b]) => Math.abs(a[1] - b[1]) < 1e-3;
export const isVertical = ([a, b]) => Math.abs(a[0] - b[0]) < 1e-3;

/** 點投影到直線上;clamp 時限制在線段內 */
export function foot(p, [a, b], clamp = true) {
  const d = [b[0] - a[0], b[1] - a[1]];
  let t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1);
  if (clamp) t = Math.max(0, Math.min(1, t));
  return { p: [a[0] + d[0] * t, a[1] + d[1] * t], inside: t > -EPS && t < 1 + EPS };
}

/**
 * 指到點還是指到整條線:端點、交點、圓心、四分點優先;中點要很靠近才算;其餘指到直線就是選線。
 * snap 為 findSnap 的結果,lines 為視圖裡的直線段。
 */
export function lineOrPoint(snap, lines, q, tol) {
  if (snap && SNAP_KINDS.includes(snap.type)) return snap;
  if (snap?.type === 'mid' && Math.hypot(snap.p[0] - q[0], snap.p[1] - q[1]) <= tol / 2) return snap;
  let best = null;
  let near = tol;
  for (const line of lines) {
    const { p } = foot(q, line);
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d <= near) { near = d; best = { p, line, type: 'line' }; }
  }
  return best || snap;
}

/** 由點 p 量到一條線 (垂直距離) */
export function toLine(p, line) {
  const kind = isHorizontal(line) ? 'v' : isVertical(line) ? 'h' : 'aligned';
  const to = foot(p, line, kind !== 'aligned');
  return kind === 'aligned' && !to.inside ? null : { p1: p, p2: to.p, kind };
}

/** 兩條平行線的距離;不平行或重合回傳 null */
export function betweenLines(a, b) {
  const da = [a[1][0] - a[0][0], a[1][1] - a[0][1]];
  const db = [b[1][0] - b[0][0], b[1][1] - b[0][1]];
  if (Math.abs(da[0] * db[1] - da[1] * db[0]) > 1e-6 * Math.hypot(...da) * Math.hypot(...db)) return null;
  const mid = [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2];
  const out = toLine(mid, b);
  return out && Math.hypot(out.p2[0] - mid[0], out.p2[1] - mid[1]) > 1e-3 ? out : null;
}

/** 游標在兩點的上下方 → 水平尺寸;左右方 → 垂直尺寸 */
export function directionAt(p1, p2, c) {
  if (Math.abs(p1[0] - p2[0]) < 1e-3) return 'v';
  if (Math.abs(p1[1] - p2[1]) < 1e-3) return 'h';
  const [ox, oy] = [0, 1].map((i) => Math.max(Math.min(p1[i], p2[i]) - c[i], c[i] - Math.max(p1[i], p2[i]), 0));
  if (ox !== oy) return oy > ox ? 'h' : 'v';
  const [rx, ry] = [0, 1].map((i) => Math.abs(c[i] - (p1[i] + p2[i]) / 2) / Math.abs(p1[i] - p2[i]));
  return ry > rx ? 'h' : 'v';
}

/**
 * 依游標位置 c (視圖座標) 完成尺寸。draft = { view, p1, p2, kind? };
 * 水平/垂直記 gap (尺寸線離第一點的距離,視圖座標),斜向記 offset (紙面 mm)。
 */
export function placeDim({ view, p1, p2, kind }, mode, c, scale) {
  const way = kind || (mode === 'aligned' ? 'aligned' : directionAt(p1, p2, c));
  const d = { view, kind: way, p1, p2 };
  if (way === 'aligned') {
    let t = [p2[0] - p1[0], p2[1] - p1[1]];
    const len = Math.hypot(...t) || 1;
    t = t.map((v) => (v / len) * (t[0] < 0 ? -1 : 1));
    return { ...d, offset: ((c[0] - p1[0]) * -t[1] + (c[1] - p1[1]) * t[0]) * scale };
  }
  const j = way === 'h' ? 1 : 0;
  return { ...d, gap: c[j] - p1[j] };
}
