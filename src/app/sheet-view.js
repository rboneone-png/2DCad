// 由目前狀態畫出圖紙
import { moveDims } from '../hideview.js';
import { sectionLetter } from '../extraviews.js';
import { viewTitle } from '../projected.js';
import { addedDims } from '../added.js';
import { redundant } from '../redundant.js';
import { app } from './state.js';
import { autoDims, sheet } from '../drawing.js';
import { isOnGeometry, snapData } from '../snap.js';
import { followManual, followTip } from '../anchor.js';
import { viewMap, dimToMain, fromMain } from '../viewaxes.js';
import { svgEl, primNode } from '../svg.js';
import { gestures, drawOverlay } from './interact.js';
import { $ } from './dom.js';

// ---- 圖面 ----
/** 手動尺寸跟著模型走;新增視圖上的先換到主視圖座標比對,再換回來 */
function follow(m) {
  const map = viewMap(m.view, app.state.extraViews);
  if (!map || !geoOf(m.view)) return null;
  if (map.view === m.view) return followManual(m, app.snap, dataOf(m.view));
  const main = dimToMain(map, m);
  const now = followManual(main, app.snap, dataOf(m.view), (p) => fromMain(map, p));
  Object.assign(m, main.a && { a: main.a }, main.a1 && { a1: main.a1, a2: main.a2 });
  if (m.c) return { ...m, c: fromMain(map, now.c), r: now.r, stale: now.stale };
  const out = { ...m, p1: fromMain(map, now.p1), p2: fromMain(map, now.p2), stale: now.stale };
  if (m.gap !== undefined) Object.assign(out, { edge: out.p1[m.kind === 'h' ? 1 : 0] + m.gap, out: 0 });
  return out;
}
function currentDims() {
  const auto = autoDims(app.snap, { holeTable: app.state.holeTable, style: app.state.dimStyle });
  // 手動尺寸跟著所指的特徵;找不到原本指的東西、端點又不在圖形上時,以橘色提醒
  const manual = app.state.manual.map(follow).filter(Boolean);
  // 新增視圖與剖面的自動尺寸
  const style = app.state.dimStyle;
  const extra = style.addDims === false ? { dims: [], drop: new Set() }
    : addedDims(app.state.extraViews || [], auto, app.snap, app.state.hiddenViews || [], style.asm && app.snap.features.parts.length > 1);
  // 刪除的視圖上的尺寸改標到其他視圖
  const out = moveDims([...auto.filter((d) => !extra.drop.has(d.id)), ...extra.dims, ...manual].map((d) => ({ ...d, style: app.state.dimStyle })), app.state.hiddenViews || [], app.snap.views);
  app.unplaced = out.unplaced;
  return out.dims;
}
// 引線指到的點若已不在圖形上 (模型改過),以橘色提醒
function currentNotes() {
  return app.state.notes.map((n) => (n.tip ? followTip(n, app.snap, dataOf(n.tip.view)) : n));
}
const snapCache = new WeakMap();
const geoOf = (name) => app.snap.views[name] || app.snap.extras?.find((x) => x.id === name)?.geo;
export function dataOf(name) {
  const view = geoOf(name);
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
  const extras = app.state.extraViews || [];
  app.dups = redundant(app.dims, app.state.overrides, extras);
  app.drawn = sheet({ views: app.snap.views, dims: app.dims, overrides: app.state.overrides, notes: currentNotes(), features: app.snap.features, section: app.snap.section, bom: app.state.bom, names: app.snap.names, bbox: app.snap.bbox, angle: app.state.angle, holeTable: app.state.holeTable, paper: app.state.paper, title: app.state.title, autoDetail: app.state.autoDetail, style: app.state.dimStyle, offsets: app.state.offsets, viewScale: app.state.viewScale, hidden: app.state.hiddenViews, unplaced: app.unplaced, extras: (app.snap.extras || []).map((x) => ({ ...x, letter: sectionLetter(extras, x.id), title: viewTitle(x, extras) })) });
  const { W, H } = app.drawn;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}` });
  svg.append(svgEl('rect', { width: W, height: H, class: 'paper' }));
  for (const p of app.drawn.prims) {
    const cls = [p.layer, app.selected && (p.dim === app.selected || p.note === app.selected) ? 'selected' : '', p.note ? 'userText' : '', p.override ? 'override' : '', p.stale ? 'stale' : '', app.dups.has(p.dim) ? 'dup' : ''].filter(Boolean).join(' ');
    const n = primNode(p, H);
    if (!n) continue;
    n.setAttribute('class', cls);
    if (p.dim) n.dataset.dim = p.dim;
    if (p.note) n.dataset.note = p.note;
    // 可拖曳的物件:球標與視圖
    const move = p.balloon ? `bal:${p.balloon}` : p.label ? `label:${p.label}` : p.view ? `view:${p.view}` : null;
    if (move) n.dataset.move = move;
    svg.append(n);
    if ((p.dim || p.note || move) && p.type !== 'text' && p.layer !== 'HATCH') {
      const grab = n.cloneNode();
      grab.setAttribute('class', p.balloon ? 'grab balloon' : p.view ? 'grab view' : 'grab');
      svg.append(grab);
    }
  }
  svg.append(svgEl('g', { id: 'overlay' }));
  gestures.setPaper(W, H);
  $('#sheet').replaceChildren(svg);
  gestures.apply();
  drawOverlay();
}
