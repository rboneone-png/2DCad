// 鎖點、標註、拖曳與手勢
import { extent } from '../drawing.js';
import { parentSpec, projectedSpec, namedView, projectedTitle, placeProjected, aim, spaced, sectionSide } from '../projected.js';
import { call } from './client.js';
import { viewMap } from '../viewaxes.js';
import { VIEW_AXES, AXES } from '../drawing.js';
import { app } from './state.js';
import { findCurve, findSnap, SNAP_NAMES, isOnGeometry } from '../snap.js';
import { num } from '../units.js';
import { dataOf, modelData, renderSheet, findNote, ownNote } from './sheet-view.js';
import { attachDim, shift, stretch } from '../reflines.js';
import { isOblique, vertices, projectPoint } from '../oblique.js';
import { addView } from './add-view.js';
import { $, status, $$ } from './dom.js';
import { toPaper, valueOf, dimPrims } from '../drawing.js';
import { lineOrPoint, toLine, betweenLines, placeDim } from '../place.js';
import { svgEl, primNode } from '../svg.js';
import { commit, history } from './session.js';
import { render } from './render.js';
import { createGestures } from '../gestures.js';

export let mode = null;
let picks = [];
let draft = null; // 兩點 (或線) 已選好,等待放置尺寸線
const linear = () => mode === 'lin' || mode === 'aligned';
// ---- 鎖點 ----
let hoverSnap = null;
/** 可以鎖點的視圖:三視圖;標尺寸時再加上量得到實長的新增視圖 */
function targets() {
  const extras = app.state.extraViews || [];
  const added = NOTE_MODES[mode] ? [] : extras.map((x) => x.id).filter((id) => app.drawn.views[id] && viewMap(id, extras));
  // 斜向視圖只能標兩點實長
  const slanted = linear() ? extras.map((x) => x.id).filter((id) => app.drawn.views[id] && isOblique(id, extras)) : [];
  return ['front', 'top', 'right', ...added, ...slanted];
}
/** 斜向視圖上最近的模型點 */
function snap3d(name, q, tol) {
  const view = app.state.extraViews.find((v) => v.id === name);
  let best = null;
  for (const at of vertices(app.snap)) {
    const p = projectPoint(view, at);
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d <= tol && (!best || d < best.d)) best = { p, at, type: 'end', d };
  }
  return best && { p: best.p, at: best.at, type: best.type };
}
/** 指標位置 → 最近的鎖點 */
function locate(e) {
  const p = gestures.toSvg(e.clientX, e.clientY);
  const paper = [p.x, app.drawn.H - p.y];
  // 鎖定範圍以螢幕像素計,觸控較寬
  const tol = gestures.unit() * (e.pointerType === 'mouse' ? 10 : 22);
  let best = null;
  for (const name of targets()) {
    // 第二點必須與第一點在同一視圖
    if (picks.length && picks[0].view !== name) continue;
    if (draft && draft.view !== name) continue;
    const v = app.drawn.views[name];
    if (v.off) continue;
    const q = [(paper[0] - v.x) / v.scale + v.lo[0], (paper[1] - v.y) / v.scale + v.lo[1]];
    let hit;
    if (mode === 'dia' || mode === 'r') {
      const curve = findCurve(dataOf(name), q, tol / v.scale);
      hit = curve && { curve, p: curve.c, type: 'center' };
    } else if (isOblique(name, app.state.extraViews)) {
      hit = snap3d(name, q, tol / v.scale);
    } else {
      const data = dataOf(name);
      hit = findSnap(data, q, tol / v.scale);
      if (linear()) hit = lineOrPoint(hit, data.lines, q, tol / v.scale);
      // 已選好一條線時,只接受另一條平行線,其他位置都是放置尺寸線
      if (draft && !(hit?.line && draft.line && betweenLines(draft.line, hit.line))) hit = null;
    }
    if (!hit) continue;
    const d = hit.curve ? 0 : Math.hypot(hit.p[0] - q[0], hit.p[1] - q[1]) * v.scale;
    if (!best || d < best.d) best = { ...hit, view: name, d };
  }
  return best;
}
/** 鎖點標記與預覽線,只更新疊圖層 */
export function drawOverlay() {
  const layer = $('#sheet #overlay');
  if (!layer) return;
  layer.replaceChildren();
  if (!mode) return;
  if (mode === 'proj') { drawProjected(layer); return; }
  if (mode === 'sec') { drawCut(layer); return; }
  if (mode === 'line') { drawLine(layer); return; }
  const u = gestures.unit();
  const screen = (view, p) => { const [x, y] = toPaper(app.drawn.views[view], p); return [x, app.drawn.H - y]; };
  const mark = (x, y, type) => {
    const r = 6 * u;
    const shapes = {
      end: () => svgEl('rect', { x: x - r, y: y - r, width: 2 * r, height: 2 * r }),
      mid: () => svgEl('polygon', { points: `${x},${y - r} ${x + r},${y + r} ${x - r},${y + r}` }),
      center: () => svgEl('circle', { cx: x, cy: y, r }),
      quad: () => svgEl('polygon', { points: `${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}` }),
      int: () => svgEl('path', { d: `M ${x - r} ${y - r} L ${x + r} ${y + r} M ${x + r} ${y - r} L ${x - r} ${y + r}` }),
      on: () => svgEl('circle', { cx: x, cy: y, r: r / 2 }),
    };
    const n = shapes[type]();
    n.setAttribute('class', `snap ${type}`);
    n.style.strokeWidth = 1.5 * u;
    layer.append(n);
  };
  if (picks.length) mark(...screen(picks[0].view, picks[0].p), 'end');
  const stroke = (view, [a, b]) => {
    const [x1, y1] = screen(view, a);
    const [x2, y2] = screen(view, b);
    const n = svgEl('line', { x1, y1, x2, y2, class: 'pick' });
    n.style.strokeWidth = 5 * u;
    layer.append(n);
  };
  if (draft?.line) stroke(draft.view, draft.line);
  if (draft && !hoverSnap && cursorAt) {
    const d = placed(cursorAt);
    const j = d.kind === 'h' ? 1 : 0;
    const shown = { ...d, id: 'preview', style: app.state.dimStyle, ...(d.gap !== undefined ? { edge: d.p1[j] + d.gap, out: 0 } : {}) };
    for (const p of dimPrims(shown, app.drawn.views[d.view], {})) {
      const n = primNode(p, app.drawn.H);
      if (!n) continue;
      n.setAttribute('class', `${p.layer} preview`);
      layer.append(n);
    }
  }
  if (!hoverSnap) return;
  if (hoverSnap.line) stroke(hoverSnap.view, hoverSnap.line);
  const [x, y] = screen(hoverSnap.view, hoverSnap.p);
  if (hoverSnap.curve) {
    const c = svgEl('circle', { cx: x, cy: y, r: hoverSnap.curve.r * app.drawn.views[hoverSnap.view].scale, class: 'pick' });
    c.style.strokeWidth = 5 * u;
    layer.append(c);
  }
  if (hoverSnap.line) {
    const [x, y] = screen(hoverSnap.view, hoverSnap.p);
    const label = svgEl('text', { x: x + 10 * u, y: y - 10 * u, 'font-size': 13 * u, class: 'snapName' });
    label.textContent = '線';
    layer.append(label);
    return;
  }
  if (picks.length) {
    const [x1, y1] = screen(picks[0].view, picks[0].p);
    const guide = svgEl('line', { x1, y1, x2: x, y2: y, class: 'guide' });
    guide.style.strokeWidth = u;
    layer.append(guide);
  }
  mark(x, y, hoverSnap.type);
  const label = svgEl('text', { x: x + 10 * u, y: y - 10 * u, 'font-size': 13 * u, class: 'snapName' });
  label.textContent = hoverSnap.curve ? (mode === 'dia' ? '直徑' : '半徑') : SNAP_NAMES[hoverSnap.type];
  layer.append(label);
}
let cursorAt = null; // 放置中的游標位置 (紙面 mm)
// ---- 投影視圖:先點主視圖,移動滑鼠預覽,再點一下確定 ----
let proj = null; // { parent, cache: 方向 → 投影結果, at: 目前指的方向 }
const SIZE = { w: 10, h: 10, lo: [0, 0] };
function viewUnder([x, y]) {
  const extras = app.state.extraViews || [];
  return Object.values(app.drawn.views).find((v) => !v.off && parentSpec(v.name, extras)
    && x >= v.x - 4 && x <= v.x + v.w * v.scale + 4 && y >= v.y - 4 && y <= v.y + v.h * v.scale + 4)?.name;
}
/** 指標目前指的方向;第一次指到時向 CAD 核心要投影 */
function aimed(e) {
  if (!proj.parent) return null;
  const P = app.drawn.views[proj.parent];
  const p = paperPoint(e);
  const first = aim(P, SIZE, p);
  if (!first) return null;
  const spec = projectedSpec(parentSpec(proj.parent, app.state.extraViews), first.sx, first.sy, app.state.angle);
  const key = `${first.sx},${first.sy}`;
  if (!(key in proj.cache)) {
    const mine = proj;
    mine.cache[key] = null;
    call('project', { view: { kind: 'proj', ...spec }, fast: app.state.fast }).then((geo) => {
      mine.cache[key] = geo;
      if (proj === mine) drawOverlay();
    }, (err) => status(err.message, true));
  }
  const geo = proj.cache[key];
  const size = geo ? extent(geo) : SIZE;
  const a = aim(P, size, p);
  return { ...a, off: spaced({ ...a, parent: proj.parent }, app.drawn.depth), spec, geo, size };
}
function drawProjected(layer) {
  const H = app.drawn.H;
  const line = (a, b) => layer.append(svgEl('line', { x1: a[0], y1: H - a[1], x2: b[0], y2: H - b[1], class: 'ghost' }));
  const box = (x, y, w, h) => { line([x, y], [x + w, y]); line([x + w, y], [x + w, y + h]); line([x + w, y + h], [x, y + h]); line([x, y + h], [x, y]); };
  const P = app.drawn.views[proj.parent || proj.over];
  if (P) box(P.x - 2, P.y - 2, P.w * P.scale + 4, P.h * P.scale + 4);
  const a = proj.at;
  if (!proj.parent || !a) return;
  const at = placeProjected(P, a.size, a.sx, a.sy, a.off);
  const v = { ...at, scale: P.scale, lo: a.size.lo };
  if (!a.geo) box(at.x, at.y, a.size.w * P.scale, a.size.h * P.scale);
  for (const g of a.geo?.visible || []) {
    let pts = g.p;
    if (!pts) {
      const sweep = g.t === 'circle' ? 360 : (((g.a1 - g.a0) % 360) + 360) % 360;
      const from = g.t === 'circle' ? 0 : g.a0;
      pts = Array.from({ length: 25 }, (_, i) => { const t = ((from + (sweep * i) / 24) * Math.PI) / 180; return [g.c[0] + g.r * Math.cos(t), g.c[1] + g.r * Math.sin(t)]; });
    }
    const paper = pts.map((q) => toPaper(v, q));
    paper.slice(1).forEach((q, i) => line(paper[i], q));
  }
  const name = svgEl('text', { x: at.x + (a.size.w * P.scale) / 2, y: H - at.y + 6, 'font-size': 4, class: 'snapName', 'text-anchor': 'middle' });
  name.textContent = projectedTitle({ ...a.spec, sx: a.sx, sy: a.sy });
  layer.append(name);
}
async function confirmProjected(e) {
  if (!proj.parent) {
    proj.parent = viewUnder(paperPoint(e)) || null;
    if (proj.parent) $('#hint').textContent = '移到要投影的方向 (斜角為立體圖),點一下確定';
    else status('請點一個正投影視圖當主視圖', true);
    drawOverlay();
    return;
  }
  const a = aimed(e);
  if (!a) return;
  const parent = proj.parent;
  const known = namedView(a.spec);
  if (known?.standard) {
    // 前/上/右本來就在版面上:刪掉的就還原
    if (!app.state.hiddenViews?.includes(known.standard)) { status(`${known.title}已在圖上`, true); return; }
    setMode(null);
    await commit((s) => { s.hiddenViews = s.hiddenViews.filter((v) => v !== known.standard); });
    return;
  }
  setMode(null);
  const view = { id: `x${Date.now().toString(36)}`, kind: 'proj', parent, sx: a.sx, sy: a.sy, off: a.off, ...a.spec };
  await commit((s) => addView(s, view));
}
// ---- 自訂剖面:點兩點畫剖切線 (水平或垂直),再移到要放的位置點一下 ----
let cut = null; // { parent, a: 第一點, plane: {axis, at}, geo, at: 放置預覽, cursor }
const viewPoint = (v, p) => [(p[0] - v.x) / v.scale + v.lo[0], (p[1] - v.y) / v.scale + v.lo[1]];
/** 第一點吸附到圓心、端點等,方便剖過孔中心 */
function cutStart(e) {
  const p = paperPoint(e);
  const parent = viewUnder(p);
  if (!parent) return null;
  const v = app.drawn.views[parent];
  const q = viewPoint(v, p);
  const hit = findSnap(dataOf(parent), q, (gestures.unit() * (e.pointerType === 'mouse' ? 10 : 22)) / v.scale);
  return { parent, a: hit?.p || q };
}
/** 由第一點和指標決定剖切面 */
function cutPlane(e) {
  const v = app.drawn.views[cut.parent];
  const q = viewPoint(v, paperPoint(e));
  const j = Math.abs(q[1] - cut.a[1]) >= Math.abs(q[0] - cut.a[0]) ? 0 : 1; // 上下拉 = 直的剖切線
  const map = viewMap(cut.parent, app.state.extraViews);
  const i = VIEW_AXES[map.view][map.swap ? 1 - j : j];
  return { j, axis: AXES[i], at: Math.round(map.s[j] * cut.a[j] * 1000) / 1000 };
}
function cutPlace(e) {
  const P = app.drawn.views[cut.parent];
  const size = cut.geo ? extent(cut.geo) : SIZE;
  const p = paperPoint(e);
  const a = aim(P, size, p);
  if (!a) return null;
  const map = viewMap(cut.parent, app.state.extraViews);
  if (sectionSide(map, VIEW_AXES, a.sx, a.sy)(cut.plane.axis)) return { ...a, off: spaced({ ...a, parent: cut.parent }, app.drawn.depth), size };
  const off = [p[0] - (P.x + (P.w * P.scale) / 2), p[1] - (P.y + (P.h * P.scale) / 2)].map((n) => Math.round(n * 10) / 10);
  return { sx: 1, sy: 1, off, size };
}
async function confirmCut(e) {
  if (!cut.parent) {
    const start = cutStart(e);
    if (!start) { status('請在前、上、右視圖內點剖切線的起點', true); return; }
    Object.assign(cut, start);
    $('#hint').textContent = '往上下拉 = 直的剖切線,往左右拉 = 橫的剖切線,點一下確定';
    drawOverlay();
    return;
  }
  if (!cut.plane) {
    const plane = cutPlane(e);
    const i = AXES.indexOf(plane.axis);
    const { min, max } = app.snap.bbox;
    if (!(plane.at > min[i] + 1e-3 && plane.at < max[i] - 1e-3)) { status('剖切線要切過零件內部', true); return; }
    cut.plane = plane;
    $('#hint').textContent = '移到剖面要放的位置,點一下確定';
    const mine = cut;
    call('project', { view: { kind: 'section', axis: plane.axis, at: plane.at }, fast: app.state.fast }).then((geo) => {
      mine.geo = geo;
      if (cut === mine) drawOverlay();
    }, (err) => status(err.message, true));
    drawOverlay();
    return;
  }
  const a = cutPlace(e);
  if (!a) return;
  const view = { id: `x${Date.now().toString(36)}`, kind: 'section', parent: cut.parent, axis: cut.plane.axis, at: cut.plane.at, sx: a.sx, sy: a.sy, off: a.off };
  setMode(null);
  await commit((s) => addView(s, view));
}
function drawCut(layer) {
  const H = app.drawn.H;
  const line = (a, b) => layer.append(svgEl('line', { x1: a[0], y1: H - a[1], x2: b[0], y2: H - b[1], class: 'ghost' }));
  const P = app.drawn.views[cut.parent || cut.over];
  if (!P) return;
  const [x1, y1] = [P.x + P.w * P.scale, P.y + P.h * P.scale];
  if (!cut.parent) { for (const [a, b] of [[[P.x, P.y], [x1, P.y]], [[x1, P.y], [x1, y1]], [[x1, y1], [P.x, y1]], [[P.x, y1], [P.x, P.y]]]) line(a, b); return; }
  const plane = cut.plane || cut.next;
  const a = toPaper(P, cut.a);
  if (!plane) { line([a[0] - 3, a[1]], [a[0] + 3, a[1]]); line([a[0], a[1] - 3], [a[0], a[1] + 3]); return; }
  if (plane.j === 0) line([a[0], P.y - 5], [a[0], y1 + 5]);
  else line([P.x - 5, a[1]], [x1 + 5, a[1]]);
  const at = cut.plane && cut.at;
  if (!at) return;
  const pos = placeProjected(P, at.size, at.sx, at.sy, at.off);
  const v = { ...pos, scale: P.scale, lo: at.size.lo };
  const [w, h] = [at.size.w * P.scale, at.size.h * P.scale];
  for (const [c, d] of [[[0, 0], [w, 0]], [[w, 0], [w, h]], [[w, h], [0, h]], [[0, h], [0, 0]]]) line([pos.x + c[0], pos.y + c[1]], [pos.x + d[0], pos.y + d[1]]);
  for (const [s, t] of cut.geo?.cut?.flat() || []) line(toPaper(v, s), toPaper(v, t));
}
// ---- 參考線:點起點,再點終點 ----
let ref = null; // { view, p1, end, snap }
/** 離指標最近的可畫線視圖 (60 mm 內) */
function viewNear([x, y]) {
  const far = (v) => Math.hypot(Math.max(v.x - x, 0, x - v.x - v.w * v.scale), Math.max(v.y - y, 0, y - v.y - v.h * v.scale));
  const near = targets().map((n) => app.drawn.views[n]).filter((v) => v && !v.off).sort((a, b) => far(a) - far(b))[0];
  return near && far(near) <= 60 ? near.name : null;
}
/** 指標 → 線的端點:優先鎖點;終點接近水平或垂直時拉正 */
function refPoint(e) {
  const hit = locate(e);
  if (hit && (!ref.view || hit.view === ref.view)) return { view: hit.view, p: hit.p, snap: hit };
  const paper = paperPoint(e);
  const view = ref.view || viewNear(paper);
  if (!view) return null;
  const p = viewPoint(app.drawn.views[view], paper).map((n) => Math.round(n * 100) / 100);
  if (ref.p1) {
    const [dx, dy] = [p[0] - ref.p1[0], p[1] - ref.p1[1]];
    if (Math.abs(dy) < Math.abs(dx) * 0.07) p[1] = ref.p1[1];
    if (Math.abs(dx) < Math.abs(dy) * 0.07) p[0] = ref.p1[0];
  }
  return { view, p };
}
function confirmLine(e) {
  const at = refPoint(e);
  if (!at) { status('請在視圖上或視圖旁邊點', true); return; }
  if (!ref.p1) {
    Object.assign(ref, { view: at.view, p1: at.p });
    $('#hint').textContent = '點終點 (接近水平或垂直時自動拉正)';
    drawOverlay();
    return;
  }
  if (Math.hypot(at.p[0] - ref.p1[0], at.p[1] - ref.p1[1]) < 1e-3) return;
  const line = { id: `r${Date.now().toString(36)}`, view: ref.view, p1: ref.p1, p2: at.p };
  setMode(null);
  app.selected = line.id;
  commit((s) => { s.lines = [...(s.lines || []), line]; });
}
function drawLine(layer) {
  const u = gestures.unit();
  const screen = (view, p) => { const [x, y] = toPaper(app.drawn.views[view], p); return [x, app.drawn.H - y]; };
  const dot = ([x, y]) => { const c = svgEl('circle', { cx: x, cy: y, r: 4 * u, class: 'snap' }); c.style.strokeWidth = 1.5 * u; layer.append(c); };
  if (ref.p1) dot(screen(ref.view, ref.p1));
  if (!ref.end) return;
  const b = screen(ref.end.view, ref.end.p);
  if (ref.end.snap) dot(b);
  if (!ref.p1) return;
  const a = screen(ref.view, ref.p1);
  layer.append(svgEl('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'ghost' }));
  const label = svgEl('text', { x: b[0] + 10 * u, y: b[1] - 10 * u, 'font-size': 13 * u, class: 'snapName' });
  label.textContent = num(Math.hypot(ref.end.p[0] - ref.p1[0], ref.end.p[1] - ref.p1[1]), app.state.dimStyle);
  layer.append(label);
}
function hover(e) {
  if (mode === 'line') {
    ref.end = e ? refPoint(e) : null;
    drawOverlay();
    return;
  }
  if (mode === 'sec') {
    cut.over = e && !cut.parent ? viewUnder(paperPoint(e)) : null;
    cut.next = e && cut.parent && !cut.plane ? cutPlane(e) : null;
    cut.at = e && cut.plane ? cutPlace(e) : null;
    drawOverlay();
    return;
  }
  if (mode === 'proj') {
    proj.over = e && !proj.parent ? viewUnder(paperPoint(e)) : null;
    proj.at = e ? aimed(e) : null;
    drawOverlay();
    return;
  }
  hoverSnap = mode && e ? locate(e) : null;
  cursorAt = draft && e ? paperPoint(e) : null;
  drawOverlay();
}
/** 游標位置 → 完成的尺寸 */
function placed(paper) {
  const v = app.drawn.views[draft.view];
  const c = [(paper[0] - v.x) / v.scale + v.lo[0], (paper[1] - v.y) / v.scale + v.lo[1]];
  const dim = placeDim(draft, draft.q ? 'aligned' : mode, c, v.scale);
  return draft.q ? { ...dim, q: draft.q } : dim;
}
function startPlacing(next) {
  draft = next;
  picks = [];
  hoverSnap = null;
  cursorAt = null;
  $('#hint').textContent = mode === 'aligned' ? '移動到尺寸線位置,點一下放置' : `${draft.kind ? '移動到尺寸線位置' : '放在上下方=水平、左右方=垂直'},點一下放置${draft.line ? ' (或點另一條平行線量距離)' : ''}`;
  drawOverlay();
}
/** 放置階段的點擊:點到平行線改量線距,否則放下尺寸線 */
function commitPlace(e) {
  const hit = locate(e);
  if (hit) { startPlacing({ view: draft.view, ...betweenLines(draft.line, hit.line) }); return; }
  addManual(placed(paperPoint(e)));
}
function commitPick(hit) {
  if (hit.curve) {
    const c = hit.curve;
    const angle = c.t === 'arc' ? ((c.a0 + ((c.a1 - c.a0 + 360) % 360) / 2) * Math.PI) / 180 : undefined;
    addManual({ view: hit.view, kind: mode, c: c.c, r: c.r, angle });
  } else if (hit.line) pickLine(hit.view, hit.line);
  else pickPoint(hit.view, hit.p, hit.at);
}
function pickLine(view, line) {
  if (!picks.length) { startPlacing({ view, p1: line[0], p2: line[1], line }); return; }
  const d = toLine(picks[0].p, line);
  if (!d || Math.hypot(d.p2[0] - d.p1[0], d.p2[1] - d.p1[1]) < 1e-6) { status('這個點在線上,請改選別的位置', true); drawOverlay(); return; }
  startPlacing({ view, ...d });
}
function pickPoint(view, p, at) {
  picks.push({ view, p, at });
  if (picks.length < 2) { $('#hint').textContent = '再點第二個點,或點一條線'; drawOverlay(); return; }
  const [a, b] = picks;
  if (valueOf({ kind: 'aligned', p1: a.p, p2: b.p }) < 1e-6) { picks = []; status('兩個點重合,請重新選', true); drawOverlay(); return; }
  startPlacing({ view, p1: a.p, p2: b.p, ...(a.at && { q: [a.at, b.at], kind: 'aligned' }) });
}
function addManual(dim) {
  const id = `m${Date.now().toString(36)}`;
  setMode(null);
  app.selected = id;
  // 端點落在參考線上時掛上去,改數值會改參考線
  const linked = attachDim(app.lines || [], dim, (p) => isOnGeometry(modelData(dim.view), p));
  commit((s) => s.manual.push({ id, ...linked }));
}
export function setMode(next) {
  mode = next;
  $('#sheet').classList.toggle('placing', Boolean(mode));
  picks = [];
  draft = null;
  cursorAt = null;
  pendingTip = null;
  hoverSnap = null;
  proj = mode === 'proj' ? { parent: null, cache: {} } : null;
  cut = mode === 'sec' ? {} : null;
  ref = mode === 'line' ? {} : null;
  $$('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('#hint').textContent = !mode ? '' : mode === 'line' ? '在視圖上點參考線的起點' : mode === 'sec' ? '在視圖上點剖切線的起點' : mode === 'proj' ? '點一個視圖當主視圖' : NOTE_MODES[mode] ? (NOTE_MODES[mode].needsTip ? '先點要指向的位置' : '點要放置的位置') : mode === 'dia' || mode === 'r' ? '移到圓或圓弧上放開' : '點一條線,或點第一個點';
  $('#cancelMode').hidden = !mode;
  if (app.snap) renderSheet();
  // 手機上按鈕可能在圖面下方的面板,先捲回圖面
  if (mode && window.matchMedia('(max-width: 800px)').matches) $('#board').scrollIntoView({ block: 'start' });
}
$('#cancelMode').onclick = () => setMode(null);
/** 按住拖一段再放開 = 起點和終點一次完成 (手機上較順手) */
function dragPick(e, confirm, waiting) {
  hover(e);
  return {
    move: hover,
    end: (ev) => {
      if (waiting() && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > (e.pointerType === 'mouse' ? 6 : 12)) confirm(e);
      if (mode) confirm(ev);
    },
    cancel: () => drawOverlay(),
  };
}
/** 按下圖面時決定這次拖曳做什麼;回傳 null 表示平移畫面 */
function startAction(e) {
  if (mode === 'line') return dragPick(e, confirmLine, () => !ref.p1);
  if (mode === 'sec') return dragPick(e, confirmCut, () => !cut.parent);
  if (mode === 'proj') return dragPick(e, confirmProjected, () => !proj.parent);
  if (NOTE_MODES[mode]) return noteAction(e);
  if (mode) {
    hover(e);
    return {
      move: hover,
      end: (ev) => {
        if (draft) { commitPlace(ev); return; }
        const hit = locate(ev);
        hoverSnap = null;
        if (hit) commitPick(hit); else drawOverlay();
      },
      cancel: () => { hoverSnap = null; drawOverlay(); },
    };
  }
  const hit = pickAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? 0 : 14);
  if (!hit) return null;
  if (hit.ref) return dragLine(e, hit.ref);
  if (hit.move) return dragMove(e, hit.move);
  return hit.note ? dragNote(e, hit.note) : dragDim(e, hit.dim);
}
/** 找指標下的尺寸或文字;觸控時手指不準,往周圍多找一圈 */
function pickAt(x, y, slack) {
  const offsets = [[0, 0]];
  for (const r of slack ? [slack / 2, slack] : []) for (let a = 0; a < 8; a++) offsets.push([r * Math.cos((a * Math.PI) / 4), r * Math.sin((a * Math.PI) / 4)]);
  // 視圖只在「圖面」分頁可拖曳,避免平移畫面時誤移
  const views = !$('[data-panel="view"]').hidden;
  let view = null;
  for (const [dx, dy] of offsets) {
    const n = document.elementFromPoint(x + dx, y + dy);
    const data = (n?.classList.contains('grab') ? n.previousSibling : n)?.dataset;
    if (data?.note) return { note: data.note };
    if (data?.dim) return { dim: data.dim };
    if (data?.ref) return { ref: data.ref };
    if (data?.move && !data.move.startsWith('view:')) return { move: data.move };
    if (views && data?.move) view ||= { move: data.move };
  }
  return view;
}
/** 拖曳參考線:抓端點改長度,抓中間整條移動 (端點都會吸附到模型的點);沒移動就是選取 */
function dragLine(e, id) {
  const lines = app.lines;
  const line = lines.find((l) => l.id === id);
  const v = app.drawn.views[line.view];
  const start = paperPoint(e);
  const grip = gestures.unit() * (e.pointerType === 'mouse' ? 10 : 22);
  const far = (n) => Math.hypot(...toPaper(v, line[`p${n}`]).map((c, i) => c - start[i]));
  const end = Math.min(far(1), far(2)) <= grip ? (far(1) <= far(2) ? 1 : 2) : 0;
  let to = null;
  const near = (q, ev) => {
    const hit = findSnap(modelData(line.view), q, (gestures.unit() * (ev.pointerType === 'mouse' ? 8 : 18)) / v.scale);
    return hit && hit.type !== 'on' ? hit.p : null;
  };
  const round = (n) => Math.round(n * 100) / 100;
  /** 端點的新位置:吸附到模型的點,否則接近水平或垂直時拉正 */
  function tip(d, ev) {
    const q = line[`p${end}`].map((c, i) => c + d[i]);
    const hit = near(q, ev);
    if (hit) return hit;
    const other = line[`p${3 - end}`];
    const [dx, dy] = [q[0] - other[0], q[1] - other[1]];
    if (Math.abs(dy) < Math.abs(dx) * 0.07) q[1] = other[1];
    if (Math.abs(dx) < Math.abs(dy) * 0.07) q[0] = other[0];
    return q;
  }
  function moved(d, ev) {
    for (const q of [line.p1, line.p2]) {
      const hit = near([q[0] + d[0], q[1] + d[1]], ev);
      if (hit) return shift(lines, id, [hit[0] - q[0], hit[1] - q[1]]);
    }
    return shift(lines, id, d);
  }
  return {
    move(ev) {
      const p = paperPoint(ev);
      let d = [p[0] - start[0], p[1] - start[1]];
      if (!to && Math.hypot(...d) < 0.8) return;
      d = d.map((n) => round(n / v.scale));
      if (end) {
        const q = tip(d, ev);
        const other = line[`p${3 - end}`];
        const length = Math.hypot(q[0] - other[0], q[1] - other[1]);
        if (length < 0.1) return; // 兩端不能疊在一起
        to = stretch(lines, id, end, q);
        status(`參考線長度 ${num(length, app.state.dimStyle)}`);
      } else to = moved(d, ev);
      const keep = app.state.lines;
      app.state.lines = to.map((l) => ({ ...l }));
      renderSheet();
      app.state.lines = keep;
    },
    end() {
      app.selected = id;
      if (to) commit((s) => { s.lines = to; });
      else render();
    },
    cancel: () => renderSheet(),
  };
}
/** 拖曳球標、視圖名稱或視圖 */
function dragMove(e, key) {
  const ctm = $('#sheet svg').getScreenCTM().inverse();
  const point = (ev) => new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm);
  const start = point(e);
  const before = app.state.offsets[key] || [0, 0];
  let to = null;
  return {
    move(ev) {
      const p = point(ev);
      const d = [p.x - start.x, start.y - p.y];
      if (!to && Math.hypot(...d) < 0.8) return;
      // 投影對齊的視圖只能沿投影方向移動
      const extra = app.state.extraViews?.find((x) => key === `view:${x.id}`);
      const proj2 = extra?.kind === 'proj' || extra?.kind === 'section' ? extra : null;
      const vertical = key === 'view:top' || extra?.kind === 'bottom' || (proj2 && !proj2.sx);
      const horizontal = key === 'view:right' || extra?.kind === 'left' || extra?.kind === 'back' || (proj2 && !proj2.sy);
      to = [before[0] + (vertical ? 0 : d[0]), before[1] + (horizontal ? 0 : d[1])];
      const keep = app.state.offsets;
      app.state.offsets = { ...keep, [key]: to };
      renderSheet();
      app.state.offsets = keep;
    },
    end() {
      if (to) commit((s) => { s.offsets[key] = to; });
      else render();
    },
    cancel() { to = null; render(); },
  };
}
// ---- 註解 ----
// needsTip: 先點指向的位置,再點放置位置
const NOTE_MODES = {
  text: { needsTip: false, make: () => ({ text: '文字', h: 4 }) },
  leader: { needsTip: true, make: () => ({ text: '註解', h: 4 }) },
  rough: { needsTip: false, snaps: true, make: () => ({ text: '3.2', h: 3 }) },
  gdt: { needsTip: true, make: () => ({ sym: 'flat', tol: '0.05', datum: '', h: 3.5 }) },
  datum: { needsTip: true, make: () => ({ text: 'A', h: 3.5 }) },
  detail: { needsTip: true, snaps: false },
};
let pendingTip = null;
function paperPoint(e) {
  const p = gestures.toSvg(e.clientX, e.clientY);
  return [p.x, app.drawn.H - p.y];
}
function noteAction(e) {
  const info = NOTE_MODES[mode];
  const picking = (info.needsTip && !pendingTip) || info.snaps;
  if (picking) hover(e);
  return {
    move: (ev) => { if (picking) hover(ev); },
    end: (ev) => {
      if (mode === 'detail') { const hit = locate(ev); hoverSnap = null; if (hit) addDetail(hit); else drawOverlay(); return; }
      if (info.needsTip && !pendingTip) {
        const hit = locate(ev);
        hoverSnap = null;
        if (hit) { pendingTip = { view: hit.view, uv: hit.p }; $('#hint').textContent = '再點文字要放的位置'; }
        drawOverlay();
        return;
      }
      const hit = info.snaps ? locate(ev) : null;
      const at = hit ? toPaper(app.drawn.views[hit.view], hit.p) : paperPoint(ev);
      addNote(at);
    },
    cancel: () => { hoverSnap = null; drawOverlay(); },
  };
}
async function addDetail(hit) {
  const id = `t${Date.now().toString(36)}`;
  const v = app.drawn.views[hit.view];
  // 預設放在右視圖右邊的空白;不夠寬就放右側中間,之後可拖曳
  const right = app.drawn.views.right;
  const edge = right.x + right.w * right.scale;
  const p = app.drawn.W - 10 - edge >= 70 ? [edge + 36, right.y + 30] : [app.drawn.W - 45, app.drawn.H / 2];
  const note = { id, type: 'detail', view: hit.view, c: hit.p, r: 10 / v.scale, k: 3, p };
  setMode(null);
  app.selected = id;
  await commit((s) => s.notes.push(note));
}
export async function addAux(face) {
  const id = `t${Date.now().toString(36)}`;
  // 預設放在右視圖與立體圖之間的空白,之後可拖曳
  const right = app.drawn.views.right;
  const p = [Math.min(right.x + right.w * right.scale + 45, app.drawn.W - 50), app.drawn.H / 2];
  app.selected = id;
  await commit((s) => s.notes.push({ id, type: 'aux', key: face.key, p, ...(app.page > 1 && { page: app.page }) }));
}
async function addNote(p) {
  const id = `t${Date.now().toString(36)}`;
  const note = { id, type: mode, p, ...NOTE_MODES[mode].make(), ...(pendingTip ? { tip: pendingTip } : {}), ...(app.page > 1 && { page: app.page }) };
  setMode(null);
  app.selected = id;
  await commit((s) => s.notes.push(note));
  $('#noteText')?.select();
}
function dragNote(e, id) {
  const ctm = $('#sheet svg').getScreenCTM().inverse();
  const point = (ev) => new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm);
  const start = point(e);
  const note = findNote(id);
  let to = null;
  app.selected = id;
  return {
    move(ev) {
      const p = point(ev);
      const d = [p.x - start.x, start.y - p.y];
      if (!to && Math.hypot(...d) < 0.8) return;
      to = [note.p[0] + d[0], note.p[1] + d[1]];
      const keep = app.state.notes;
      app.state.notes = [...keep.filter((n) => n.id !== id), { ...note, p: to }];
      renderSheet();
      app.state.notes = keep;
    },
    end() {
      if (to) commit((s) => { ownNote(s, id).p = to; }).then(render);
      else render();
    },
    cancel() { to = null; render(); },
  };
}
/** 拖曳尺寸;尺寸線靠近同方向的其他尺寸線時自動對齊 */
function dragDim(e, id) {
  const ctm = $('#sheet svg').getScreenCTM().inverse();
  const point = (ev) => new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm);
  const start = point(e);
  const before = app.state.overrides[id]?.drag || [0, 0];
  const main = app.drawn.prims.find((p) => p.dim === id && (p.main === 'h' || p.main === 'v'));
  const axis = main?.main === 'h' ? 1 : 0;
  const others = main ? app.drawn.prims.filter((p) => p.dim !== id && p.main === main.main).map((p) => p.a[axis]) : [];
  const tol = gestures.unit() * 8;
  let drag = null;
  app.selected = id;
  const preview = () => {
    const keep = app.state.overrides;
    app.state.overrides = { ...keep, [id]: { ...keep[id], drag } };
    renderSheet();
    app.state.overrides = keep;
  };
  return {
    move(ev) {
      const p = point(ev);
      const d = [p.x - start.x, start.y - p.y];
      if (!drag && Math.hypot(...d) < 0.8) return;
      drag = [before[0] + d[0], before[1] + d[1]];
      if (main) {
        const level = main.a[axis] + d[axis];
        const near = others.filter((o) => Math.abs(o - level) <= tol).sort((a, b) => Math.abs(a - level) - Math.abs(b - level))[0];
        if (near !== undefined) drag[axis] += near - level;
      }
      preview();
    },
    end() {
      if (drag) commit((s) => { s.overrides[id] = { ...s.overrides[id], drag }; });
      else render();
    },
    cancel() { drag = null; render(); },
  };
}
export const gestures = createGestures($('#sheet'), {
  start: startAction,
  hover,
  undo: () => history(app.undo, app.redo),
  redo: () => history(app.redo, app.undo),
  blankTap: () => { if (app.selected) { app.selected = null; render(); } },
});
