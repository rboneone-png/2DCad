// 拖曳視圖與球標
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { sheet, autoDims } from '../src/drawing.js';
import { samplePart } from '../src/sample.js';
import { balloons } from '../src/views.js';

before(init);
const draw = (offsets) => {
  const snap = new Model(samplePart()).snapshot([]);
  return sheet({ views: snap.views, dims: autoDims(snap), overrides: {}, paper: 'A3', title: {}, features: snap.features, bbox: snap.bbox, offsets });
};

test('視圖移動時維持投影對齊', () => {
  const a = draw({}).views;
  const b = draw({ 'view:front': [5, 7], 'view:top': [99, 3], 'view:right': [4, 99], 'view:iso': [-8, -9] }).views;
  const delta = (k) => [b[k].x - a[k].x, b[k].y - a[k].y].map(Math.round);
  assert.deepEqual(delta('front'), [5, 7]);
  assert.deepEqual(delta('top'), [5, 10]);
  assert.deepEqual(delta('right'), [9, 7]);
  assert.deepEqual(delta('iso'), [-8, -9]);
});

test('視圖名稱可單獨移動', () => {
  const at = (offsets, name) => draw(offsets).prims.find((p) => p.label === name).p;
  for (const name of ['front', 'top', 'right', 'iso']) {
    const [a, b] = [at({}, name), at({ [`label:${name}`]: [7, -5] }, name)];
    assert.deepEqual([b[0] - a[0], b[1] - a[1]].map(Math.round), [7, -5], name);
  }
});

test('球標可移動,引線起點仍在零件上', () => {
  const iso = { x: 0, y: 0, lo: [0, 0], w: 10, h: 10, scale: 1 };
  const rows = [{ no: 1, key: 'k', part: { min: [0, 0, 0], max: [2, 2, 2] } }];
  const at = (v, p) => p;
  const [l0, c0] = balloons(rows, iso, at);
  const [l1, c1] = balloons(rows, iso, at, { 'bal:k': [10, -4] });
  assert.deepEqual(l1.a, l0.a);
  assert.deepEqual([c1.c[0] - c0.c[0], c1.c[1] - c0.c[1]].map(Math.round), [10, -4]);
  assert.equal(c1.balloon, 'k');
});
