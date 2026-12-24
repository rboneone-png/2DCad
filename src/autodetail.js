// 自動局部放大:紙面上太小的特徵圈起來放大,相關尺寸移到放大圖上 (單位: 紙面 mm)
const FACTORS = [10, 8, 5, 4, 3, 2];
const MAX_VIEWS = 2;

/** 紙面上太小、看不清楚的尺寸;回傳它的大小 (mm) 與位置 (模型座標) */
function small(d, scale) {
  if (d.id.startsWith('m') || d.kind === 'ang' || d.link?.type === 'holepos') return null; // 手動尺寸與定位尺寸不搬
  if (d.kind === 'h' || d.kind === 'v') {
    const i = d.kind === 'h' ? 0 : 1;
    const size = Math.abs(d.p2[i] - d.p1[i]) * scale;
    return size < 5 ? { size, points: [d.p1, d.p2] } : null;
  }
  if (d.kind === 'note') return d.size * scale < 2 ? { size: d.size * scale, points: [d.c] } : null;
  const limit = d.kind === 'r' ? 2.5 : 1.6;
  return d.r * scale < limit ? { size: d.r * scale * 2, points: [d.c] } : null;
}

const centre = (points) => [0, 1].map((i) => (Math.min(...points.map((p) => p[i])) + Math.max(...points.map((p) => p[i]))) / 2);
const reach = (c, points) => Math.max(...points.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1])));

/** 落在放大圈內、要搬到放大圖的尺寸 */
export function movedDims(note, dims, scale) {
  return dims.filter((d) => {
    const s = d.view === note.view && small(d, scale);
    return s && reach(note.c, s.points) <= note.r + 1e-6;
  });
}

/** 把相鄰的小特徵分群,取項目最多的幾群 */
function clusters(dims, scale) {
  const groups = [];
  for (const d of dims) {
    const s = small(d, scale);
    if (!s) continue;
    const fits = (g) => g.view === d.view && reach(centre([...g.points, ...s.points]), [...g.points, ...s.points]) * scale <= 7;
    const group = groups.find(fits);
    if (group) { group.points.push(...s.points); group.size = Math.min(group.size, s.size); group.count++; }
    else if (reach(centre(s.points), s.points) * scale <= 7) groups.push({ view: d.view, points: [...s.points], size: s.size, count: 1 });
  }
  return groups.sort((a, b) => b.count - a.count || a.size - b.size).slice(0, MAX_VIEWS);
}

const hits = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/** 在空白處找放大圖的位置,盡量靠近原處;放不下回傳 null */
function place(R, from, W, H, blocked) {
  const half = R + 16; // 圓外還要放尺寸與名稱
  let best = null;
  for (let x = 11 + half; x <= W - 11 - half; x += 4) {
    for (let y = 11 + half; y <= H - 11 - half; y += 4) {
      const box = [x - half, y - half, x + half, y + half];
      if (blocked.some((b) => hits(box, b))) continue;
      const far = Math.hypot(x - from[0], y - from[1]);
      if (!best || far < best.far) best = { far, p: [x, y], box };
    }
  }
  return best;
}

/**
 * 產生自動局部放大註解。L = 版面, blocked = 已佔用的矩形 [x0,y0,x1,y1],
 * skip(id) 為 true 的不產生 (使用者已刪除或已自行調整)。
 */
export function autoDetails(dims, L, blocked, skip = () => false) {
  const out = [];
  const used = [...blocked];
  for (const g of clusters(dims, L.scale)) {
    const v = L.views[g.view];
    const c = centre(g.points).map((n) => Math.round(n * 1000) / 1000);
    const id = `auto:${g.view}:${c.map((n) => Math.round(n)).join(',')}`;
    if (skip(id)) continue;
    const rp = Math.min(10, Math.max(6, reach(c, g.points) * L.scale + 3)); // 原處圈選半徑
    const want = FACTORS.filter((k) => rp * k <= 30);
    // 讓最小的特徵放大後至少約 7 mm;空間不夠就用小一點的倍率
    const first = [...want].reverse().find((k) => g.size * k >= 7) ?? want[0];
    const from = [v.x + (c[0] - v.lo[0]) * v.scale, v.y + (c[1] - v.lo[1]) * v.scale];
    for (const k of want.filter((f) => f <= first)) {
      const spot = place(rp * k, from, L.W, L.H, used);
      if (!spot) continue;
      used.push(spot.box);
      out.push({ id, type: 'detail', auto: true, view: g.view, c, r: rp / L.scale, k, p: spot.p });
      break;
    }
  }
  return out;
}
