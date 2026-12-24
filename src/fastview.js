// 快速投影:用三角網格自己算可見/隱藏線。精度較低,但螺紋等複雜曲面只要幾秒 (精確投影可能要幾分鐘)
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const GRID = 128;

const cache = new WeakMap();

/** 網格、特徵邊線與可做輪廓線的三角形邊 (同一個形狀只算一次) */
function meshOf(shape) {
  if (cache.has(shape)) return cache.get(shape);
  const [min, max] = shape.boundingBox.bounds;
  const diag = Math.hypot(...sub(max, min)) || 1;
  const options = { tolerance: diag / 1500, angularTolerance: 0.3 };
  const { vertices, triangles } = shape.mesh(options);
  // 各面的頂點是分開的,依座標併起來才找得到相鄰三角形
  const ids = new Map();
  const points = [];
  const weld = [];
  for (let i = 0; i < vertices.length; i += 3) {
    const p = [vertices[i], vertices[i + 1], vertices[i + 2]];
    const key = p.map((v) => Math.round((v / diag) * 1e5)).join();
    if (!ids.has(key)) { ids.set(key, points.length); points.push(p); }
    weld.push(ids.get(key));
  }
  const tris = [];
  const shared = new Map();
  for (let i = 0; i < triangles.length; i += 3) {
    const t = [weld[triangles[i]], weld[triangles[i + 1]], weld[triangles[i + 2]]];
    const [a, b, c] = t.map((k) => points[k]);
    const normal = unit(cross(sub(b, a), sub(c, a)));
    const index = tris.push({ t, normal }) - 1;
    for (let k = 0; k < 3; k++) {
      const [u, v] = [t[k], t[(k + 1) % 3]].sort((m, n) => m - n);
      const key = `${u},${v}`;
      if (!shared.has(key)) shared.set(key, { u, v, faces: [] });
      shared.get(key).faces.push(index);
    }
  }
  const { lines, edgeGroups } = shape.meshEdges(options);
  const edges = edgeGroups.map(({ start, count }) => {
    const path = [];
    for (let i = start; i < start + count; i += 2) {
      const p = [lines[i * 3], lines[i * 3 + 1], lines[i * 3 + 2]];
      const q = [lines[i * 3 + 3], lines[i * 3 + 4], lines[i * 3 + 5]];
      if (!path.length) path.push(p);
      path.push(q);
    }
    return path;
  });
  const soft = [...shared.values()].filter((e) => e.faces.length === 2 && dot(tris[e.faces[0]].normal, tris[e.faces[1]].normal) > 0.8);
  const mesh = { diag, points, tris, edges, soft };
  cache.set(shape, mesh);
  return mesh;
}

export function fastProject(shape, view, hiddenLines = true) {
  const { diag, points, tris, edges, soft } = meshOf(shape);
  const N = unit(view.dir);
  const X = unit(view.x);
  const Y = cross(N, X);
  const flat = (p) => [dot(p, X), dot(p, Y), dot(p, N)];
  const P = points.map(flat);
  const lo = [0, 1].map((i) => P.reduce((m, p) => Math.min(m, p[i]), Infinity));
  const size = [0, 1].map((i) => (P.reduce((m, p) => Math.max(m, p[i]), -Infinity) - lo[i]) / GRID || 1);
  const cell = (v, i) => Math.max(0, Math.min(GRID - 1, Math.floor((v - lo[i]) / size[i])));

  // 三角形分格,查遮擋時只看同一格
  const bins = Array.from({ length: GRID * GRID }, () => []);
  for (const { t } of tris) {
    const [a, b, c] = t.map((k) => P[k]);
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < (diag * 1e-6) ** 2) continue;
    const tri = { a, b, c, area };
    for (let x = cell(Math.min(a[0], b[0], c[0]), 0); x <= cell(Math.max(a[0], b[0], c[0]), 0); x++) {
      for (let y = cell(Math.min(a[1], b[1], c[1]), 1); y <= cell(Math.max(a[1], b[1], c[1]), 1); y++) bins[y * GRID + x].push(tri);
    }
  }
  const eps = diag * 2e-3;
  const covered = ([x, y, z]) => bins[cell(y, 1) * GRID + cell(x, 0)].some(({ a, b, c, area }) => {
    const v = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area;
    const w = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area;
    return v > 1e-4 && w > 1e-4 && v + w < 1 - 1e-4 && a[2] + v * (b[2] - a[2]) + w * (c[2] - a[2]) > z + eps;
  });

  // 輪廓線:平滑曲面上,一側朝向觀察者、另一側背向
  const facing = tris.map((t) => dot(t.normal, N) > 1e-6);
  const outline = soft.filter((e) => facing[e.faces[0]] !== facing[e.faces[1]]).map((e) => [points[e.u], points[e.v]]);

  const visible = [];
  const hidden = [];
  const seen = new Set();
  const step = diag / 300;
  for (const path of [...edges, ...outline]) {
    let run = null;
    let state = false;
    const flush = () => {
      if (run) (state ? hidden : visible).push(run.length === 2 ? { t: 'line', p: run } : { t: 'poly', p: run });
      run = null;
    };
    const push = (p) => {
      const q = [r4(p[0]), r4(p[1])];
      const [a, b] = run.slice(-2);
      // 同一直線上的點併掉
      if (run.length > 1 && Math.abs((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) < diag * 1e-5 * Math.hypot(q[0] - a[0], q[1] - a[1])) run[run.length - 1] = q;
      else if (Math.hypot(q[0] - b?.[0], q[1] - b?.[1]) !== 0) run.push(q);
    };
    for (let i = 1; i < path.length; i++) {
      const from = flat(path[i - 1]);
      const to = flat(path[i]);
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      if (length < diag * 1e-5) continue;
      const n = Math.ceil(length / step);
      const at = (t) => from.map((v, k) => v + (to[k] - v) * t);
      for (let s = 0; s < n; s++) {
        const mid = at((s + 0.5) / n);
        const behind = covered(mid);
        const key = `${Math.round((mid[0] / diag) * 2000)},${Math.round((mid[1] / diag) * 2000)},${behind}`;
        if (run && behind !== state) flush();
        // 重疊的邊只畫一次
        if (seen.has(key) && !run) continue;
        seen.add(key);
        if (!run) { state = behind; run = [at(s / n).slice(0, 2).map(r4)]; }
        push(at((s + 1) / n));
      }
    }
    flush();
  }
  return { visible: visible.filter((g) => g.p.length > 1), hidden: hiddenLines ? hidden.filter((g) => g.p.length > 1) : [] };
}
