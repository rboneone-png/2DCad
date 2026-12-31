import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, makeCylinder, makeSphere, measureVolume, draw } from 'replicad';
import { init } from './setup.js';
import { features, editHole } from '../src/kernel.js';

await init();

const box = () => makeBox([-30, -30, 0], [30, 30, 30]);
const near = (shape, want, label) => assert.ok(Math.abs(measureVolume(shape) - measureVolume(want)) < 0.05, `${label}: ${measureVolume(shape)} / ${measureVolume(want)}`);
const hole = (shape, radius) => features(shape).holes.find((h) => Math.abs(h.radius - radius) < 1e-3);
const edit = (shape, radius, change) => {
  const h = hole(shape, radius);
  return editHole(shape, { at: h.start, radius: h.radius, ...change });
};

test('沉頭孔底下接盲孔:改沉頭孔,下面的孔原樣保留', () => {
  // 沉頭 ⌀16 深 depth,下面 ⌀4 盲孔,孔底固定在 Z=17
  const make = (radius, depth) => box().cut(makeCylinder(radius, depth, [0, 0, 30 - depth])).cut(makeCylinder(2, 13 - depth, [0, 0, 17])).simplify();
  const part = make(8, 3);
  near(edit(part, 8, { newRadius: 9 }).shape, make(9, 3), '改直徑');
  near(edit(part, 8, { newDepth: 6 }).shape, make(8, 6), '改深');
  near(edit(part, 8, { newDepth: 1 }).shape, make(8, 1), '改淺');
  assert.match(edit(part, 8, { newRadius: 9 }).warning, /保持原尺寸/);
});

test('淺沉頭接尖底盲孔', () => {
  const tip = 2 / Math.tan((59 * Math.PI) / 180);
  const drill = draw([0, 31]).lineTo([2, 31]).lineTo([2, 27]).lineTo([0, 27 - tip]).close().sketchOnPlane('XZ').revolve([0, 0, 1]);
  const make = (radius) => box().cut(makeCylinder(radius, 0.2, [0, 0, 29.8])).cut(drill.clone()).simplify();
  near(edit(make(7.95), 7.95, { newRadius: 9 }).shape, make(9), '改沉頭直徑');
});

test('球形底的孔可以改直徑和移動', () => {
  const make = (x) => box().cut(makeCylinder(4, 12, [x, 0, 18])).cut(makeSphere(4).translate([x, 0, 18])).simplify();
  const part = make(0);
  const wider = edit(part, 4, { newRadius: 5 });
  near(wider.shape, part.cut(makeCylinder(5, 12, [0, 0, 18])), '改直徑');
  near(edit(part, 4, { move: [8, 0, 0] }).shape, make(8), '移動');
});
