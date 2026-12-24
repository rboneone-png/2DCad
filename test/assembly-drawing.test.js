import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, makeCylinder, makeCompound } from 'replicad';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { autoDims, sheet } from '../src/drawing.js';
import { DEFAULT_STYLE } from '../src/units.js';

before(init);

test('組合圖只標外形,件號與零件表照舊;可關閉', () => {
  const plate = makeBox([0, 0, 0], [100, 60, 10]).cut(makeCylinder(5, 10, [20, 20, 0]));
  const pin = makeCylinder(8, 30, [60, 30, 10]);
  const snap = new Model(makeCompound([plate, pin])).snapshot([]);
  const dims = autoDims(snap, { style: DEFAULT_STYLE });
  assert.deepEqual(dims.map((d) => d.id).sort(), ['ov:x', 'ov:y', 'ov:z']);
  const out = sheet({ views: snap.views, dims, overrides: {}, paper: 'A3', title: {}, features: snap.features, bbox: snap.bbox, style: DEFAULT_STYLE });
  assert.equal(out.rows.length, 2);
  assert.ok(autoDims(snap, { style: { ...DEFAULT_STYLE, asm: false } }).length > 3);
});

test('單一零件不受影響', () => {
  const plate = makeBox([0, 0, 0], [100, 60, 10]).cut(makeCylinder(5, 10, [20, 20, 0]));
  assert.ok(autoDims(new Model(plate).snapshot([]), { style: DEFAULT_STYLE }).some((d) => d.kind === 'dia'));
});
