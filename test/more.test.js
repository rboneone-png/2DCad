import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, makeCylinder } from 'replicad';
import { init, samplePart } from './setup.js';
import { Model } from '../src/model.js';
import { autoDims, label } from '../src/drawing.js';

before(init);

test('倒角與側向孔', () => {
  let s = makeBox([0, 0, 0], [50, 40, 30]).chamfer(3, (e) => e.inDirection('Z'));
  s = s.cut(makeCylinder(5, 40, [25, 0, 15], [0, 1, 0])).cut(makeCylinder(3, 50, [0, 20, 5], [1, 0, 0]));
  const m = new Model(s);
  const dims = autoDims(m.snapshot([]));
  const texts = dims.map((d) => label(d));
  assert.ok(texts.includes('4×C3'), texts.join());
  assert.ok(dims.some((d) => d.view === 'front' && label(d) === '⌀10'), texts.join());
  assert.ok(dims.some((d) => d.view === 'right' && label(d) === '⌀6'), texts.join());
  const hole = m.build([]).features.holes.find((h) => h.axis === 'y');
  const moved = m.build([[{ type: 'hole', at: hole.start, radius: 5, move: [4, 0, 0] }]]).features.holes.find((h) => h.id === hole.id);
  assert.equal(moved.start[0], 29);
});

test('轉向後尺寸跟著換方向', () => {
  const m = new Model(samplePart());
  const snap = m.snapshot([[{ type: 'rotate', axis: 'x' }]]);
  assert.deepEqual(snap.bbox.max.map((v, i) => Math.round(v - snap.bbox.min[i])), [100, 18, 60]);
  assert.ok(autoDims(snap).some((d) => d.view === 'front' && d.kind === 'dia'));
});
