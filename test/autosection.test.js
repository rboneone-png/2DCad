import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, makeCylinder } from 'replicad';
import { init, samplePart } from './setup.js';
import { Model } from '../src/model.js';

before(init);
const auto = (shape) => new Model(shape).snapshot([], null, 0, true);
const plate = () => makeBox([0, 0, 0], [100, 60, 10]);
const hole = (s, x, y, depth, r = 4) => s.cut(makeCylinder(r, depth, [x, y, 10 - depth]));

test('只有通孔的平板不剖', () => {
  assert.equal(auto(hole(hole(plate(), 20, 30, 10), 80, 30, 10)).section, null);
});

test('沉頭孔:剖面通過它', () => {
  const snap = auto(samplePart());
  assert.equal(snap.section.axis, 'y');
  assert.equal(snap.section.at, 30);
  assert.ok(snap.views.front.cut.length > 0);
  assert.equal(snap.views.front.hidden.length, 0);
});

test('兩個盲孔不在同一直線:階梯剖面', () => {
  const { section } = auto(hole(hole(plate(), 20, 15, 5), 80, 45, 5));
  assert.equal(section.axis, 'y');
  assert.deepEqual(section.parts.map((p) => p.at), [15, 45]);
});

test('盲口袋要剖,凸台不用', () => {
  const pocket = auto(plate().cut(makeBox([30, 20, 4], [60, 40, 20])));
  assert.ok(pocket.section);
  assert.equal(pocket.features.outlines[0].blind, true);
  const pad = auto(plate().fuse(makeBox([30, 20, 10], [60, 40, 15])).simplify());
  assert.equal(pad.section, null);
});

test('圓形零件的內孔要剖', () => {
  const { section } = auto(makeCylinder(20, 30).cut(makeCylinder(8, 30)).simplify());
  assert.ok(section && section.axis !== 'z', JSON.stringify(section));
});

test('手動指定優先;沒開自動就不剖', () => {
  const model = new Model(samplePart());
  assert.equal(model.snapshot([], { axis: 'x', at: 40 }, 0, true).section.axis, 'x');
  assert.equal(model.snapshot([]).section, null);
});
