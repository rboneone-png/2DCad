// 右側的模型面板
import { app } from './state.js';
import { $, el } from './dom.js';
import { commit, commitView } from './session.js';
import { exportParts } from './export.js';
import { AXES, SCALES, fmt, ratio } from '../drawing.js';
import { lengthInput, addStep, holeOp, moveOps } from './dim-panel.js';
import { num } from '../units.js';
import { ORTHO } from '../hideview.js';
import { EXTRA_KINDS } from '../extraviews.js';
import { viewTitle } from '../projected.js';
import { releaseDims } from '../viewaxes.js';
import { pageOf, pageCount, setPage } from '../pages.js';
import { addAux, setMode } from './interact.js';
import { viewer } from './render.js';

const len = (mm) => num(mm, { ...app.state.dimStyle, decimals: app.state.dimStyle.unit === 'inch' ? 4 : 2 });

export function renderModelPanel() {
  const { bbox, features, warnings } = app.snap;
  const { unit } = app.state.dimStyle;
  const panel = $('#modelPanel');
  panel.replaceChildren();
  for (const w of new Set(warnings)) panel.append(el('p', { className: 'warn', textContent: w }));
  if (app.snap.fast) panel.append(el('p', { className: 'warn', id: 'fastNote', textContent: '快速模式:線條是網格近似,圓弧以折線表示,且不自動剖面。' }));
  panel.append(styleBox(), viewList(), scaleBox());

  if (app.drawn.rows.length) {
    panel.append(el('h3', { textContent: `零件表 (${features.parts.length} 件)` }), el('p', { className: 'note', textContent: '組合件只能檢視與標註,不能修改模型。' }));
    const brief = app.state.dimStyle.asm;
    panel.append(el('p', { className: 'note', id: 'asmNote', textContent: brief ? '目前只標外形尺寸與件號,各零件的孔位等尺寸未標。' : '目前標出全部尺寸。' }),
      el('button', { id: 'asmAll', textContent: brief ? '顯示全部尺寸' : '只標外形與件號', onclick: () => commit((s) => { s.dimStyle = { ...s.dimStyle, asm: !brief }; }) }));
    for (const row of app.drawn.rows) {
      const field = (key, placeholder) => {
        const input = el('input', { value: app.state.bom[row.key]?.[key] || '', placeholder, id: `bom${row.no}-${key}` });
        input.addEventListener('change', () => commit((s) => { s.bom[row.key] = { ...s.bom[row.key], [key]: input.value }; }));
        return input;
      };
      panel.append(el('label', {}, `${row.no}. ×${row.qty}`, field('name', row.name), field('material', '材料')));
    }
    const amount = el('select', { id: 'explode' }, ...[[0, '不爆炸'], [0.5, '小'], [1, '中'], [2, '大']].map(([value, textContent]) => el('option', { value, textContent, selected: value === app.state.explode })));
    amount.addEventListener('change', () => commit((s) => { s.explode = Number(amount.value); }));
    panel.append(el('label', {}, '立體爆炸圖', amount),
      el('button', { textContent: '各零件出圖 (ZIP)', id: 'parts', title: '每種零件的 DXF、SVG、PDF', onclick: exportParts }));
    return;
  }

  panel.append(el('h3', { textContent: `外形尺寸 (${unit})` }));
  AXES.forEach((axis, i) => {
    const size = bbox.max[i] - bbox.min[i];
    panel.append(el('label', {}, ['長 X', '寬 Y', '高 Z'][i], lengthInput(size, (v) => addStep([{ type: 'stretch', axis, from: bbox.min[i], to: bbox.max[i], delta: v - size }]), { id: `size-${axis}` })));
  });

  const corners = [['fillet', '圓角 R', features.fillets.filter((f) => f.editable), 'radius', 'newRadius'], ['chamfer', '倒角 C', features.chamfers, 'size', 'newSize']];
  for (const [type, name, list, key, newKey] of corners) {
    const groups = new Map();
    for (const f of list) {
      const id = `${f.axis} 向 ${len(f[key])}`;
      groups.set(id, [...(groups.get(id) || []), f]);
    }
    for (const [id, g] of groups) {
      panel.append(el('label', {}, `${name} (${g.length} 處, ${id.split(' ')[0].toUpperCase()} 向)`,
        lengthInput(g[0][key], (v) => v >= 0 && addStep(g.map((f) => ({ type, point: f.point, [key]: f[key], [newKey]: v }))), { id: `${type}-${g[0].axis}`, min: 0 })));
    }
  }

  // 剖視圖
  const section = el('select', { id: 'section' }, ...[['auto', '自動'], ['', '不剖切'], ['y', '前視圖剖面'], ['x', '右視圖剖面'], ['z', '上視圖剖面']].map(([value, textContent]) => el('option', { value, textContent, selected: value === (app.state.section?.axis || (app.state.autoSection ? 'auto' : '')) })));
  section.addEventListener('change', () => {
    const axis = section.value;
    if (!axis || axis === 'auto') { commit((s) => { s.section = null; s.autoSection = axis === 'auto'; }); return; }
    const i = AXES.indexOf(axis);
    // 預設通過第一個軸向與剖面平行的孔,否則取中間
    const center = (bbox.min[i] + bbox.max[i]) / 2;
    const hole = features.holes.filter((h) => h.axis !== axis).sort((a, b) => Math.abs(a.start[i] - center) - Math.abs(b.start[i] - center))[0];
    const at = hole ? hole.start[i] : center;
    commit((s) => { s.section = { axis, at }; });
  });
  panel.append(el('h3', { textContent: '剖視圖' }), section);
  if (!app.state.section && app.state.autoSection) {
    const axis = app.snap.section?.axis;
    const text = axis ? `目前自動使用${{ y: '前視圖', x: '右視圖', z: '上視圖' }[axis]}${app.snap.section.parts ? '階梯' : ''}剖面` : '這個零件不需要剖面';
    panel.append(el('p', { className: 'note', id: 'autoNote', textContent: text }));
  }
  if (app.state.section && app.state.section.axis !== 'z') renderStepChooser(panel);
  const zoom = el('input', { type: 'checkbox', id: 'autoDetail', checked: app.state.autoDetail });
  zoom.addEventListener('change', () => commit((s) => {
    s.autoDetail = zoom.checked;
    // 重新開啟時,之前刪掉的放大圖也一併回來
    if (zoom.checked) for (const id of Object.keys(s.overrides)) if (id.startsWith('auto:')) delete s.overrides[id];
  }));
  panel.append(el('label', { title: '太小的特徵自動圈選放大,相關尺寸移到放大圖' }, '自動局部放大', zoom));
  if (app.state.section && !app.state.section.parts) {
    const i = AXES.indexOf(app.state.section.axis);
    panel.append(el('label', {}, '剖切位置', lengthInput(app.state.section.at - bbox.min[i], (v) => commit((s) => { s.section.at = bbox.min[i] + v; }), { id: 'sectionAt' })));
  }

  if (features.inclined.length) {
    panel.append(el('h3', { textContent: `斜面輔助視圖 (${features.inclined.length})` }));
    features.inclined.forEach((face, i) => {
      const button = el('button', { textContent: `斜面 ${i + 1}:${len(face.w)}×${len(face.h)},${fmt(face.tilt)}°`, className: 'aux', disabled: app.state.notes.some((n) => n.type === 'aux' && n.key === face.key) });
      button.onclick = () => addAux(face);
      panel.append(button);
    });
  }

  panel.append(el('h3', { textContent: `孔 (${features.holes.length},單位 ${unit})` }));
  features.holes.forEach((h, n) => {
    const box = el('div', { className: 'hole' });
    box.addEventListener('pointerenter', () => viewer.highlight(h));
    box.addEventListener('pointerleave', () => viewer.highlight(null));
    box.append(el('b', { textContent: `孔 ${n + 1} · ${h.axis ? `${h.axis.toUpperCase()} 向` : '斜向'} · ${h.through ? '通孔' : '盲孔/沉頭'}` }));
    if (!h.editable) box.append(el('p', { className: 'note', textContent: '此孔端面不是平面、與其他孔相交或為斜向,無法修改。' }));
    else {
      const grid = el('div', { className: 'grid' });
      grid.append('直徑', lengthInput(h.radius * 2, (v) => v > 0 && addStep([holeOp(h, { newRadius: v / 2 })]), { id: `hole${n}-d` }));
      if (h.through) grid.append('深度', el('input', { value: len(h.depth), disabled: true }));
      else grid.append('深度', lengthInput(h.depth, (v) => v > 0 && addStep([holeOp(h, { newDepth: v })])));
      AXES.forEach((axis, i) => {
        if (axis === h.axis) return;
        const at = h.start[i] - bbox.min[i];
        grid.append(`位置 ${axis.toUpperCase()}`, lengthInput(at, (v) => addStep(moveOps([h.id], axis, v - at)), { id: `hole${n}-${axis}` }));
      });
      box.append(grid);
    }
    panel.append(box);
  });
}
/** 刪除 / 還原視圖;刪除的視圖上的尺寸改標到其他視圖 */
function viewList() {
  const hidden = app.state.hiddenViews || [];
  const box = el('div', { id: 'viewList' }, el('h3', { textContent: '視圖' }));
  for (const [name, title] of [['front', '前視圖'], ['top', '上視圖'], ['right', '右視圖'], ['iso', '立體圖']]) {
    const off = hidden.includes(name);
    const button = el('button', { textContent: off ? '還原' : '刪除', id: `view-${name}` });
    button.disabled = !off && ORTHO.includes(name) && ORTHO.filter((v) => !hidden.includes(v)).length === 1;
    button.onclick = () => {
      // 換了視圖的尺寸,原本拖曳的位置不適用
      const ids = app.dims.filter((d) => d.view === name || d.moved).map((d) => d.id);
      commit((s) => {
        for (const id of ids) if (s.overrides[id]?.drag) s.overrides[id] = { ...s.overrides[id], drag: undefined };
        s.hiddenViews = off ? hidden.filter((v) => v !== name) : [...hidden, name];
      });
    };
    // 立體圖本來就不畫虛線
    box.append(el('label', {}, off ? `${title} (已刪除)` : title, ...(off ? [] : [...(name === 'iso' ? [] : [dashBox(name)]), pageSelect(name)]), button));
  }
  // 使用者新增的視圖
  const extras = app.state.extraViews || [];
  for (const [i, v] of extras.entries()) {
    const remove = el('button', { textContent: '刪除', className: 'removeView' });
    remove.onclick = () => commit((s) => {
      // 從它投影出來的視圖一起刪
      const gone = new Set([v.id]);
      for (const x of extras) if (gone.has(x.parent)) gone.add(x.id);
      // 上面的手動尺寸改標到主視圖
      releaseDims(s, [...gone]);
      for (const id of gone) setPage(s, id, 1);
      s.extraViews = s.extraViews.filter((x) => !gone.has(x.id));
      for (const id of gone) delete s.offsets[`view:${id}`];
    });
    box.append(el('label', {}, `${viewTitle(v, extras)} #${i + 1}`, ...(hasDashes(v.id) ? [dashBox(v.id)] : []), pageSelect(v.id), remove));
    if (app.drawn.crowded?.includes(v.id)) box.append(el('p', { className: 'warn', textContent: '這一頁放不下這個視圖,可改到其他頁。' }));
  }
  const all = (id, textContent, show) => el('button', { id, textContent, onclick: () => commit((s) => {
    s.dashes = Object.fromEntries(['front', 'top', 'right', ...extras.map((v) => v.id)].map((v) => [v, show]));
  }) });
  box.append(el('div', { className: 'row' }, el('span', { textContent: '虛線:' }), all('dashAll', '全部顯示', true), all('dashNone', '全部隱藏', false)));
  const kind = el('select', { id: 'addKind' }, ...Object.entries(EXTRA_KINDS).map(([value, textContent]) => el('option', { value, textContent })));
  const angle = (id, value) => el('input', { id, type: 'number', step: 15, value });
  const az = angle('addAz', 45);
  const tilt = angle('addEl', 30);
  const angles = el('div', { hidden: true }, el('label', {}, '方位角 (°)', az), el('label', {}, '仰角 (°)', tilt));
  kind.addEventListener('change', () => { angles.hidden = kind.value !== 'custom'; });
  const add = el('button', { textContent: '新增', id: 'addView' });
  add.onclick = () => {
    const view = { id: `x${Date.now().toString(36)}`, kind: kind.value };
    if (view.kind === 'custom') Object.assign(view, { az: Number(az.value) || 0, el: Math.max(-90, Math.min(90, Number(tilt.value) || 0)) });
    commitView(view);
  };
  const projected = el('button', { textContent: '投影視圖 (在圖面上點選)', id: 'addProjected', onclick: () => setMode('proj') });
  const section = el('button', { textContent: '剖面視圖 (在圖面上畫剖切線)', id: 'addSection', onclick: () => setMode('sec') });
  const auto = el('input', { type: 'checkbox', id: 'addDims', checked: app.state.dimStyle.addDims !== false });
  auto.addEventListener('change', () => commit((s) => { s.dimStyle = { ...s.dimStyle, addDims: auto.checked }; }));
  if (app.dups?.size) box.prepend(el('p', { className: 'warn', id: 'dupNote', textContent: `有 ${app.dups.size} 個重複定義的尺寸 (紅色)。點該尺寸可改為參考尺寸或刪除。` }));
  box.append(section, el('label', {}, '新增視圖自動標尺寸', auto));
  box.append(projected, el('label', {}, '新增視圖', kind), angles, add);
  return box;
}
/** 這個視圖有虛線可以顯示 (立體及斜看的視圖沒有) */
function hasDashes(id) {
  return Boolean(app.snap.extras?.find((x) => x.id === id)?.geo.hidden.length);
}
/** 單一視圖的虛線開關;沒設定過的依「組合圖不畫虛線」 */
function dashBox(id) {
  const fallback = !(app.state.dimStyle.hideAsm && app.snap.features.parts.length > 1);
  const n = el('input', { type: 'checkbox', id: `dash-${id}`, checked: app.state.dashes?.[id] ?? fallback });
  n.addEventListener('change', () => commit((s) => { s.dashes = { ...s.dashes, [id]: n.checked }; }));
  return el('span', { className: 'dash', title: '顯示虛線 (隱藏線)' }, n, '虛線');
}
/** 視圖放在哪一頁 */
function pageSelect(id) {
  const count = pageCount(app.state);
  const n = el('select', { className: 'viewPage', id: `page-${id}`, title: '放在哪一頁' }, ...Array.from({ length: Math.min(9, count + 1) }, (_, k) => el('option', { value: k + 1, textContent: `第 ${k + 1} 頁`, selected: k + 1 === pageOf(app.state, id) })));
  n.addEventListener('change', () => {
    const no = Number(n.value);
    app.page = no;
    commit((s) => setPage(s, id, no));
  });
  return n;
}
/** 視圖比例:三視圖連動,立體圖獨立 */
function scaleBox() {
  const box = el('div', { id: 'scaleBox' }, el('h3', { textContent: '視圖比例' }));
  const { views, W, H } = app.drawn;
  for (const [key, name, view] of [['main', '三視圖 (連動)', views.front], ['iso', '立體圖', views.iso]]) {
    const value = app.state.viewScale?.[key] || 0;
    const n = el('select', { id: `scale-${key}` }, ...[0, ...SCALES].map((s) => el('option', { value: s, textContent: s ? ratio(s) : `自動${value ? '' : ` (${ratio(Math.round(view.scale * 100) / 100)})`}`, selected: s === value })));
    n.addEventListener('change', () => commit((s) => {
      s.viewScale = { ...s.viewScale, [key]: Number(n.value) || null };
    }));
    box.append(el('label', {}, name, n));
  }
  const spill = Object.values(views).some((v) => !v.off && (v.x < 10 || v.y < 10 || v.x + v.w * v.scale > W - 10 || v.y + v.h * v.scale > H - 10));
  if (spill) box.append(el('p', { className: 'warn', textContent: '視圖超出圖框,請改小比例、拖曳視圖或換大一號圖紙。' }));
  return box;
}
/** 標註樣式:字高、小數位、單位、標法,以及快速模式 */
function styleBox() {
  const style = app.state.dimStyle;
  const box = el('details', { id: 'styleBox', open: styleOpen }, el('summary', { textContent: '標註樣式' }));
  box.addEventListener('toggle', () => { styleOpen = box.open; });
  const set = (key, value) => commit((s) => { s.dimStyle = { ...s.dimStyle, [key]: value }; });
  const choose = (key, name, options) => {
    const n = el('select', { id: `style-${key}` }, ...options.map(([value, textContent]) => el('option', { value, textContent, selected: value === style[key] })));
    n.addEventListener('change', () => set(key, typeof style[key] === 'number' ? Number(n.value) : n.value));
    box.append(el('label', {}, name, n));
  };
  const toggle = (id, name, checked, change) => {
    const n = el('input', { type: 'checkbox', id, checked });
    n.addEventListener('change', () => change(n.checked));
    box.append(el('label', {}, name, n));
  };
  choose('h', '字高', [2.5, 3.2, 3.5, 4, 5].map((v) => [v, `${v} mm`]));
  choose('decimals', '小數位', [0, 1, 2, 3, 4].map((v) => [v, `${v} 位`]));
  toggle('style-asm', '組合圖只標外形與件號', style.asm, (v) => set('asm', v));
  toggle('style-hideAsm', '組合圖不畫虛線', style.hideAsm, (v) => commit((s) => { s.dimStyle = { ...s.dimStyle, hideAsm: v }; s.dashes = {}; }));
  toggle('style-tol', '附 ISO 2768 公差表', style.tolTable, (v) => set('tolTable', v));
  toggle('style-pcd', '均佈孔標 PCD', style.pcd, (v) => set('pcd', v));
  toggle('style-sym', '對稱件由中心標註', style.sym, (v) => set('sym', v));
  toggle('fastMode', '快速模式 (近似線條)', app.state.fast, (v) => commit((s) => { s.fast = v; }));
  return box;
}
let styleOpen = false;

/** 階梯剖面:勾選要通過的孔,剖切線依序經過它們 */
function renderStepChooser(panel) {
  const { axis } = app.state.section;
  const ai = AXES.indexOf(axis);
  const ui = axis === 'y' ? 0 : 1;
  const { bbox, features } = app.snap;
  const holes = features.holes.filter((h) => h.axis && h.axis !== axis);
  if (holes.length < 2) return;
  const chosen = new Set(app.state.section.through || []);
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
    box.append(el('label', { className: 'check' }, check, `孔 ${n}:X ${len(h.start[0] - bbox.min[0])},Y ${len(h.start[1] - bbox.min[1])},⌀${len(h.radius * 2)}`));
  });
  panel.append(box);
}
