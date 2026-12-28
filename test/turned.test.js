// 車削軸件:各段直徑與階長都要標
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, makeCylinder } from 'replicad';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { autoDims, label } from '../src/drawing.js';
import { samplePart } from '../src/sample.js';
import { turned } from '../src/turned.js';

before(init);
const seg = (x0, x1, r) => makeCylinder(r, x1 - x0, [x0, 0, 0], [1, 0, 0]);
const shaft = () => {
  let s = seg(0, 58, 3);
  for (const part of [seg(58, 59, 3.485), seg(59, 60.2, 2.5), seg(60.2, 61.4, 2.2), seg(61.4, 62, 2.9), seg(62, 67.84, 2.4)]) s = s.fuse(part);
  return s.cut(makeBox([0, -5, 2.06], [26, 5, 5])).cut(makeBox([26, -5, 2.3], [35, 5, 5])).simplify();
};

test('階梯軸標出各段直徑與由端面起算的長度', () => {
  const dims = autoDims(new Model(shaft()).snapshot([]), { style: { decimals: 2, unit: 'mm' } });
  const texts = dims.map((d) => label(d));
  for (const d of ['⌀6', '⌀6.97', '⌀5', '⌀4.4', '⌀5.8', '⌀4.8']) assert.ok(texts.includes(d), `${d}: ${texts}`);
  for (const l of ['26', '35', '58', '59', '60.2', '61.4', '62', '67.84']) assert.ok(texts.includes(l), `${l}: ${texts}`);
  assert.equal(dims.filter((d) => d.kind === 'dia').length, 0); // 不再另外用引線重複標
  assert.equal(texts.filter((t) => t === '6.97').length, 0);
  assert.equal(dims.filter((d) => d.id.startsWith('lvl:z')).length, 2, '扁位高度')
});

test('一般板件不當成車削件', () => {
  const snap = new Model(samplePart()).snapshot([]);
  assert.equal(turned(snap.features, snap.bbox), null);
});
