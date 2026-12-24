// 由目前狀態畫出圖紙
import { app } from './state.js';
import { autoDims, sheet } from '../drawing.js';
import { isOnGeometry, snapData } from '../snap.js';
import { svgEl, primNode } from '../svg.js';
import { gestures, drawOverlay } from './interact.js';
import { $ } from './dom.js';

// ---- 圖面 ----
function currentDims() {
  const auto = autoDims(app.snap, { holeTable: app.state.holeTable, style: app.state.dimStyle });
  // 手動尺寸的端點必須仍落在圖形上,否則以橘色提醒
  const manual = app.state.manual.map((m) => {
    const data = dataOf(m.view);
    const onCircle = (d) => data.curves.some((c) => Math.abs(c.r - d.r) < 1e-3 && Math.hypot(c.c[0] - d.c[0], c.c[1] - d.c[1]) < 0.01);
    return { ...m, stale: m.c ? !onCircle(m) : !(isOnGeometry(data, m.p1) && isOnGeometry(data, m.p2)) };
  });
  return [...auto, ...manual];
}
// 引線指到的點若已不在圖形上 (模型改過),以橘色提醒
function currentNotes() {
  return app.state.notes.map((n) => ({ ...n, stale: Boolean(n.tip) && !isOnGeometry(dataOf(n.tip.view), n.tip.uv) }));
}
const snapCache = new WeakMap();
export function dataOf(name) {
  const view = app.snap.views[name];
  if (!snapCache.has(view)) snapCache.set(view, snapData(view));
  return snapCache.get(view);
}
/** 依 id 找註解;自動局部放大在使用者動它之前只存在於圖面上 */
export const findNote = (id) => app.state.notes.find((n) => n.id === id) || app.drawn?.details.find((n) => n.id === id);
/** 修改註解前先把自動產生的那一個存進狀態 */
export function ownNote(s, id) {
  let note = s.notes.find((n) => n.id === id);
  if (!note) s.notes.push(note = structuredClone(findNote(id)));
  return note;
}
export function renderSheet() {
  app.dims = currentDims();
  app.drawn = sheet({ views: app.snap.views, dims: app.dims, overrides: app.state.overrides, notes: currentNotes(), features: app.snap.features, section: app.snap.section, bom: app.state.bom, names: app.snap.names, bbox: app.snap.bbox, angle: app.state.angle, holeTable: app.state.holeTable, paper: app.state.paper, title: app.state.title, autoDetail: app.state.autoDetail, style: app.state.dimStyle });
  const { W, H } = app.drawn;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}` });
  svg.append(svgEl('rect', { width: W, height: H, class: 'paper' }));
  for (const p of app.drawn.prims) {
    const cls = [p.layer, app.selected && (p.dim === app.selected || p.note === app.selected) ? 'selected' : '', p.note ? 'userText' : '', p.override ? 'override' : '', p.stale ? 'stale' : ''].filter(Boolean).join(' ');
    const n = primNode(p, H);
    if (!n) continue;
    n.setAttribute('class', cls);
    if (p.dim) n.dataset.dim = p.dim;
    if (p.note) n.dataset.note = p.note;
    svg.append(n);
    if ((p.dim || p.note) && (p.type === 'line' || p.type === 'circle')) {
      const grab = n.cloneNode();
      grab.setAttribute('class', 'grab');
      svg.append(grab);
    }
  }
  svg.append(svgEl('g', { id: 'overlay' }));
  gestures.setPaper(W, H);
  $('#sheet').replaceChildren(svg);
  gestures.apply();
  drawOverlay();
}
