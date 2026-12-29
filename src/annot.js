// 中心線、螺紋、註解 (引線/粗糙度/幾何公差/基準) 與文字外框計算 (單位: 紙面 mm)
const AXES = ['x', 'y', 'z'];
const VIEW_AXES = { front: [0, 2], top: [0, 1], right: [1, 2] };
const NORMAL = { front: 'y', top: 'z', right: 'x' };

export const THREAD_PITCH = { M2: 0.4, 'M2.5': 0.45, M3: 0.5, M4: 0.7, M5: 0.8, M6: 1, M8: 1.25, M10: 1.5, M12: 1.75, M16: 2, M20: 2.5, M24: 3 };
// 粗牙螺紋的攻牙底孔直徑
export const TAP_DRILL = { M3: 2.5, M4: 3.3, M5: 4.2, M6: 5, M8: 6.8, M10: 8.5, M12: 10.2, M16: 14, M20: 17.5, M24: 21 };
export const GDT_SYMBOLS = { straight: '真直度', flat: '平面度', round: '真圓度', perp: '垂直度', parallel: '平行度', position: '位置度', concentric: '同心度' };

export const textWidth = (s, h) => [...s].reduce((w, c) => w + (c.charCodeAt(0) > 255 && c !== '⌀' ? 1 : 0.62) * h, 0);

/** 文字圖元的外框 [x0, y0, x1, y1] */
export function textBox(p) {
  const w = textWidth(p.text, p.h);
  const lead = p.anchor === 'middle' ? w / 2 : 0;
  const a = ((p.rot || 0) * Math.PI) / 180;
  const u = [Math.cos(a), Math.sin(a)];
  const n = [-u[1], u[0]];
  const pts = [[-lead, 0], [w - lead, 0], [-lead, p.h], [w - lead, p.h]].map(([s, t]) => [p.p[0] + u[0] * s + n[0] * t, p.p[1] + u[1] * s + n[1] * t]);
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export const overlapArea = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/** 孔與圓柱的中心線:沿軸向看畫十字,側面看畫軸線 */
export function centerlines(features, views, toPaper) {
  const out = [];
  const seen = new Set();
  const add = (a, b) => {
    const key = [a, b].flat().map((v) => v.toFixed(2)).join();
    if (!seen.has(key)) { seen.add(key); out.push({ type: 'line', a, b, layer: 'CENTER' }); }
  };
  for (const f of [...features.holes, ...features.bosses]) {
    if (!f.axis) continue;
    for (const [name, [i, j]] of Object.entries(VIEW_AXES)) {
      const v = views[name];
      if (v.off) continue;
      const at = (p) => toPaper(v, [p[i], p[j]]);
      if (NORMAL[name] === f.axis) {
        const [x, y] = at(f.start);
        const k = f.radius * v.scale + 2;
        add([x - k, y], [x + k, y]);
        add([x, y - k], [x, y + k]);
      } else {
        const a = at(f.start);
        const b = at(f.end);
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const u = [((b[0] - a[0]) / len) * 2, ((b[1] - a[1]) / len) * 2];
        add([a[0] - u[0], a[1] - u[1]], [b[0] + u[0], b[1] + u[1]]);
      }
    }
  }
  return out;
}

export const axisIndexOf = (a) => AXES.indexOf(a);

/** 螺紋示意:大徑畫 3/4 圓 */
export function threadArcs(d, v, thread, toPaper, tag) {
  const r = parseFloat(thread.slice(1)) / 2;
  if (!(r > d.r)) return [];
  return (d.centers || [d.c]).map((c) => ({ type: 'arc', c: toPaper(v, c), r: r * v.scale, a0: 90, a1: 360, layer: 'DIM', ...tag }));
}

/** 使用者註解 → 圖元。tip 為已換算的紙面座標 (可為 null) */
export function notePrims(n, p, tip, tag) {
  const out = [];
  const h = n.h || 4;
  const line = (a, b) => out.push({ type: 'line', a, b, layer: 'DIM', ...tag });
  const text = (q, t, anchor = 'start', size = h) => out.push({ type: 'text', p: q, text: t, h: size, anchor, rot: 0, layer: 'TEXT', ...tag });
  const circle = (c, r) => out.push({ type: 'circle', c, r, layer: 'DIM', ...tag });
  const [x, y] = p;
  const arrow = (to, from) => {
    const a = Math.atan2(from[1] - to[1], from[0] - to[0]);
    const q = (d) => [to[0] + Math.cos(a + d) * 2.8, to[1] + Math.sin(a + d) * 2.8];
    out.push({ type: 'tri', pts: [to, q(0.18), q(-0.18)], layer: 'DIM', ...tag });
  };
  const leader = (from) => { if (tip) { line(tip, from); arrow(tip, from); } };
  const rect = (x0, y0, x1, y1) => { line([x0, y0], [x1, y0]); line([x1, y0], [x1, y1]); line([x1, y1], [x0, y1]); line([x0, y1], [x0, y0]); };

  if (n.type === 'rough') {
    // 表面粗糙度符號,尖端在 p
    line([x, y], [x - 2.3, y + 4]);
    line([x, y], [x + 4.6, y + 8]);
    line([x - 2.3, y + 4], [x + 2.3, y + 4]);
    const t = `Ra ${n.text}`;
    line([x + 4.6, y + 8], [x + 5.6 + textWidth(t, 3), y + 8]);
    text([x + 5, y + 8.8], t, 'start', 3);
  } else if (n.type === 'gdt') {
    const s = 7;
    const cells = [s, textWidth(n.tol || '', 3.5) + 3, ...(n.datum ? [textWidth(n.datum, 3.5) + 4] : [])];
    let cx = x;
    for (const w of cells) { rect(cx, y, cx + w, y + s); cx += w; }
    gdtSymbol(n.sym, [x + s / 2, y + s / 2], line, circle);
    text([x + s + cells[1] / 2, y + 1.8], n.tol || '', 'middle', 3.5);
    if (n.datum) text([x + s + cells[1] + cells[2] / 2, y + 1.8], n.datum, 'middle', 3.5);
    if (tip) leader(tip[0] > (x + cx) / 2 ? [cx, y + s / 2] : [x, y + s / 2]);
  } else if (n.type === 'datum') {
    rect(x, y, x + 7, y + 7);
    text([x + 3.5, y + 1.8], n.text, 'middle', 3.5);
    if (tip) {
      line(tip, [x + 3.5, y + 3.5 + (tip[1] > y ? 3.5 : -3.5)]);
      const a = Math.atan2(y + 3.5 - tip[1], x + 3.5 - tip[0]);
      const q = (d, r) => [tip[0] + Math.cos(a + d) * r, tip[1] + Math.sin(a + d) * r];
      out.push({ type: 'tri', pts: [q(Math.PI / 2, 2), q(-Math.PI / 2, 2), q(0, 3)], layer: 'DIM', ...tag });
    }
  } else {
    const lines = String(n.text).split('\n');
    lines.forEach((t, i) => text([x, y - i * h * 1.4], t));
    if (n.type === 'leader' && tip) {
      const w = Math.max(...lines.map((t) => textWidth(t, h)));
      line([x, y - 1.2], [x + w, y - 1.2]);
      leader(tip[0] > x + w / 2 ? [x + w, y - 1.2] : [x, y - 1.2]);
    }
  }
  return out;
}

function gdtSymbol(sym, [x, y], line, circle) {
  if (sym === 'straight') line([x - 2.3, y], [x + 2.3, y]);
  else if (sym === 'flat') {
    const p = [[x - 2.6, y - 1.6], [x + 1.2, y - 1.6], [x + 2.6, y + 1.6], [x - 1.2, y + 1.6]];
    p.forEach((a, i) => line(a, p[(i + 1) % 4]));
  } else if (sym === 'round') circle([x, y], 2.2);
  else if (sym === 'perp') { line([x - 2.3, y - 2.2], [x + 2.3, y - 2.2]); line([x, y - 2.2], [x, y + 2.3]); }
  else if (sym === 'parallel') { line([x - 2.2, y - 2.2], [x, y + 2.2]); line([x + 0.3, y - 2.2], [x + 2.5, y + 2.2]); }
  else if (sym === 'position') { circle([x, y], 1.7); line([x - 2.8, y], [x + 2.8, y]); line([x, y - 2.8], [x, y + 2.8]); }
  else { circle([x, y], 1.2); circle([x, y], 2.4); }
}
