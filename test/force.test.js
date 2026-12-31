import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSphere, measureVolume } from 'replicad';
import { init } from './setup.js';
import { stretch, bbox } from '../src/kernel.js';
import { Model } from '../src/model.js';
import { samplePart } from '../src/sample.js';

await init();
const width = (shape) => { const b = bbox(shape); return b.max[0] - b.min[0]; };
const op = (delta, force) => ({ type: 'stretch', axis: 'x', from: -10, to: 10, delta, force });

test('沒有固定截面時,同意強制修改才改形狀', () => {
  const ball = makeSphere(10);
  assert.throws(() => stretch(ball, op(4)), /沒有固定截面/);
  for (const delta of [4, -4]) {
    const res = stretch(ball, op(delta, true));
    assert.ok(Math.abs(width(res.shape) - 20 - delta) < 0.05, `${width(res.shape)}`);
    assert.match(res.warning, /強制修改/);
    assert.equal(measureVolume(res.shape) > measureVolume(ball), delta > 0);
  }
  assert.throws(() => stretch(ball, op(-20, true)), /必須大於 0/);
});

test('強制縮短切掉孔時明確提醒', () => {
  const model = new Model(samplePart());
  const before = model.snapshot([]);
  const after = model.snapshot([[{ type: 'stretch', axis: 'x', from: 0, to: 100, delta: -40, force: true }]]);
  assert.ok(after.features.holes.length < before.features.holes.length);
  assert.ok(after.warnings.some((w) => /切掉了 \d+ 個孔/.test(w)), after.warnings.join());
});
