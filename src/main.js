import { autoDims, sheet, label, valueOf, fmt, toPaper, VIEW_AXES, AXES } from './drawing.js';
import { toDxf } from './dxf.js';
import { createViewer } from './view3d.js';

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
  const p = pending.get(data.id);
  pending.delete(data.id);
  if (data.error) p.reject(new Error(data.error));
  else p.resolve(data.result);
};
worker.onerror = () => status('CAD 核心載入失敗,請重新整理頁面', true);

const blankState = () => ({ steps: [], overrides: {}, manual: [], paper: 'A3', title: { date: new Date().toLocaleDateString('sv') } });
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
  return true;
}

async function apply(next) {
  if (JSON.stringify(next.steps) === JSON.stringify(state.steps)) return true;
  busy = true;
  status('計算中…');
  try {
    snap = await call('build', { steps: next.steps });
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
}

async function load(text, name, saved) {
  if (busy) return;
  busy = true;
  status('讀取中…');
  try {
    const res = await call('load', { text, steps: saved?.steps });
    snap = res;
    source = res.source;
    fileName = name;
    state = { ...blankState(), ...saved };
    if (!saved) state.title.name = name;
    undo = [];
    redo = [];
    selected = null;
    viewer.show(snap);
    render();
    status(`已載入 ${name}`);
  } catch (e) {
    status(e.message, true);
  } finally {
    busy = false;
  }
}

// ---- 圖面 ----
function currentDims() {
  const auto = autoDims(snap);
  // 手動尺寸的端點必須仍落在圖形上,否則以橘色提醒
  const manual = state.manual.map((m) => {
    const s = snapPoints(m.view);
    const on = (p) => s.points.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.01);
    const onCircle = (d) => s.circles.some((c) => Math.abs(c.r - d.r) < 1e-3 && Math.hypot(c.c[0] - d.c[0], c.c[1] - d.c[1]) < 0.01);
    return { ...m, stale: m.c ? !onCircle(m) : !(on(m.p1) && on(m.p2)) };
  });
  return [...auto, ...manual];
}

function snapPoints(view) {
  const points = [];
  const circles = [];
  for (const g of [...snap.views[view].visible, ...snap.views[view].hidden]) {
    if (g.t === 'line' || g.t === 'poly') points.push(g.p[0], g.p.at(-1));
    else {
      circles.push(g);
      points.push(g.c);
      const angles = g.t === 'arc' ? [g.a0, g.a1] : [0, 90, 180, 270];
      for (const a of angles) points.push([g.c[0] + g.r * Math.cos((a * Math.PI) / 180), g.c[1] + g.r * Math.sin((a * Math.PI) / 180)]);
    }
  }
  return { points, circles };
}

const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

function renderSheet() {
  dims = currentDims();
  drawn = sheet({ views: snap.views, dims, overrides: state.overrides, paper: state.paper, title: state.title });
  const { W, H } = drawn;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}` });
  svg.append(svgEl('rect', { width: W, height: H, class: 'paper' }));
  const y = (v) => H - v;
  for (const p of drawn.prims) {
    const cls = [p.layer, p.dim === selected && p.dim ? 'selected' : '', p.override ? 'override' : '', p.stale ? 'stale' : ''].filter(Boolean).join(' ');
    let n;
    if (p.type === 'line') n = svgEl('line', { x1: p.a[0], y1: y(p.a[1]), x2: p.b[0], y2: y(p.b[1]) });
    else if (p.type === 'circle') n = svgEl('circle', { cx: p.c[0], cy: y(p.c[1]), r: p.r });
    else if (p.type === 'arc') {
      const at = (a) => `${p.c[0] + p.r * Math.cos((a * Math.PI) / 180)} ${y(p.c[1] + p.r * Math.sin((a * Math.PI) / 180))}`;
      const sweep = (p.a1 - p.a0 + 360) % 360;
      n = svgEl('path', { d: `M ${at(p.a0)} A ${p.r} ${p.r} 0 ${sweep > 180 ? 1 : 0} 0 ${at(p.a1)}` });
    } else if (p.type === 'poly' || p.type === 'tri') n = svgEl(p.type === 'tri' ? 'polygon' : 'polyline', { points: (p.pts).map((q) => `${q[0]},${y(q[1])}`).join(' ') });
    else {
      n = svgEl('text', { x: p.p[0], y: y(p.p[1]), 'font-size': p.h * 1.15, 'text-anchor': p.anchor });
      if (p.rot) n.setAttribute('transform', `rotate(${-p.rot} ${p.p[0]} ${y(p.p[1])})`);
      n.textContent = p.text;
    }
    n.setAttribute('class', cls);
    if (p.dim) n.dataset.dim = p.dim;
    svg.append(n);
    if (p.dim && p.type === 'line') {
      const grab = n.cloneNode();
      grab.setAttribute('class', 'grab');
      svg.append(grab);
    }
  }
  if (mode) addPickTargets(svg, y);
  svg.addEventListener('pointerdown', startDrag);
  $('#sheet').replaceChildren(svg);
}

function addPickTargets(svg, y) {
  for (const name of ['front', 'top', 'right']) {
    const v = drawn.views[name];
    const { points, circles } = snapPoints(name);
    if (mode === 'dia' || mode === 'r') {
      for (const c of circles) {
        const [cx, cy] = toPaper(v, c.c);
        const n = svgEl('circle', { cx, cy: y(cy), r: c.r * v.scale, class: 'pick' });
        n.addEventListener('click', () => addManual({ view: name, kind: mode, c: c.c, r: c.r, angle: c.t === 'arc' ? (((c.a0 + ((c.a1 - c.a0 + 360) % 360) / 2) * Math.PI) / 180) : undefined }));
        svg.append(n);
      }
    } else {
      const seen = new Set();
      for (const p of points) {
        const key = `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const [cx, cy] = toPaper(v, p);
        const on = picks.some((q) => q.view === name && q.p === p);
        const n = svgEl('circle', { cx, cy: y(cy), r: 1.3, class: on ? 'snap picked' : 'snap' });
        n.addEventListener('click', () => pickPoint(name, p));
        svg.append(n);
      }
    }
  }
}

function pickPoint(view, p) {
  if (picks.length && picks[0].view !== view) picks = [];
  picks.push({ view, p });
  if (picks.length < 2) { $('#hint').textContent = '再點第二個點'; renderSheet(); return; }
  const [a, b] = picks;
  const d = { view, kind: mode, p1: a.p, p2: b.p };
  if (valueOf(d) < 1e-6) { picks = []; status('這兩點在此方向的距離是 0', true); renderSheet(); return; }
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
  $$('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('#hint').textContent = !mode ? '' : mode === 'dia' || mode === 'r' ? '點一個圓或圓弧 (Esc 取消)' : '點第一個點 (Esc 取消)';
  if (snap) renderSheet();
}

function startDrag(e) {
  const id = e.target.dataset?.dim || e.target.previousSibling?.dataset?.dim;
  if (mode) return;
  if (!id) { if (selected) { selected = null; render(); } return; }
  const svg = e.currentTarget;
  // 拖曳中圖面會重畫,所以在開始時就固定座標轉換
  const ctm = svg.getScreenCTM().inverse();
  const point = (ev) => new DOMPoint(ev.clientX, ev.clientY).matrixTransform(ctm);
  const start = point(e);
  const before = state.overrides[id]?.drag || [0, 0];
  let drag = null;
  selected = id;
  const move = (ev) => {
    const p = point(ev);
    const d = [p.x - start.x, start.y - p.y];
    if (!drag && Math.hypot(...d) < 0.8) return;
    drag = [before[0] + d[0], before[1] + d[1]];
    // 拖曳中只重畫圖面
    const keep = state.overrides;
    state.overrides = { ...keep, [id]: { ...keep[id], drag } };
    renderSheet();
    state.overrides = keep;
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    if (drag) commit((s) => { s.overrides[id] = { ...s.overrides[id], drag }; });
    else render();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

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
  const d = dims.find((x) => x.id === selected);
  if (!d || state.overrides[d.id]?.deleted) return;
  const o = state.overrides[d.id] || {};
  panel.append(el('h3', { textContent: `尺寸 ${label(d, o)}` }));
  const edit = editor(d);
  if (edit) {
    panel.append(el('label', {}, '改 3D 模型', numberInput(valueOf(d), (v) => (v > 0 || d.link?.type === 'holepos' ? addStep(edit(v)) : false), { id: 'dimValue' })));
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
  panel.append(
    field('tol', '公差', '±0.05'),
    field('prefix', '前綴', d.count > 1 ? `${d.count}×` : '例如 M6'),
    field('suffix', '後綴', d.note?.trim() || ''),
    field('text', '覆寫文字', '紅色表示與模型不一致'),
    el('button', { textContent: '刪除此尺寸', id: 'delete', onclick: remove }),
  );
}

function remove() {
  const id = selected;
  if (!id) return;
  selected = null;
  commit((s) => {
    if (s.manual.some((m) => m.id === id)) {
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

  panel.append(el('h3', { textContent: '外形尺寸' }));
  AXES.forEach((axis, i) => {
    const size = bbox.max[i] - bbox.min[i];
    panel.append(el('label', {}, ['長 X', '寬 Y', '高 Z'][i], numberInput(size, (v) => addStep([{ type: 'stretch', axis, from: bbox.min[i], to: bbox.max[i], delta: v - size }]), { id: `size-${axis}` })));
  });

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

function render() {
  if (!snap) return;
  renderSheet();
  // 列印 (另存 PDF) 時紙張大小跟圖紙一致
  $('#pageStyle').textContent = `@page { size: ${state.paper} landscape; margin: 0; }`;
  renderDimPanel();
  renderModelPanel();
  $('#paper').value = state.paper;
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
$('#save').onclick = () => download(JSON.stringify({ app: '2dcad', version: 1, fileName, source, state }), `${fileName}.2dcad.json`, 'application/json');
$('#dxf').onclick = () => download(toDxf(drawn.prims), `${fileName}.dxf`, 'application/dxf');
$('#stp').onclick = async () => {
  if (busy) return;
  const { text } = await call('step');
  download(text, `${fileName}.step`, 'application/step');
};
$('#pdf').onclick = () => {
  setMode(null);
  window.print();
};

$('#undo').onclick = () => history(undo, redo);
$('#redo').onclick = () => history(redo, undo);
$('#paper').onchange = (e) => commit((s) => { s.paper = e.target.value; });
$('#reset').onclick = () => commit((s) => {
  const manual = new Set(s.manual.map((m) => m.id));
  s.overrides = Object.fromEntries(Object.entries(s.overrides).filter(([id]) => manual.has(id)));
});
$$('[data-title]').forEach((i) => i.addEventListener('change', () => commit((s) => { s.title[i.dataset.title] = i.value; })));
$$('[data-mode]').forEach((b) => { b.onclick = () => snap && setMode(mode === b.dataset.mode ? null : b.dataset.mode); });
$$('[data-axis]').forEach((b) => {
  b.onclick = () => {
    // 轉向後視圖座標全部改變,手動尺寸與調整一併清除 (可復原)
    selected = null;
    commit((s) => { s.steps.push([{ type: 'rotate', axis: b.dataset.axis }]); s.manual = []; s.overrides = {}; });
  };
});
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input')) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && key === 'z' && !e.shiftKey) { e.preventDefault(); history(undo, redo); }
  else if ((e.ctrlKey || e.metaKey) && (key === 'y' || key === 'z')) { e.preventDefault(); history(redo, undo); }
  else if (key === 'delete' || key === 'backspace') remove();
  else if (key === 'escape') setMode(null);
});

$$('[data-need]').forEach((b) => { b.disabled = true; });
$('#undo').disabled = $('#redo').disabled = true;
status('請開啟 STEP 檔');
