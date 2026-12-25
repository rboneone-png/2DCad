// 改模型後公差要跟著原本的特徵
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, makeCylinder } from 'replicad';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { autoDims, valueOf } from '../src/drawing.js';
import { snapData } from '../src/snap.js';
import { followManual, rotateAnnotations } from '../src/anchor.js';
import { carryAnnotations } from '../src/carry.js';
import { samplePart } from '../src/sample.js';

before(init);
const style = { decimals: 2, unit: 'mm', pcd: true, sym: true };
const blank = (overrides) => ({ steps: [], overrides, manual: [], notes: [], dimStyle: style, holeTable: false });

/** 套用一步修改,回傳新狀態與「有公差的尺寸」清單 */
function edit(model, state, ops) {
  const was = model.snapshot(state.steps);
  const next = structuredClone(state);
  next.steps.push(ops);
  if (ops[0].type === 'rotate') rotateAnnotations(next, ops[0].axis);
  const now = model.snapshot(next.steps);
  carryAnnotations(state, next, was, now);
  const manual = next.manual.map((m) => followManual(m, now, snapData(now.views[m.view])));
  const dims = [...autoDims(now, { style }), ...manual].filter((d) => next.overrides[d.id]?.tol);
  return { state: next, dims: dims.map((d) => ({ ...d, tol: next.overrides[d.id].tol })) };
}
const summary = (dims) => dims.map((d) => `${d.tol} ${d.kind} ${d.kind === 'dia' || d.kind === 'r' ? d.r : valueOf(d)}`).sort();
const holeAt = (model, state, x, y) => model.snapshot(state.steps).features.holes.find((h) => h.start[0] === x && h.start[1] === y);

test('對稱孔距變成不對稱時,公差留在同樣那兩個孔之間;改回來也回得去', () => {
  const model = new Model(samplePart());
  const state = blank({ 'sym:top:v:1': { tol: '±0.05' } });
  const h = holeAt(model, state, 90, 50); // 對稱孔距的尺寸線拉在右側那兩孔上
  const moved = edit(model, state, [{ type: 'hole', at: h.start, radius: 4, move: [0, -15, 0] }]);
  assert.equal(moved.dims.length, 1);
  assert.equal(moved.dims[0].kind, 'v');
  assert.equal(valueOf(moved.dims[0]), 25); // 10 → 35
  assert.equal(moved.dims[0].stale, false);
  const back = holeAt(model, moved.state, 90, 35);
  const again = edit(model, moved.state, [{ type: 'hole', at: back.start, radius: 4, move: [0, 15, 0] }]);
  assert.deepEqual(summary(again.dims), ['±0.05 v 40']);
  assert.deepEqual(again.state.manual, []);
});

test('拉長後外形公差跟著新的數值', () => {
  const model = new Model(samplePart());
  const state = blank({ 'ov:x': { tol: '±0.2' }, 'dia:1': { tol: 'H7' } });
  const out = edit(model, state, [{ type: 'stretch', axis: 'x', from: 0, to: 100, delta: 20 }]);
  assert.deepEqual(summary(out.dims), ['H7 dia 4', '±0.2 h 120']);
});

test('有兩種圓角時,改其中一種不會讓公差套到另一種', () => {
  const shape = makeBox([0, 0, 0], [100, 60, 10])
    .fillet(3, (e) => e.inDirection('Z').containsPoint([0, 0, 5]))
    .fillet(6, (e) => e.inDirection('Z').containsPoint([100, 0, 5]));
  const model = new Model(shape);
  const snap = model.snapshot([]);
  const rads = autoDims(snap, { style }).filter((d) => d.kind === 'r');
  assert.equal(rads.length, 2);
  const state = blank(Object.fromEntries(rads.map((d) => [d.id, { tol: `R${d.r}` }])));
  for (const [from, to] of [[3, 8], [6, 2]]) {
    const ops = snap.features.fillets.filter((f) => f.radius === from).map((f) => ({ type: 'fillet', point: f.point, radius: from, newRadius: to }));
    const out = edit(model, state, ops);
    const other = from === 3 ? 6 : 3;
    assert.deepEqual(summary(out.dims), [`R${from} r ${to}`, `R${other} r ${other}`].sort());
  }
});

test('轉向後公差仍在相同的量測上', () => {
  const model = new Model(samplePart());
  let state = blank({ 'ov:x': { tol: 'X' }, 'ov:y': { tol: 'Y' }, 'ov:z': { tol: 'Z' }, 'rad:0': { tol: 'R' }, 'sym:top:v:1': { tol: 'S' } });
  const expected = ['R r 6', 'S v 40', 'X h 100', 'Y v 60', 'Z v 18'];
  const values = (dims) => dims.map((d) => `${d.tol} ${d.kind === 'r' ? d.r : valueOf(d)}`).sort();
  const start = expected.map((s) => s.replace(/ [rhv] /, ' '));
  for (const axis of ['z', 'z', 'z', 'z', 'x', 'x', 'x', 'x']) {
    const out = edit(model, state, [{ type: 'rotate', axis }]);
    state = out.state;
    assert.deepEqual(values(out.dims), start, `${axis} 第 ${state.steps.length} 步`);
  }
});
