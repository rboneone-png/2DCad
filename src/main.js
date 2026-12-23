import { autoDims, sheet, label, valueOf, fmt, toPaper, VIEW_AXES, AXES } from './drawing.js';
import { toDxf } from './dxf.js';
import { createViewer } from './view3d.js';
import { THREAD_PITCH, GDT_SYMBOLS } from './annot.js';
import { detailLetter, auxLetter } from './views.js';
import { makePdf } from './pdf.js';
import { FITS } from './fits.js';
import { primNode, svgEl, svgFile } from './svg.js';
import { zip } from './zip.js';
import { snapData, findSnap, findCurve, isOnGeometry, SNAP_NAMES } from './snap.js';
import { createGestures } from './gestures.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const pending = new Map();
let seq = 0;
const call = (cmd, args) => new Promise((resolve, reject) => {
  pending.set(++seq, { resolve, reject });
  worker.postMessage({ id: seq, cmd, ...args });
});
worker.onmessage = ({ data }) => {
  if (data.progress !== undefined) { showProgress(data.progress); return; }
  const p = pending.get(data.id);
  pending.delete(data.id);
  if (data.error) p.reject(new Error(data.error));
  else p.resolve(data.result);
};
function showProgress(percent) {
  $('#progress').hidden = percent >= 100;
  $('#progress').value = percent;
  const text = $('#status').textContent;
  // 只在等待核心時顯示百分比,不蓋掉其他訊息
  if (!/核心|讀取中|請開啟/.test(text)) return;
  status(percent < 100 ? `載入 CAD 核心 ${percent}%` : busy ? '讀取中…' : '請開啟 STEP 檔');
}
worker.onerror = () => status('CAD 核心載入失敗,請重新整理頁面', true);

const blankState = () => ({ steps: [], overrides: {}, manual: [], notes: [], section: null, bom: {}, paper: 'A3', angle: 'third', holeTable: false, explode: 0, title: { date: new Date().toLocaleDateString('sv') } });
let state = blankState();
let source = null; // 原始 STEP 文字
let fileName = 'part';
let snap = null;
let drawn = null;
let dims = [];
let undo = [];
let redo = [];
let selected = null;
let mode = null;
let picks = [];
let busy = false;
const viewer = createViewer($('#view3d'));

function status(text, error = false) {
  $('#status').textContent = text;
  $('#status').className = error ? 'error' : '';
}

/** 所有修改都走這裡:先套用到模型,成功才記入歷程 */
async function commit(change) {
  if (busy || !snap) return false;
  const next = structuredClone(state);
  change(next);
  if (JSON.stringify(next) === JSON.stringify(state)) return true;
  if (!(await apply(next))) return false;
  undo.push(state);
  if (undo.length > 100) undo.shift();
  redo = [];
  state = next;
  render();
  autosave();
  return true;
}

async function apply(next) {
  const geometry = (s) => JSON.stringify([s.steps, s.section, s.explode]);
  if (geometry(next) === geometry(state)) return true;
  busy = true;
  status('計算中…');
  try {
    snap = await call('build', { steps: next.steps, section: next.section, explode: next.explode });
    viewer.show(snap);
    status('完成');
    return true;
  } catch (e) {
    status(e.message, true);
    return false;
  } finally {
    busy = false;
  }
}

async function history(from, to) {
  if (busy || !from.length) return;
  const next = from.at(-1);
  if (!(await apply(next))) return;
  from.pop();
  to.push(state);
  state = next;
  selected = null;
  render();
  autosave();
}

// ---- 自動存檔 ----
const AUTO_KEY = '2dcad:auto';
let dirty = false;

function projectData() {
  return { app: '2dcad', version: 1, fileName, source, state };
}

function autosave(changed = true) {
  if (changed) dirty = true;
  try {
    localStorage.setItem(AUTO_KEY, JSON.stringify(projectData()));
    $('#saved').textContent = '已自動暫存';
  } catch {
    $('#saved').textContent = '檔案太大,無法自動暫存,請用「存專案」';
  }
}

window.addEventListener('beforeunload', (e) => {
  if (dirty) { e.preventDefault(); e.returnValue = ''; }
});

async function load(text, name, saved) {
  if (busy) return;
  busy = true;
  status('讀取中…');
  try {
    const res = await call('load', { text, steps: saved?.steps, section: saved?.section, explode: saved?.explode });
    snap = res;
    source = res.source;
    fileName = name;
    state = { ...blankState(), ...saved };
    if (!saved) Object.assign(state.title, companyDefaults(), { name });
    undo = [];
    redo = [];
    selected = null;
    gestures.fit();
    viewer.show(snap);
    render();
    dirty = false;
    autosave(false);
    $('#restore').hidden = true;
    status(`已載入 ${name}`);
  } catch (e) {
    status(e.message, true);
  } finally {
    busy = false;
  }
}

// ---- 圖面 ----
function currentDims() {
  const auto = autoDims(snap, { holeTable: state.holeTable });
  // 手動尺寸的端點必須仍落在圖形上,否則以橘色提醒
  const manual = state.manual.map((m) => {
    const data = dataOf(m.view);
    const onCircle = (d) => data.curves.some((c) => Math.abs(c.r - d.r) < 1e-3 && Math.hypot(c.c[0] - d.c[0], c.c[1] - d.c[1]) < 0.01);
    return { ...m, stale: m.c ? !onCircle(m) : !(isOnGeometry(data, m.p1) && isOnGeometry(data, m.p2)) };
  });
  return [...auto, ...manual];
}

// 引線指到的點若已不在圖形上 (模型改過),以橘色提醒
function currentNotes() {
  return state.notes.map((n) => ({ ...n, stale: Boolean(n.tip) && !isOnGeometry(dataOf(n.tip.view), n.tip.uv) }));
}

const snapCache = new WeakMap();
function dataOf(name) {
  const view = snap.views[name];
  if (!snapCache.has(view)) snapCache.set(view, snapData(view));
  return snapCache.get(view);
}

function renderSheet() {
  dims = currentDims();
  drawn = sheet({ views: snap.views, dims, overrides: state.overrides, notes: currentNotes(), features: snap.features, section: snap.section, bom: state.bom, names: snap.names, bbox: snap.bbox, angle: state.angle, holeTable: state.holeTable, paper: state.paper, title: state.title });
  const { W, H } = drawn;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}` });
  svg.append(svgEl('rect', { width: W, height: H, class: 'paper' }));
  for (const p of drawn.prims) {
    const cls = [p.layer, selected && (p.dim === selected || p.note === selected) ? 'selected' : '', p.note ? 'userText' : '', p.override ? 'override' : '', p.stale ? 'stale' : ''].filter(Boolean).join(' ');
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

// ---- 鎖點 ----
let hoverSnap = null;

/** 指標位置 → 最近的鎖點 (三個正投影視圖) */
function locate(e) {
  const p = gestures.toSvg(e.clientX, e.clientY);
  const paper = [p.x, drawn.H - p.y];
  // 鎖定範圍以螢幕像素計,觸控較寬
  const tol = gestures.unit() * (e.pointerType === 'mouse' ? 10 : 22);
  let best = null;
  for (const name of ['front', 'top', 'right']) {
    // 第二點必須與第一點在同一視圖
    if (picks.length && picks[0].view !== name) continue;
    const v = drawn.views[name];
    const q = [(paper[0] - v.x) / v.scale + v.lo[0], (paper[1] - v.y) / v.scale + v.lo[1]];
    let hit;
    if (mode === 'dia' || mode === 'r') {
      const curve = findCurve(dataOf(name), q, tol / v.scale);
      hit = curve && { curve, p: curve.c, type: 'center' };
    } else hit = findSnap(dataOf(name), q, tol / v.scale);
    if (!hit) continue;
    const d = hit.curve ? 0 : Math.hypot(hit.p[0] - q[0], hit.p[1] - q[1]) * v.scale;
    if (!best || d < best.d) best = { ...hit, view: name, d };
  }
  return best;
}

/** 鎖點標記與預覽線,只更新疊圖層 */
function drawOverlay() {
  const layer = $('#sheet #overlay');
  if (!layer) return;
  layer.replaceChildren();
  if (!mode) return;
  const u = gestures.unit();
  const screen = (view, p) => { const [x, y] = toPaper(drawn.views[view], p); return [x, drawn.H - y]; };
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
  if (!hoverSnap) return;
  const [x, y] = screen(hoverSnap.view, hoverSnap.p);
  if (hoverSnap.curve) {
    const c = svgEl('circle', { cx: x, cy: y, r: hoverSnap.curve.r * drawn.views[hoverSnap.view].scale, class: 'pick' });
    c.style.strokeWidth = 5 * u;
    layer.append(c);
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

function hover(e) {
  hoverSnap = mode && e ? locate(e) : null;
  drawOverlay();
}

function commitPick(hit) {
  if (hit.curve) {
    const c = hit.curve;
    const angle = c.t === 'arc' ? ((c.a0 + ((c.a1 - c.a0 + 360) % 360) / 2) * Math.PI) / 180 : undefined;
    addManual({ view: hit.view, kind: mode, c: c.c, r: c.r, angle });
  } else pickPoint(hit.view, hit.p);
}

function pickPoint(view, p) {
  picks.push({ view, p });
  if (picks.length < 2) { $('#hint').textContent = '再點第二個點'; drawOverlay(); return; }
  const [a, b] = picks;
  const d = { view, kind: mode, p1: a.p, p2: b.p };
  if (valueOf(d) < 1e-6) { picks = []; status('這兩點在此方向的距離是 0', true); drawOverlay(); return; }
  addManual(d);
}

function addManual(dim) {
  const id = `m${Date.now().toString(36)}`;
  setMode(null);
  selected = id;
  commit((s) => s.manual.push({ id, ...dim }));
}

function setMode(next) {
  mode = next;
  picks = [];
  pendingTip = null;
  hoverSnap = null;
  $$('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('#hint').textContent = !mode ? '' : NOTE_MODES[mode] ? (NOTE_MODES[mode].needsTip ? '先點要指向的位置 (Esc 取消)' : '點要放置的位置 (Esc 取消)') : mode === 'dia' || mode === 'r' ? '移到圓或圓弧上放開 (Esc 取消)' : '移到第一個點,看到鎖點標記後放開 (Esc 取消)';
  if (snap) renderSheet();
}

/** 按下圖面時決定這次拖曳做什麼;回傳 null 表示平移畫面 */
function startAction(e) {
  if (NOTE_MODES[mode]) return noteAction(e);
  if (mode) {
    hover(e);
    return {
      move: hover,
      end: (ev) => { const hit = locate(ev); hoverSnap = null; if (hit) commitPick(hit); else drawOverlay(); },
      cancel: () => { hoverSnap = null; drawOverlay(); },
    };
  }
  const hit = pickAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? 0 : 14);
  if (!hit) return null;
  return hit.note ? dragNote(e, hit.note) : dragDim(e, hit.dim);
}

/** 找指標下的尺寸或文字;觸控時手指不準,往周圍多找一圈 */
function pickAt(x, y, slack) {
  const offsets = [[0, 0]];
  for (const r of slack ? [slack / 2, slack] : []) for (let a = 0; a < 8; a++) offsets.push([r * Math.cos((a * Math.PI) / 4), r * Math.sin((a * Math.PI) / 4)]);
  for (const [dx, dy] of offsets) {
    const n = document.elementFromPoint(x + dx, y + dy);
    if (n?.dataset?.note) return { note: n.dataset.note };
    const dim = n?.dataset?.dim || (n?.classList.contains('grab') ? n.previousSibling?.dataset?.dim : null);
    if (dim) return { dim };
  }
  return null;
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
  return [p.x, drawn.H - p.y];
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
      const at = hit ? toPaper(drawn.views[hit.view], hit.p) : paperPoint(ev);
      addNote(at);
    },
    cancel: () => { hoverSnap = null; drawOverlay(); },
  };
}

async function addDetail(hit) {
  const id = `t${Date.now().toString(36)}`;
  const v = drawn.views[hit.view];
  // 預設放在右視圖右邊的空白;不夠寬就放右側中間,之後可拖曳
  const right = drawn.views.right;
  const edge = right.x + right.w * right.scale;
  const p = drawn.W - 10 - edge >= 70 ? [edge + 36, right.y + 30] : [drawn.W - 45, drawn.H / 2];
  const note = { id, type: 'detail', view: hit.view, c: hit.p, r: 10 / v.scale, k: 3, p };
  setMode(null);
  selected = id;
  await commit((s) => s.notes.push(note));
}

async function addAux(face) {
  const id = `t${Date.now().toString(36)}`;
  // 預設放在右視圖與立體圖之間的空白,之後可拖曳
  const right = drawn.views.right;
  const p = [Math.min(right.x + right.w * right.scale + 45, drawn.W - 50), drawn.H / 2];
  selected = id;
  await commit((s) => s.notes.push({ id, type: 'aux', key: face.key, p }));
}

async function addNote(p) {
  const id = `t${Date.now().toString(36)}`;
  const note = { id, type: mode, p, ...NOTE_MODES[mode].make(), ...(pendingTip ? { tip: pendingTip } : {}) };
  setMode(null);
  selected = id;
  await commit((s) => s.notes.push(note));
  $('#noteText')?.select();
}

function dragNote(e, id) {
  const ctm = $('#sheet svg').getScreenCTM().inverse();
  const point = (ev) => new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm);
  const start = point(e);
  const note = state.notes.find((n) => n.id === id);
  let to = null;
  selected = id;
  return {
    move(ev) {
      const p = point(ev);
      const d = [p.x - start.x, start.y - p.y];
      if (!to && Math.hypot(...d) < 0.8) return;
      to = [note.p[0] + d[0], note.p[1] + d[1]];
      const keep = state.notes;
      state.notes = keep.map((n) => (n.id === id ? { ...n, p: to } : n));
      renderSheet();
      state.notes = keep;
    },
    end() {
      if (to) commit((s) => { s.notes.find((n) => n.id === id).p = to; }).then(render);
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
  const before = state.overrides[id]?.drag || [0, 0];
  const main = drawn.prims.find((p) => p.dim === id && (p.main === 'h' || p.main === 'v'));
  const axis = main?.main === 'h' ? 1 : 0;
  const others = main ? drawn.prims.filter((p) => p.dim !== id && p.main === main.main).map((p) => p.a[axis]) : [];
  const tol = gestures.unit() * 8;
  let drag = null;
  selected = id;
  const preview = () => {
    const keep = state.overrides;
    state.overrides = { ...keep, [id]: { ...keep[id], drag } };
    renderSheet();
    state.overrides = keep;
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

const gestures = createGestures($('#sheet'), {
  start: startAction,
  hover,
  undo: () => history(undo, redo),
  redo: () => history(redo, undo),
  blankTap: () => { if (selected) { selected = null; render(); } },
});

// ---- 修改模型 ----
const holeById = (id) => snap.features.holes.find((h) => h.id === id);

function holeOp(h, change) {
  return { type: 'hole', at: h.start, radius: h.radius, ...change };
}

/** 移動一群孔;同軸孔核心會一起移動,所以每條軸線只需一個操作 */
function moveOps(ids, axis, delta) {
  const i = AXES.indexOf(axis);
  const move = [0, 0, 0];
  move[i] = delta;
  const lines = new Map();
  for (const h of ids.map(holeById)) lines.set([h.axis, ...h.start.filter((_, k) => AXES[k] !== h.axis)].join(), h);
  return [...lines.values()].map((h) => holeOp(h, { move }));
}

const addStep = (ops) => commit((s) => { if (ops.length) s.steps.push(ops); });

/** 尺寸能否改模型;回傳 (新值) => ops */
function editor(d) {
  if (d.link?.type === 'holedia') return (v) => d.link.ids.map((id) => holeOp(holeById(id), { newRadius: v / 2 }));
  if (d.link?.type === 'fillet') return (v) => d.link.points.map((point) => ({ type: 'fillet', point, radius: d.link.radius, newRadius: v }));
  if (d.link?.type === 'chamfer') return (v) => d.link.points.map((point) => ({ type: 'chamfer', point, size: d.link.size, newSize: v }));
  if (d.link?.type === 'outline') return null; // 口袋/長槽尺寸只標註
  if (d.link?.type === 'holepos') return (v) => moveOps(d.link.ids, d.link.axis, v - valueOf(d));
  if (d.kind !== 'h' && d.kind !== 'v') return null;
  if (d.stale) return null;
  const k = d.kind === 'h' ? 0 : 1;
  const axis = AXES[VIEW_AXES[d.view][k]];
  const from = Math.min(d.p1[k], d.p2[k]);
  const to = Math.max(d.p1[k], d.p2[k]);
  return (v) => [{ type: 'stretch', axis, from, to, delta: v - (to - from) }];
}

const numberInput = (value, onChange, props = {}) => {
  const input = el('input', { type: 'number', step: 'any', value: fmt(value), ...props });
  input.addEventListener('change', async () => {
    const v = Number(input.value);
    if (input.value === '' || !Number.isFinite(v) || Math.abs(v - value) < 0.005) { input.value = fmt(value); return; }
    if (!(await onChange(v))) input.value = fmt(value);
  });
  return input;
};

function renderDimPanel() {
  const panel = $('#dimPanel');
  panel.replaceChildren();
  const note = state.notes.find((n) => n.id === selected);
  if (note) { renderNotePanel(panel, note); return; }
  const d = dims.find((x) => x.id === selected);
  if (!d || state.overrides[d.id]?.deleted) return;
  const o = state.overrides[d.id] || {};
  panel.append(panelHead(`尺寸 ${label(d, o)}`));
  const edit = snap.features.parts.length > 1 ? null : editor(d);
  if (edit) {
    panel.append(el('label', {}, '改 3D 模型', numberInput(valueOf(d), (v) => (v > 0 || d.link?.type === 'holepos' || (v === 0 && ['fillet', 'chamfer'].includes(d.link?.type)) ? addStep(edit(v)) : false), { id: 'dimValue' })));
    if (d.link?.type === 'holepos') panel.append(el('p', { className: 'note', textContent: '這是孔的位置:改數值會移動孔。' }));
  } else panel.append(el('p', { className: 'note', textContent: d.stale ? '模型已變更,此手動尺寸的位置可能不正確,建議刪除重標。' : '此尺寸只能改標註,不能改模型。' }));
  const field = (key, name, placeholder) => {
    const input = el('input', { value: o[key] ?? '', placeholder });
    input.addEventListener('change', () => commit((s) => {
      const next = { ...s.overrides[d.id], [key]: input.value };
      if (input.value === '') delete next[key];
      s.overrides[d.id] = next;
    }));
    return el('label', {}, name, input);
  };
  if (d.kind === 'dia') {
    const thread = el('select', { id: 'thread' }, el('option', { value: '', textContent: '無' }),
      ...Object.keys(THREAD_PITCH).map((m) => el('option', { value: m, textContent: m, selected: o.thread === m })));
    thread.addEventListener('change', () => commit((s) => {
      s.overrides[d.id] = { ...s.overrides[d.id], thread: thread.value };
      if (!thread.value) delete s.overrides[d.id].thread;
    }));
    panel.append(el('label', {}, '螺紋', thread));
  }
  if (d.kind !== 'r' && d.kind !== 'note') {
    const fit = el('select', {}, el('option', { value: '', textContent: '無' }), ...FITS.map((f) => el('option', { value: f, textContent: f, selected: o.fit === f })));
    fit.id = 'fitClass';
    fit.addEventListener('change', () => commit((s) => {
      s.overrides[d.id] = { ...s.overrides[d.id], fit: fit.value };
      if (!fit.value) delete s.overrides[d.id].fit;
    }));
    panel.append(el('label', {}, '配合公差', fit));
  }
  panel.append(
    field('tol', '公差', '±0.05'),
    field('prefix', '前綴', d.count > 1 ? `${d.count}×` : '例如 M6'),
    field('suffix', '後綴', d.note?.trim() || ''),
    field('text', '顯示文字', '只改圖面,會標紅色'),
    el('button', { textContent: '刪除此尺寸', id: 'delete', onpointerdown: keepFocus, onclick: remove }),
  );
}

// 按鈕不搶走輸入框焦點,避免 change 事件重畫面板而讓點擊落空
const keepFocus = (e) => e.preventDefault();

function panelHead(title) {
  const close = el('button', { textContent: '完成', id: 'closePanel', onpointerdown: keepFocus });
  close.onclick = () => {
    document.activeElement?.blur();
    setTimeout(() => { selected = null; render(); });
  };
  return el('div', { className: 'panelHead' }, el('h3', { textContent: title }), close);
}

const NOTE_NAMES = { text: '文字', leader: '引線註解', rough: '表面粗糙度', gdt: '幾何公差', datum: '基準' };

function renderNotePanel(panel, note) {
  const set = (change) => commit((s) => change(s.notes.find((n) => n.id === note.id), s));
  const type = note.type || 'text';
  const input = (key, id, props = {}) => {
    const n = el('input', { id, value: note[key] ?? '', ...props });
    n.addEventListener('change', () => set((x) => { x[key] = n.value.trim(); }));
    return n;
  };
  const choose = (key, id, options) => {
    const n = el('select', { id }, ...options.map(([value, textContent]) => el('option', { value, textContent, selected: String(value) === String(note[key]) })));
    n.addEventListener('change', () => set((x) => { x[key] = key === 'h' || key === 'k' ? Number(n.value) : n.value; }));
    return n;
  };
  if (type === 'detail') {
    const radius = el('input', { id: 'detailR', type: 'number', min: 1, step: 'any', value: fmt(note.r) });
    radius.addEventListener('change', () => set((x) => { if (Number(radius.value) > 0) x.r = Number(radius.value); }));
    panel.append(
      panelHead(`局部放大 ${detailLetter(state.notes, note.id)}`),
      el('label', {}, '圈選半徑', radius),
      el('label', {}, '放大倍率', choose('k', 'detailK', [2, 3, 4, 5, 8, 10].map((v) => [v, `${v} 倍`]))),
      el('p', { className: 'note', textContent: '拖曳放大圖可移動位置。' }),
      el('button', { textContent: '刪除', id: 'delete', onpointerdown: keepFocus, onclick: remove }),
    );
    return;
  }
  if (type === 'aux') {
    panel.append(panelHead(`輔助視圖 ${auxLetter(state.notes, note.id)}`), el('p', { className: 'note', textContent: '拖曳可移動位置。' }),
      el('button', { textContent: '刪除', id: 'delete', onpointerdown: keepFocus, onclick: remove }));
    return;
  }
  panel.append(panelHead(NOTE_NAMES[type]));
  if (type === 'text' || type === 'leader') {
    const text = el('textarea', { id: 'noteText', rows: 3, value: note.text });
    text.addEventListener('change', () => set((n, s) => {
      if (text.value.trim()) n.text = text.value;
      else s.notes = s.notes.filter((x) => x !== n);
    }));
    panel.append(text, el('label', {}, '字高', choose('h', 'noteSize', [2.5, 3, 4, 5, 7, 10].map((v) => [v, `${v} mm`]))));
  } else if (type === 'rough') {
    panel.append(el('label', {}, 'Ra 值 (µm)', input('text', 'noteText')));
  } else if (type === 'gdt') {
    panel.append(
      el('label', {}, '項目', choose('sym', 'gdtSym', Object.entries(GDT_SYMBOLS))),
      el('label', {}, '公差值', input('tol', 'noteText')),
      el('label', {}, '基準', input('datum', 'gdtDatum', { placeholder: '例如 A (可空白)' })),
    );
  } else panel.append(el('label', {}, '基準代號', input('text', 'noteText', { maxLength: 2 })));
  panel.append(el('button', { textContent: '刪除', id: 'delete', onpointerdown: keepFocus, onclick: remove }));
}

function remove() {
  const id = selected;
  if (!id) return;
  selected = null;
  commit((s) => {
    if (s.notes.some((n) => n.id === id)) s.notes = s.notes.filter((n) => n.id !== id);
    else if (s.manual.some((m) => m.id === id)) {
      s.manual = s.manual.filter((m) => m.id !== id);
      delete s.overrides[id];
    } else s.overrides[id] = { ...s.overrides[id], deleted: true };
  });
}

function renderModelPanel() {
  const { bbox, features, warnings } = snap;
  const panel = $('#modelPanel');
  panel.replaceChildren();
  for (const w of new Set(warnings)) panel.append(el('p', { className: 'warn', textContent: w }));

  if (drawn.rows.length) {
    panel.append(el('h3', { textContent: `零件表 (${features.parts.length} 件)` }), el('p', { className: 'note', textContent: '組合件只能檢視與標註,不能修改模型。' }));
    for (const row of drawn.rows) {
      const field = (key, placeholder) => {
        const input = el('input', { value: state.bom[row.key]?.[key] || '', placeholder, id: `bom${row.no}-${key}` });
        input.addEventListener('change', () => commit((s) => { s.bom[row.key] = { ...s.bom[row.key], [key]: input.value }; }));
        return input;
      };
      panel.append(el('label', {}, `${row.no}. ×${row.qty}`, field('name', row.name), field('material', '材料')));
    }
    const amount = el('select', { id: 'explode' }, ...[[0, '不爆炸'], [0.5, '小'], [1, '中'], [2, '大']].map(([value, textContent]) => el('option', { value, textContent, selected: value === state.explode })));
    amount.addEventListener('change', () => commit((s) => { s.explode = Number(amount.value); }));
    panel.append(el('label', {}, '立體爆炸圖', amount),
      el('button', { textContent: '各零件出圖 (ZIP)', id: 'parts', title: '每種零件的 DXF、SVG、PDF', onclick: exportParts }));
    return;
  }

  panel.append(el('h3', { textContent: '外形尺寸' }));
  AXES.forEach((axis, i) => {
    const size = bbox.max[i] - bbox.min[i];
    panel.append(el('label', {}, ['長 X', '寬 Y', '高 Z'][i], numberInput(size, (v) => addStep([{ type: 'stretch', axis, from: bbox.min[i], to: bbox.max[i], delta: v - size }]), { id: `size-${axis}` })));
  });

  const corners = [['fillet', '圓角 R', features.fillets.filter((f) => f.editable), 'radius', 'newRadius'], ['chamfer', '倒角 C', features.chamfers, 'size', 'newSize']];
  for (const [type, name, list, key, newKey] of corners) {
    const groups = new Map();
    for (const f of list) {
      const id = `${f.axis} 向 ${fmt(f[key])}`;
      groups.set(id, [...(groups.get(id) || []), f]);
    }
    for (const [id, g] of groups) {
      panel.append(el('label', {}, `${name} (${g.length} 處, ${id.split(' ')[0].toUpperCase()} 向)`,
        numberInput(g[0][key], (v) => v >= 0 && addStep(g.map((f) => ({ type, point: f.point, [key]: f[key], [newKey]: v }))), { id: `${type}-${g[0].axis}`, min: 0 })));
    }
  }

  // 剖視圖
  const section = el('select', { id: 'section' }, ...[['', '不剖切'], ['y', '前視圖剖面'], ['x', '右視圖剖面'], ['z', '上視圖剖面']].map(([value, textContent]) => el('option', { value, textContent, selected: value === (state.section?.axis || '') })));
  section.addEventListener('change', () => {
    const axis = section.value;
    if (!axis) { commit((s) => { s.section = null; }); return; }
    const i = AXES.indexOf(axis);
    // 預設通過第一個軸向與剖面平行的孔,否則取中間
    const center = (bbox.min[i] + bbox.max[i]) / 2;
    const hole = features.holes.filter((h) => h.axis !== axis).sort((a, b) => Math.abs(a.start[i] - center) - Math.abs(b.start[i] - center))[0];
    const at = hole ? hole.start[i] : center;
    commit((s) => { s.section = { axis, at }; });
  });
  panel.append(el('h3', { textContent: '剖視圖' }), section);
  if (state.section && state.section.axis !== 'z') renderStepChooser(panel);
  if (state.section && !state.section.parts) {
    const i = AXES.indexOf(state.section.axis);
    panel.append(el('label', {}, '剖切位置', numberInput(state.section.at - bbox.min[i], (v) => commit((s) => { s.section.at = bbox.min[i] + v; }), { id: 'sectionAt' })));
  }

  if (features.inclined.length) {
    panel.append(el('h3', { textContent: `斜面輔助視圖 (${features.inclined.length})` }));
    features.inclined.forEach((face, i) => {
      const button = el('button', { textContent: `斜面 ${i + 1}:${fmt(face.w)}×${fmt(face.h)},${fmt(face.tilt)}°`, className: 'aux', disabled: state.notes.some((n) => n.type === 'aux' && n.key === face.key) });
      button.onclick = () => addAux(face);
      panel.append(button);
    });
  }

  panel.append(el('h3', { textContent: `孔 (${features.holes.length})` }));
  features.holes.forEach((h, n) => {
    const box = el('div', { className: 'hole' });
    box.addEventListener('pointerenter', () => viewer.highlight(h));
    box.addEventListener('pointerleave', () => viewer.highlight(null));
    box.append(el('b', { textContent: `孔 ${n + 1} · ${h.axis ? `${h.axis.toUpperCase()} 向` : '斜向'} · ${h.through ? '通孔' : '盲孔/沉頭'}` }));
    if (!h.editable) box.append(el('p', { className: 'note', textContent: '此孔端面不是平面、與其他孔相交或為斜向,無法修改。' }));
    else {
      const grid = el('div', { className: 'grid' });
      grid.append('直徑', numberInput(h.radius * 2, (v) => v > 0 && addStep([holeOp(h, { newRadius: v / 2 })]), { id: `hole${n}-d` }));
      if (h.through) grid.append('深度', el('input', { value: fmt(h.depth), disabled: true }));
      else grid.append('深度', numberInput(h.depth, (v) => v > 0 && addStep([holeOp(h, { newDepth: v })])));
      AXES.forEach((axis, i) => {
        if (axis === h.axis) return;
        const at = h.start[i] - bbox.min[i];
        grid.append(`位置 ${axis.toUpperCase()}`, numberInput(at, (v) => addStep(moveOps([h.id], axis, v - at)), { id: `hole${n}-${axis}` }));
      });
      box.append(grid);
    }
    panel.append(box);
  });
}

/** 階梯剖面:勾選要通過的孔,剖切線依序經過它們 */
function renderStepChooser(panel) {
  const { axis } = state.section;
  const ai = AXES.indexOf(axis);
  const ui = axis === 'y' ? 0 : 1;
  const { bbox, features } = snap;
  const holes = features.holes.filter((h) => h.axis && h.axis !== axis);
  if (holes.length < 2) return;
  const chosen = new Set(state.section.through || []);
  const box = el('details', { open: chosen.size > 0 }, el('summary', { textContent: '階梯剖面 (勾選要通過的孔)' }));
  holes.forEach((h) => {
    const check = el('input', { type: 'checkbox', checked: chosen.has(h.id), className: 'stepHole' });
    check.addEventListener('change', () => {
      if (check.checked) chosen.add(h.id); else chosen.delete(h.id);
      const picked = features.holes.filter((x) => chosen.has(x.id)).sort((a, b) => a.start[ui] - b.start[ui]);
      // 橫向位置相同的孔只取第一個
      const list = picked.filter((x, i) => !i || x.start[ui] - picked[i - 1].start[ui] > 1e-3);
      commit((s) => {
        s.section.through = [...chosen];
        if (list.length < 2) {
          delete s.section.parts;
          if (list.length) s.section.at = list[0].start[ai];
          return;
        }
        s.section.parts = list.map((x, i) => ({
          at: x.start[ai],
          to: i < list.length - 1 ? (x.start[ui] + x.radius + list[i + 1].start[ui] - list[i + 1].radius) / 2 : bbox.max[ui],
        }));
      });
    });
    const n = features.holes.indexOf(h) + 1;
    box.append(el('label', { className: 'check' }, check, `孔 ${n}:X ${fmt(h.start[0] - bbox.min[0])},Y ${fmt(h.start[1] - bbox.min[1])},⌀${fmt(h.radius * 2)}`));
  });
  panel.append(box);
}

function render() {
  if (!snap) return;
  renderSheet();
  // 列印 (另存 PDF) 時紙張大小跟圖紙一致
  $('#pageStyle').textContent = `@page { size: ${state.paper} landscape; margin: 0; }`;
  renderDimPanel();
  renderModelPanel();
  $('#paper').value = state.paper;
  $('#angle').value = state.angle;
  $('#holeTable').checked = state.holeTable;
  $('#logoClear').hidden = !state.title.logo;
  $$('[data-title]').forEach((i) => { i.value = state.title[i.dataset.title] || ''; });
  $('#undo').disabled = !undo.length;
  $('#redo').disabled = !redo.length;
  $$('[data-need]').forEach((b) => { b.disabled = false; });
}

// ---- 檔案 ----
function download(content, name, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const pick = (input, handle) => input.addEventListener('change', async () => {
  const file = input.files[0];
  input.value = '';
  if (file) handle(await file.text(), file.name);
});

pick($('#file'), (text, name) => load(text, name.replace(/\.(step|stp)$/i, '')));
pick($('#project'), (text) => {
  try {
    const p = JSON.parse(text);
    if (p.app !== '2dcad' || !p.source) throw new Error();
    load(p.source, p.fileName, p.state);
  } catch {
    status('不是 2DCad 專案檔', true);
  }
});
$('#sample').onclick = () => load(null, '範例零件');
$('#save').onclick = () => {
  download(JSON.stringify(projectData()), `${fileName}.2dcad.json`, 'application/json');
  dirty = false;
};

const stored = (() => {
  try { return JSON.parse(localStorage.getItem(AUTO_KEY)); } catch { return null; }
})();
if (stored?.source) {
  $('#restore').hidden = false;
  $('#restore').textContent = `還原上次工作 (${stored.fileName})`;
  $('#restore').onclick = () => load(stored.source, stored.fileName, stored.state);
}
$('#dxf').onclick = () => download(toDxf(drawn.prims, drawn.scale), `${fileName}.dxf`, 'application/dxf');
$('#stp').onclick = async () => {
  if (busy) return;
  const { text } = await call('step');
  download(text, `${fileName}.step`, 'application/step');
};
$('#pdf').onclick = async () => {
  setMode(null);
  status('產生 PDF…');
  try {
    download(await makePdf([drawn]), `${fileName}.pdf`, 'application/pdf');
    status('已下載 PDF');
  } catch (e) {
    status(`PDF 產生失敗:${e.message},可改用「列印」`, true);
  }
};
$('#print').onclick = () => {
  setMode(null);
  window.print();
};

$('#undo').onclick = () => history(undo, redo);
$('#redo').onclick = () => history(redo, undo);
$('#fit').onclick = () => gestures.fit();
$('#zoomIn').onclick = () => gestures.zoom(1.4);
$('#zoomOut').onclick = () => gestures.zoom(1 / 1.4);
$('#paper').onchange = (e) => commit((s) => { s.paper = e.target.value; });
$('#angle').onchange = (e) => commit((s) => { s.angle = e.target.value; });
$('#holeTable').onchange = (e) => commit((s) => { s.holeTable = e.target.checked; });
$('#reset').onclick = () => commit((s) => {
  const manual = new Set(s.manual.map((m) => m.id));
  s.overrides = Object.fromEntries(Object.entries(s.overrides).filter(([id]) => manual.has(id)));
});
// ---- 公司圖框:公司名稱與 Logo 記在瀏覽器,之後開新圖自動帶入 ----
const COMPANY_KEY = '2dcad:company';
function companyDefaults() {
  try { return JSON.parse(localStorage.getItem(COMPANY_KEY)) || {}; } catch { return {}; }
}
function rememberCompany() {
  const { company, logo } = state.title;
  try { localStorage.setItem(COMPANY_KEY, JSON.stringify({ company, logo })); } catch { /* 空間不足時略過 */ }
}
$$('[data-title]').forEach((i) => i.addEventListener('change', async () => {
  if (await commit((s) => { s.title[i.dataset.title] = i.value; })) rememberCompany();
}));

/** Logo 縮小到寬 400px 以內,避免自動暫存放不下 */
$('#logo').addEventListener('change', async () => {
  const file = $('#logo').files[0];
  $('#logo').value = '';
  if (!file) return;
  try {
    const image = await createImageBitmap(file);
    const k = Math.min(1, 400 / image.width, 240 / image.height);
    const canvas = el('canvas', { width: Math.round(image.width * k), height: Math.round(image.height * k) });
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    if (await commit((s) => { s.title.logo = canvas.toDataURL('image/png'); })) rememberCompany();
  } catch {
    status('無法讀取這個圖片檔 (請用 PNG 或 JPG)', true);
  }
});
$('#logoClear').onclick = async () => { if (await commit((s) => { delete s.title.logo; })) rememberCompany(); };

const exportFiles = async (s, name) => [
  { name: `${name}.dxf`, text: toDxf(s.prims, s.scale) },
  { name: `${name}.svg`, text: svgFile(s) },
  { name: `${name}.pdf`, data: await makePdf([s]) },
];

/** 組合件:每種零件各出一張圖,另附合併的 PDF */
async function exportParts() {
  if (busy) return;
  busy = true;
  const out = [];
  const sheets = [];
  const used = new Set();
  try {
    for (const [i, row] of drawn.rows.entries()) {
      status(`零件出圖 ${i + 1}/${drawn.rows.length}…`);
      const res = await call('part', { index: snap.features.parts.indexOf(row.part) });
      const safe = row.name.replace(/[\\/:*?"<>|]/g, '_');
      let name = `${row.no}-${safe}`;
      for (let k = 2; used.has(name); k++) name = `${row.no}-${safe}-${k}`;
      used.add(name);
      const s = sheet({
        views: res.views, dims: autoDims(res, { holeTable: state.holeTable }), overrides: {}, features: res.features, bbox: res.bbox,
        paper: state.paper, angle: state.angle, holeTable: state.holeTable, title: { ...state.title, name: row.name, material: state.bom[row.key]?.material || state.title.material },
      });
      sheets.push(s);
      out.push(...await exportFiles(s, name));
    }
    out.push({ name: `${fileName}-全部零件.pdf`, data: await makePdf(sheets) });
    download(zip(out), `${fileName}-零件圖.zip`, 'application/zip');
    status(`已產生 ${sheets.length} 個零件的圖`);
  } catch (e) {
    status(e.message, true);
  } finally {
    busy = false;
  }
}

// ---- 批次處理:多個 STEP → DXF、SVG、PDF,打包成 ZIP ----
$('#batch').addEventListener('change', async () => {
  const files = [...$('#batch').files];
  $('#batch').value = '';
  if (!files.length) return;
  // 另開一個背景核心,不影響目前畫面上的圖
  const temp = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const ask = (args) => new Promise((resolve, reject) => {
    temp.onmessage = ({ data }) => {
      if (data.progress !== undefined) return;
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    temp.onerror = () => reject(new Error('CAD 核心載入失敗'));
    temp.postMessage({ id: 1, cmd: 'load', ...args });
  });
  const out = [];
  const failed = [];
  const used = new Set();
  const settings = state;
  for (const [i, file] of files.entries()) {
    status(`批次處理 ${i + 1}/${files.length}…`);
    let name = file.name.replace(/\.(step|stp)$/i, '');
    for (let k = 2; used.has(name); k++) name = `${file.name.replace(/\.(step|stp)$/i, '')}-${k}`;
    used.add(name);
    try {
      const res = await ask({ text: await file.text() });
      const s = sheet({
        views: res.views, dims: autoDims(res, { holeTable: settings.holeTable }), overrides: {}, features: res.features, bbox: res.bbox, names: res.names,
        paper: settings.paper, angle: settings.angle, holeTable: settings.holeTable, title: { ...settings.title, ...companyDefaults(), name },
      });
      out.push(...await exportFiles(s, name));
    } catch (e) {
      failed.push(`${file.name}: ${e.message}`);
    }
  }
  temp.terminate();
  if (failed.length) out.push({ name: '失敗清單.txt', text: failed.join('\n') });
  download(zip(out), '2dcad-batch.zip', 'application/zip');
  status(`批次完成:${files.length - failed.length} 個成功${failed.length ? `,${failed.length} 個失敗` : ''}`, failed.length > 0);
});
$$('[data-mode]').forEach((b) => { b.onclick = () => snap && setMode(mode === b.dataset.mode ? null : b.dataset.mode); });
$$('[data-axis]').forEach((b) => {
  b.onclick = () => {
    // 轉向後視圖座標全部改變,手動尺寸與調整一併清除 (可復原)
    selected = null;
    commit((s) => {
      s.steps.push([{ type: 'rotate', axis: b.dataset.axis }]);
      s.manual = [];
      s.overrides = {};
      s.section = null;
      s.notes = s.notes.filter((n) => !n.tip && n.type !== 'detail' && n.type !== 'aux');
    });
  };
});
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select')) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && key === 'z' && !e.shiftKey) { e.preventDefault(); history(undo, redo); }
  else if ((e.ctrlKey || e.metaKey) && (key === 'y' || key === 'z')) { e.preventDefault(); history(redo, undo); }
  else if (key === 'delete' || key === 'backspace') remove();
  else if (key === 'escape') setMode(null);
});

$$('[data-need]').forEach((b) => { b.disabled = true; });
$('#undo').disabled = $('#redo').disabled = true;
status('載入 CAD 核心中…');

// 安裝成 App 與離線使用 (僅正式版);有新版本時提示重新整理
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  let current = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (current) $('#update').hidden = false;
    current = navigator.serviceWorker.controller;
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}
$('#update').onclick = () => location.reload();
