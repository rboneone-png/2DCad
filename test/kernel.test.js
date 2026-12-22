import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { measureVolume } from 'replicad';
import { init, samplePart } from './setup.js';
import { bbox, features, applyOp, loadStep, project, trimHidden } from '../src/kernel.js';

let part;
before(async () => { await init(); part = samplePart(); });

const hole = (s, x, y, r) => features(s).holes.find((h) => Math.abs(h.start[0] - x) < 0.01 && Math.abs(h.start[1] - y) < 0.01 && Math.abs(h.radius - r) < 0.01);
const close = (a, b, tol = 0.5) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

test('STEP 往返並辨識特徵', async () => {
  const s = await loadStep(part.blobSTEP());
  assert.deepEqual(bbox(s).max.map(Math.round), [100, 60, 18]);
  const f = features(s);
  assert.equal(f.holes.length, 6);
  assert.equal(f.holes.filter((h) => h.through).length, 5);
  assert.equal(f.bosses.length, 1);
  assert.equal(f.fillets.length, 4);
});

test('改孔徑', () => {
  const { shape, warning } = applyOp(part, { type: 'hole', at: hole(part, 10, 10, 4).start, radius: 4, newRadius: 5 });
  assert.equal(warning, null);
  assert.ok(hole(shape, 10, 10, 5));
  close(measureVolume(part) - measureVolume(shape), Math.PI * 9 * 10);
});

test('移動沉頭孔 (同軸一起移)', () => {
  const { shape } = applyOp(part, { type: 'hole', at: hole(part, 40, 30, 8).start, radius: 8, move: [-10, 5, 0] });
  assert.ok(hole(shape, 30, 35, 8));
  assert.ok(hole(shape, 30, 35, 4));
  assert.equal(features(shape).holes.length, 6);
  close(measureVolume(shape), measureVolume(part));
});

test('改盲孔深度', () => {
  const { shape } = applyOp(part, { type: 'hole', at: hole(part, 40, 30, 8).start, radius: 8, newDepth: 6 });
  close(features(shape).holes.find((h) => h.radius === 8).depth, 6, 0.01);
});

test('孔移出零件會警告或拒絕', () => {
  const op = { type: 'hole', at: hole(part, 10, 10, 4).start, radius: 4, move: [-9, 0, 0] };
  assert.match(applyOp(part, op).warning, /超出/);
});

test('改長、寬、厚度', () => {
  for (const [axis, i, from, to, delta] of [['x', 0, 0, 100, 20], ['x', 0, 0, 100, -10], ['y', 1, 0, 60, 15], ['z', 2, 0, 10, 5], ['z', 2, 0, 10, -1.5]]) {
    const { shape } = applyOp(part, { type: 'stretch', axis, from, to, delta });
    close(bbox(shape).max[i], bbox(part).max[i] + delta, 0.01);
    assert.equal(features(shape).holes.length, 6, `${axis} ${delta}`);
  }
});

test('不合理的修改會拒絕', () => {
  assert.throws(() => applyOp(part, { type: 'stretch', axis: 'x', from: 0, to: 100, delta: -90 }));
});

test('虛線扣除實線覆蓋的部分', () => {
  const line = (a, b) => ({ t: 'line', p: [a, b] });
  assert.deepEqual(trimHidden([line([0, 0], [4, 0])], [line([2, 0], [10, 0]), line([6, 0], [8, 0])]), [line([4, 0], [10, 0])]);
});

test('投影三視圖', () => {
  const top = project(part, 'top');
  const circles = top.visible.filter((g) => g.t === 'circle');
  assert.ok(circles.some((c) => c.r === 8 && Math.abs(c.c[0] - 40) < 0.01 && Math.abs(c.c[1] - 30) < 0.01));
  const front = project(part, 'front');
  assert.ok(front.hidden.length > 0);
  const xs = front.visible.flatMap((g) => g.p?.map((p) => p[0]) ?? []);
  close(Math.max(...xs), 100, 0.01);
});
