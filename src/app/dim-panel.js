// 尺寸與註解的修改框
import { app } from './state.js';
import { AXES, valueOf, VIEW_AXES, fmt, label } from '../drawing.js';
import { viewMap, toMain } from '../viewaxes.js';
import { setLength, resize, angleOf, turnLine } from '../reflines.js';
import { commit } from './session.js';
import { el, $ } from './dom.js';
import { THREAD_PITCH, TAP_DRILL, GDT_SYMBOLS } from '../annot.js';
import { inUnit, fromUnit } from '../units.js';
import { FITS } from '../fits.js';
import { render } from './render.js';
import { findNote, ownNote } from './sheet-view.js';
import { detailLetter, auxLetter } from '../views.js';

// ---- 修改模型 ----
const holeById = (id) => app.snap.features.holes.find((h) => h.id === id);
export function holeOp(h, change) {
  return { type: 'hole', at: h.start, radius: h.radius, ...change };
}
/** 移動一群孔;同軸孔核心會一起移動,所以每條軸線只需一個操作 */
export function moveOps(ids, axis, delta) {
  const i = AXES.indexOf(axis);
  const move = [0, 0, 0];
  move[i] = delta;
  const lines = new Map();
  for (const h of ids.map(holeById)) lines.set([h.axis, ...h.start.filter((_, k) => AXES[k] !== h.axis)].join(), h);
  return [...lines.values()].map((h) => holeOp(h, { move }));
}
export const addStep = (ops) => commit((s) => { if (ops.length) s.steps.push(ops); });
/** 長度欄位:依目前單位顯示與輸入,傳給 onChange 的一律是 mm */
export function lengthInput(mm, onChange, props) {
  const style = app.state.dimStyle;
  return numberInput(inUnit(mm, style), (v) => onChange(fromUnit(v, style)), props, style.unit === 'inch' ? 4 : 2);
}
/** 尺寸能否改模型;回傳 (新值) => ops */
function editor(d) {
  if (d.link?.type === 'holedia') return (v) => d.link.ids.map((id) => holeOp(holeById(id), { newRadius: v / 2 }));
  if (d.link?.type === 'fillet') return (v) => d.link.points.map((point) => ({ type: 'fillet', point, radius: d.link.radius, newRadius: v }));
  if (d.link?.type === 'chamfer') return (v) => d.link.points.map((point) => ({ type: 'chamfer', point, size: d.link.size, newSize: v }));
  if (d.link?.type === 'outline') return null; // 口袋/長槽尺寸只標註
  if (d.link?.type === 'holepos') return (v) => moveOps(d.link.ids, d.link.axis, v - valueOf(d));
  // 對稱孔距:兩側各移一半
  if (d.link?.type === 'holespan') {
    return (v) => [...moveOps(d.link.low, d.link.axis, (valueOf(d) - v) / 2), ...moveOps(d.link.high, d.link.axis, (v - valueOf(d)) / 2)];
  }
  // 節圓直徑:各孔沿半徑方向移動
  if (d.link?.type === 'pcdang') {
    // 起始角度:整組孔繞節圓中心旋轉
    return (v) => {
      const t = ((v - valueOf(d)) * Math.PI) / 180;
      return d.link.ids.map(holeById).map((h) => {
        const [x, y] = d.link.cross.map((i, k) => h.start[i] - d.link.c[k]);
        const move = [0, 0, 0];
        move[d.link.cross[0]] = x * Math.cos(t) - y * Math.sin(t) - x;
        move[d.link.cross[1]] = x * Math.sin(t) + y * Math.cos(t) - y;
        return holeOp(h, { move });
      });
    };
  }
  if (d.link?.type === 'pcd') {
    return (v) => d.link.ids.map(holeById).map((h) => {
      const move = [0, 0, 0];
      d.link.cross.forEach((i, k) => { move[i] = (h.start[i] - d.link.c[k]) * (v / valueOf(d) - 1); });
      return holeOp(h, { move });
    });
  }
  if (d.kind !== 'h' && d.kind !== 'v') return null;
  if (d.stale) return null;
  const k = d.kind === 'h' ? 0 : 1;
  // 新增視圖的方向可能和模型軸相反或橫直對調
  const map = viewMap(d.view, app.state.extraViews);
  if (!map) return null;
  const ends = [d.p1, d.p2].map((p) => toMain(map, p));
  const i = map.swap ? 1 - k : k;
  const axis = AXES[VIEW_AXES[map.view][i]];
  const from = Math.min(ends[0][i], ends[1][i]);
  const to = Math.max(ends[0][i], ends[1][i]);
  return (v) => [{ type: 'stretch', axis, from, to, delta: v - (to - from) }];
}
export const numberInput = (value, onChange, props = {}, digits = 2) => {
  const fmt = (n) => String(Number(n.toFixed(digits)) || 0);
  const input = el('input', { type: 'number', step: 'any', value: fmt(value), ...props });
  input.addEventListener('change', async () => {
    const v = Number(input.value);
    if (input.value === '' || !Number.isFinite(v) || Math.abs(v - value) < 0.5 * 10 ** -digits) { input.value = fmt(value); return; }
    if (!(await onChange(v))) input.value = fmt(value);
  });
  return input;
};
export function renderDimPanel() {
  const panel = $('#dimPanel');
  panel.replaceChildren();
  const note = findNote(app.selected);
  if (note) { renderNotePanel(panel, note); return; }
  const line = app.lines?.find((l) => l.id === app.selected);
  if (line) { renderLinePanel(panel, line); return; }
  const d = app.dims.find((x) => x.id === app.selected);
  if (!d || app.state.overrides[d.id]?.deleted) return;
  const o = app.state.overrides[d.id] || {};
  panel.append(panelHead(`尺寸 ${label(d, o)}`));
  const clash = app.dups?.get(d.id);
  if (clash || o.ref) {
    const toggle = el('button', { textContent: o.ref ? '取消參考尺寸' : '改為參考尺寸 (加括號)', id: 'asRef', onpointerdown: keepFocus });
    toggle.onclick = () => commit((s) => {
      const next = { ...s.overrides[d.id], ref: !o.ref };
      if (!next.ref) delete next.ref;
      s.overrides[d.id] = next;
    });
    if (clash) panel.append(el('p', { className: 'warn', id: 'dupWhy', textContent: `重複定義:這個長度已由 ${clash.join('、')} 決定。可改為參考尺寸,或刪除其中一個。` }));
    panel.append(toggle);
  }
  const onLine = d.l1 || d.l2;
  const edit = onLine || app.snap.features.parts.length > 1 ? null : editor(d);
  if (onLine) {
    const same = d.l1 && d.l2 && d.l1.id === d.l2.id;
    const apply = (v) => {
      if (!(v > 0)) return false;
      commit((s) => { s.lines = setLength(app.lines, d, v); });
      return true;
    };
    panel.append(el('label', {}, `${same ? '改參考線長度' : '移動參考線'} (${app.state.dimStyle.unit})`, lengthInput(valueOf(d), apply, { id: 'dimValue' })));
  } else if (edit) {
    const apply = (v) => {
      return v > 0 || d.link?.type === 'holepos' || (v === 0 && ['fillet', 'chamfer'].includes(d.link?.type)) ? addStep(edit(v)) : false;
    };
    const angle = d.kind === 'ang';
    panel.append(el('label', {}, `改 3D 模型 (${angle ? '度' : app.state.dimStyle.unit})`, (angle ? numberInput : lengthInput)(valueOf(d), apply, { id: 'dimValue' })));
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
    // 孔徑剛好是攻牙底孔時提示
    const match = d.link?.type === 'holedia' && !o.thread && Object.entries(TAP_DRILL).find(([, drill]) => Math.abs(drill - valueOf(d)) < 0.06);
    if (match) {
      const apply = el('button', { textContent: `改標 ${match[0]}`, id: 'useThread', onpointerdown: keepFocus });
      apply.onclick = () => commit((s) => { s.overrides[d.id] = { ...s.overrides[d.id], thread: match[0] }; });
      panel.append(el('p', { className: 'note', id: 'tapHint', textContent: `⌀${fmt(valueOf(d))} 是 ${match[0]} 的攻牙底孔。` }), apply);
    }
  }
  const extra = [];
  if (d.kind !== 'r' && d.kind !== 'note' && d.kind !== 'ang') {
    const fit = el('select', {}, el('option', { value: '', textContent: '無' }), ...FITS.map((f) => el('option', { value: f, textContent: f, selected: o.fit === f })));
    fit.id = 'fitClass';
    fit.addEventListener('change', () => commit((s) => {
      s.overrides[d.id] = { ...s.overrides[d.id], fit: fit.value };
      if (!fit.value) delete s.overrides[d.id].fit;
    }));
    extra.push(el('label', {}, '配合公差', fit));
  }
  extra.push(
    field('prefix', '前綴', d.count > 1 ? `${d.count}×` : '例如 M6'),
    field('suffix', '後綴', d.note?.trim() || ''),
    field('text', '顯示文字', '只改圖面,會標紅色'),
  );
  // 手機畫面小,少用的欄位收起來;已經填過值就展開
  const used = ['fit', 'prefix', 'suffix', 'text'].some((key) => o[key] !== undefined);
  const more = el('details', { id: 'moreFields', open: moreOpen ?? (used || !matchMedia('(max-width: 800px)').matches) },
    el('summary', { textContent: '更多設定' }), ...extra);
  more.querySelector('summary').addEventListener('click', () => { moreOpen = !more.open; });
  const flip = el('button', { textContent: '箭頭反向', id: 'flip', onpointerdown: keepFocus });
  flip.onclick = () => commit((s) => {
    s.overrides[d.id] = { ...s.overrides[d.id], flip: !o.flip };
    if (o.flip) delete s.overrides[d.id].flip;
  });
  panel.append(
    field('tol', '公差', '±0.05'),
    ...(d.kind === 'h' || d.kind === 'v' || d.kind === 'aligned' ? [flip] : []),
    more,
    el('button', { textContent: '刪除此尺寸', id: 'delete', onpointerdown: keepFocus, onclick: remove }),
  );
}
let moreOpen = null; // 使用者手動開合後就照他的選擇
// 按鈕不搶走輸入框焦點,避免 change 事件重畫面板而讓點擊落空
const keepFocus = (e) => e.preventDefault();
function renderLinePanel(panel, line) {
  panel.append(panelHead('參考線'));
  const length = Math.hypot(line.p2[0] - line.p1[0], line.p2[1] - line.p1[1]);
  const apply = (v) => {
    if (!(v > 0)) return false;
    commit((s) => { s.lines = resize(app.lines, line.id, v); });
    return true;
  };
  panel.append(el('label', {}, `長度 (${app.state.dimStyle.unit})`, lengthInput(length, apply, { id: 'lineLength' })));
  const angle = el('input', { id: 'lineAngle', type: 'number', step: 5, value: Math.round(angleOf(line) * 100) / 100 });
  angle.addEventListener('change', () => {
    if (angle.value !== '') commit((s) => { s.lines = turnLine(app.lines, line.id, Number(angle.value)); });
  });
  panel.append(el('label', {}, '角度 (°)', angle));
  const remove = () => {
    app.selected = null;
    commit((s) => {
      s.lines = s.lines.filter((l) => l.id !== line.id);
      // 掛在這條線上的尺寸一起刪
      s.manual = s.manual.filter((m) => m.l1?.id !== line.id && m.l2?.id !== line.id);
    });
  };
  panel.append(el('button', { textContent: '刪除參考線', id: 'delete', onpointerdown: keepFocus, onclick: remove }));
}

function panelHead(title) {
  const close = el('button', { textContent: '完成', id: 'closePanel', onpointerdown: keepFocus });
  close.onclick = () => {
    document.activeElement?.blur();
    setTimeout(() => { app.selected = null; render(); });
  };
  return el('div', { className: 'panelHead' }, el('h3', { textContent: title }), close);
}
const NOTE_NAMES = { text: '文字', leader: '引線註解', rough: '表面粗糙度', gdt: '幾何公差', datum: '基準' };
function renderNotePanel(panel, note) {
  const set = (change) => commit((s) => change(ownNote(s, note.id), s));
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
      panelHead(`局部放大 ${detailLetter(app.drawn.details, note.id)}`),
      el('label', {}, '圈選半徑', radius),
      el('label', {}, '放大倍率', choose('k', 'detailK', [2, 3, 4, 5, 8, 10].map((v) => [v, `${v} 倍`]))),
      el('p', { className: 'note', textContent: '拖曳放大圖可移動位置。' }),
      el('button', { textContent: '刪除', id: 'delete', onpointerdown: keepFocus, onclick: remove }),
    );
    return;
  }
  if (type === 'aux') {
    panel.append(panelHead(`輔助視圖 ${auxLetter(app.state.notes, note.id)}`), el('p', { className: 'note', textContent: '拖曳可移動位置。' }),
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
export function remove() {
  const id = app.selected;
  if (!id) return;
  app.selected = null;
  commit((s) => {
    if (id.startsWith('auto:')) {
      // 記下來,之後不再自動產生
      s.notes = s.notes.filter((n) => n.id !== id);
      s.overrides[id] = { deleted: true };
    } else if (s.notes.some((n) => n.id === id)) s.notes = s.notes.filter((n) => n.id !== id);
    else if (s.manual.some((m) => m.id === id)) {
      s.manual = s.manual.filter((m) => m.id !== id);
      delete s.overrides[id];
    } else s.overrides[id] = { ...s.overrides[id], deleted: true };
  });
}
