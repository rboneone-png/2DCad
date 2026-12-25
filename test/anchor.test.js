// 移動孔、改外形後,手動尺寸要跟著走
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, makeCylinder } from 'replicad';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { snapData } from '../src/snap.js';
import { valueOf, autoDims } from '../src/drawing.js';
import { followManual, followTip, rotateAnnotations } from '../src/anchor.js';

before(init);
const plate = () => makeBox([0, 0, 0], [100, 60, 10]).cut(makeCylinder(4, 10, [40, 45, 0])).cut(makeCylinder(4, 10, [40, 12, 0]));
const follow = (m, snap) => followManual(m, snap, snapData(snap.views[m.view]));
const move = (snap, move3) => {
  const h = snap.features.holes.find((x) => x.start[1] === 45);
  return { type: 'hole', at: h.start, radius: h.radius, move: move3 };
};

test('孔移動後,量到孔中心的手動尺寸跟著更新', () => {
  const model = new Model(plate());
  const snap = model.snapshot([]);
  const manual = { id: 'm1', view: 'top', kind: 'v', p1: [40, 0], p2: [40, 45] };
  assert.equal(valueOf(follow(manual, snap)), 45);
  const after = model.snapshot([[move(snap, [15, -10, 0])]]);
  const d = follow(manual, after);
  assert.equal(valueOf(d), 35);
  assert.deepEqual(d.p2, [55, 35]);
  assert.equal(d.stale, false);
  // 復原也回得去
  assert.equal(valueOf(follow(manual, model.snapshot([]))), 45);
});

test('直徑尺寸與引線跟著孔;改外形時邊到邊尺寸跟著變', () => {
  const model = new Model(plate());
  const snap = model.snapshot([]);
  const dia = { id: 'm2', view: 'top', kind: 'dia', c: [40, 45], r: 4 };
  const width = { id: 'm3', view: 'top', kind: 'h', p1: [0, 0], p2: [100, 0] };
  const note = { id: 't1', tip: { view: 'top', uv: [44, 45] } };
  follow(dia, snap); follow(width, snap); followTip(note, snap, snapData(snap.views.top));
  const h = snap.features.holes.find((x) => x.start[1] === 45);
  const after = model.snapshot([[{ type: 'hole', at: h.start, radius: 4, newRadius: 6 }], [{ type: 'stretch', axis: 'x', from: 0, to: 100, delta: 20 }]]);
  assert.equal(follow(dia, after).r, 6);
  assert.equal(valueOf(follow(width, after)), 120);
  assert.deepEqual(followTip(note, after, snapData(after.views.top)).tip.uv, [46, 45]);
});

test('自動尺寸也跟著孔移動', () => {
  const model = new Model(plate());
  const snap = model.snapshot([]);
  const after = model.snapshot([[move(snap, [0, -10, 0])]]);
  const values = autoDims(after).filter((d) => d.link?.type === 'holepos' && d.link.axis === 'y').map(valueOf);
  assert.deepEqual(values.sort((a, b) => a - b), [12, 35]);
});

test('轉向後手動尺寸與引線跟著轉到對應視圖', () => {
  const model = new Model(plate());
  const start = model.snapshot([]);
  const state = () => ({
    manual: [
      { id: 'm1', view: 'top', kind: 'v', p1: [40, 0], p2: [40, 45] },
      { id: 'm2', view: 'top', kind: 'h', p1: [0, 0], p2: [100, 0] },
      { id: 'm3', view: 'top', kind: 'dia', c: [40, 45], r: 4 },
      { id: 'm4', view: 'front', kind: 'v', p1: [0, 0], p2: [0, 10] },
    ],
    notes: [{ id: 't1', type: 'leader', p: [50, 50], tip: { view: 'top', uv: [44, 45] } }],
    overrides: { m1: { tol: '±0.1', drag: [3, 3] }, 'ov:x': { tol: '±1' } },
  });
  for (const axis of ['x', 'y', 'z']) {
    const s = state();
    const values = s.manual.map((m) => (m.c ? m.r : valueOf(m)));
    const steps = [];
    let snap = start;
    // 連轉四次回到原位,每一步尺寸值不變且仍落在圖形上
    for (let i = 0; i < 4; i++) {
      rotateAnnotations(s, axis);
      steps.push([{ type: 'rotate', axis }]);
      snap = model.snapshot(steps);
      const now = s.manual.map((m) => follow(m, snap));
      assert.deepEqual(now.map((d) => Math.round((d.c ? d.r : valueOf(d)) * 1000) / 1000), values, `${axis} ${i}`);
      assert.deepEqual(now.map((d) => d.stale), [false, false, false, false], `${axis} ${i}`);
      assert.equal(followTip(s.notes[0], snap, snapData(snap.views[s.notes[0].tip.view])).stale, false, `${axis} ${i}`);
    }
    assert.deepEqual(s.overrides, { m1: { tol: '±0.1' }, 'ov:x': { tol: '±1' } });
    assert.deepEqual(s.manual.map((m) => m.view), ['top', 'top', 'top', 'front']);
  }
});
