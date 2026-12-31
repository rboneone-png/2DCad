// 由目前狀態畫出圖紙
import { moveDims } from '../hideview.js';
import { sectionLetter } from '../extraviews.js';
import { viewTitle } from '../projected.js';
import { addedDims } from '../added.js';
import { redundant } from '../redundant.js';
import { app } from './state.js';
import { autoDims, toPaper } from '../drawing.js';
import { isOnGeometry, snapData } from '../snap.js';
import { followManual, followTip, anchorPoint, followPoint } from '../anchor.js';
import { at } from '../reflines.js';
import { viewMap, dimToMain, toMain, fromMain } from '../viewaxes.js';
import { followOblique, vertices } from '../oblique.js';
import { pageSheet, pageCount } from '../pages.js';
import { svgEl, primNode } from '../svg.js';
import { gestures, drawOverlay } from './interact.js';
import { $, el } from './dom.js';
import { render } from './render.js';

// ---- 圖面 ----
/** 模型上的點:記下它指的東西 (寫回 holder[key]),模型改過後重新算座標 */
function anchored(holder, key, view, map, p) {
  const main = toMain(map, p);
  if (!holder[key] && isOnGeometry(modelData(view), p)) holder[key] = anchorPoint(map.view, main, app.snap);
  return holder[key] ? fromMain(map, followPoint(map.view, main, holder[key], app.snap).p) : p;
}
/** 參考線的端點若接在模型上,模型改過後一起移動 */
function currentLines() {
  return (app.state.lines || []).flatMap((l) => {
    const map = viewMap(l.view, app.state.extraViews);
    if (!map || !geoOf(l.view)) return [];
    return [{ ...l, p1: anchored(l, 'a1', l.view, map, l.p1), p2: anchored(l, 'a2', l.view, map, l.p2) }];
  });
}
/** 掛在參考線上的尺寸:線上的端點跟著線,另一端跟著模型 */
function followOnLines(m, map) {
  let stale = false;
  const end = (n) => {
    const ref = m[`l${n}`];
    if (!ref) return anchored(m, `a${n}`, m.view, map, m[`p${n}`]);
    const line = app.lines.find((l) => l.id === ref.id);
    if (!line) stale = true;
    return line ? at(line, ref.t) : m[`p${n}`];
  };
  const out = { ...m, p1: end(1), p2: end(2), stale };
  if (m.gap !== undefined) Object.assign(out, { edge: out.p1[m.kind === 'h' ? 1 : 0] + m.gap, out: 0 });
  return out;
}
/** 手動尺寸跟著模型走;新增視圖上的先換到主視圖座標比對,再換回來 */
function follow(m) {
  if (m.q) {
    const view = (app.state.extraViews || []).find((v) => v.id === m.view);
    return view && geoOf(m.view) ? followOblique(m, view, vertices(app.snap, view)) : null;
  }
  const map = viewMap(m.view, app.state.extraViews);
  if (!map || !geoOf(m.view)) return null;
  if (m.l1 || m.l2) return followOnLines(m, map);
  if (map.view === m.view) return followManual(m, app.snap, modelData(m.view));
  const main = dimToMain(map, m);
  const now = followManual(main, app.snap, modelData(m.view), (p) => fromMain(map, p));
  Object.assign(m, main.a && { a: main.a }, main.a1 && { a1: main.a1, a2: main.a2 });
  if (m.c) return { ...m, c: fromMain(map, now.c), r: now.r, stale: now.stale };
  const out = { ...m, p1: fromMain(map, now.p1), p2: fromMain(map, now.p2), stale: now.stale };
  if (m.gap !== undefined) Object.assign(out, { edge: out.p1[m.kind === 'h' ? 1 : 0] + m.gap, out: 0 });
  return out;
}
function currentDims() {
  const auto = autoDims(app.snap, { holeTable: app.state.holeTable, style: app.state.dimStyle });
  // 手動尺寸跟著所指的特徵;找不到原本指的東西、端點又不在圖形上時,以橘色提醒
  app.lines = currentLines();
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
export function modelData(name) {
  const view = geoOf(name);
  if (!snapCache.has(view)) snapCache.set(view, snapData(view));
  return snapCache.get(view);
}
/** 鎖點用:模型圖形加上參考線 */
export function dataOf(name) {
  const data = modelData(name);
  const lines = (app.lines || []).filter((l) => l.view === name);
  if (!lines.length) return data;
  const segments = lines.map((l) => [l.p1, l.p2]);
  const points = lines.flatMap((l) => [{ p: l.p1, type: 'end' }, { p: l.p2, type: 'end' }, { p: at(l, 0.5), type: 'mid' }]);
  return { ...data, points: [...data.points, ...points], segments: [...data.segments, ...segments], lines: [...data.lines, ...segments] };
}
/** 依 id 找註解;自動局部放大在使用者動它之前只存在於圖面上 */
export const findNote = (id) => app.state.notes.find((n) => n.id === id) || app.drawn?.details.find((n) => n.id === id);
/** 修改註解前先把自動產生的那一個存進狀態 */
export function ownNote(s, id) {
  let note = s.notes.find((n) => n.id === id);
  if (!note) s.notes.push(note = structuredClone(findNote(id)));
  return note;
}
/** 頁籤:兩頁以上才顯示 */
function renderPages(total) {
  const bar = $('#pages');
  bar.hidden = total < 2;
  bar.replaceChildren(...Array.from({ length: total }, (_, i) => el('button', {
    textContent: `第 ${i + 1} 頁`,
    className: i + 1 === app.page ? 'active' : '',
    onclick: () => { app.page = i + 1; app.selected = null; render(); },
  })));
}
/** 不含操作圖層的圖紙 (列印用) */
export function plainSvg({ W, H, prims }) {
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}` });
  svg.append(svgEl('rect', { width: W, height: H, class: 'paper' }));
  for (const p of prims) {
    const n = primNode(p, H);
    if (!n) continue;
    n.setAttribute('class', [p.layer, p.note ? 'userText' : '', p.override ? 'override' : '', p.stale ? 'stale' : ''].filter(Boolean).join(' '));
    svg.append(n);
  }
  return svg;
}
export function renderSheet() {
  app.dims = currentDims();
  const extras = app.state.extraViews || [];
  app.dups = redundant(app.dims, app.state.overrides, extras);
  const args = { views: app.snap.views, dims: app.dims, overrides: app.state.overrides, notes: currentNotes(), features: app.snap.features, section: app.snap.section, bom: app.state.bom, names: app.snap.names, bbox: app.snap.bbox, angle: app.state.angle, holeTable: app.state.holeTable, paper: app.state.paper, title: app.state.title, autoDetail: app.state.autoDetail, style: app.state.dimStyle, offsets: app.state.offsets, viewScale: app.state.viewScale, hidden: app.state.hiddenViews, unplaced: app.unplaced, lines: app.lines, dashes: app.state.dashes, extras: (app.snap.extras || []).map((x) => ({ ...x, letter: sectionLetter(extras, x.id), title: viewTitle(x, extras) })) };
  const total = pageCount(app.state);
  app.page = Math.min(app.page || 1, total);
  app.pageArgs = args;
  app.drawn = pageSheet(args, app.state, app.page);
  renderPages(total);
  const { W, H } = app.drawn;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}` });
  svg.append(svgEl('rect', { width: W, height: H, class: 'paper' }));
  for (const p of app.drawn.prims) {
    const cls = [p.layer, app.selected && (p.dim === app.selected || p.note === app.selected) ? 'selected' : '', p.note ? 'userText' : '', p.override ? 'override' : '', p.stale ? 'stale' : '', app.dups.has(p.dim) ? 'dup' : '', p.ref && app.selected === p.ref ? 'selected' : ''].filter(Boolean).join(' ');
    const n = primNode(p, H);
    if (!n) continue;
    n.setAttribute('class', cls);
    if (p.dim) n.dataset.dim = p.dim;
    if (p.note) n.dataset.note = p.note;
    if (p.ref) n.dataset.ref = p.ref;
    // 可拖曳的物件:球標與視圖
    const move = p.balloon ? `bal:${p.balloon}` : p.label ? `label:${p.label}` : p.view ? `view:${p.view}` : null;
    if (move) n.dataset.move = move;
    svg.append(n);
    if ((p.dim || p.note || p.ref || move) && p.type !== 'text' && p.layer !== 'HATCH') {
      const grab = n.cloneNode();
      grab.setAttribute('class', p.balloon ? 'grab balloon' : p.view ? 'grab view' : 'grab');
      svg.append(grab);
    }
  }
  // 選取的參考線:兩端的控制點
  const line = app.lines.find((l) => l.id === app.selected);
  const view = line && app.drawn.views[line.view];
  if (view && !view.off) {
    for (const p of [line.p1, line.p2]) {
      const [x, y] = toPaper(view, p);
      const n = svgEl('circle', { cx: x, cy: H - y, r: 1.2, class: 'handle' });
      n.dataset.ref = line.id;
      svg.append(n);
    }
  }
  svg.append(svgEl('g', { id: 'overlay' }));
  gestures.setPaper(W, H);
  $('#sheet').replaceChildren(svg);
  gestures.apply();
  drawOverlay();
}
