import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, makeCylinder, measureVolume, makeCompound } from 'replicad';
import { init, samplePart } from './setup.js';
import { bbox, features, applyOp, sectionView, loadStep } from '../src/kernel.js';
import { Model } from '../src/model.js';
import { autoDims, sheet } from '../src/drawing.js';
import { hatch, bomRows } from '../src/views.js';
import { toDxf } from '../src/dxf.js';

before(init);
const close = (a, b, tol = 0.5) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

test('改圓角:變大、變小、改回直角', () => {
  const part = samplePart();
  for (const radius of [10, 2, 0]) {
    let shape = part;
    for (const f of features(part).fillets) shape = applyOp(shape, { type: 'fillet', point: f.point, radius: 6, newRadius: radius }).shape;
    close(measureVolume(shape) - measureVolume(part), 4 * (1 - Math.PI / 4) * (36 - radius ** 2) * 10);
    assert.equal(features(shape).fillets.length, radius ? 4 : 0);
    assert.equal(features(shape).holes.length, 6);
  }
});

test('改倒角', () => {
  const part = makeBox([0, 0, 0], [50, 40, 20]).chamfer(3, (e) => e.inDirection('Z'));
  let shape = part;
  for (const c of features(part).chamfers) shape = applyOp(shape, { type: 'chamfer', point: c.point, size: 3, newSize: 5 }).shape;
  assert.deepEqual(features(shape).chamfers.map((c) => c.size), [5, 5, 5, 5]);
  close(measureVolume(shape), 50 * 40 * 20 - 4 * 12.5 * 20);
});

test('剖視圖與剖面線', () => {
  const view = sectionView(samplePart(), { axis: 'y', at: 30 });
  assert.equal(view.hidden.length, 0);
  assert.ok(view.cut.length >= 2);
  // 剖面線不可跨過中央的孔 (x 36~44, z 0~6)
  for (const [a, b] of hatch(view.cut, 2)) {
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    assert.ok(!(m[0] > 36.1 && m[0] < 43.9 && m[1] < 5.9), `${m}`);
  }
  assert.throws(() => sectionView(samplePart(), { axis: 'y', at: 500 }), /範圍/);
});

test('剖面與局部放大圖面', () => {
  const m = new Model(samplePart());
  const section = { axis: 'y', at: 30 };
  const snap = m.snapshot([], section);
  const notes = [{ id: 'd1', type: 'detail', view: 'top', c: [10, 10], r: 8, k: 3, p: [340, 130] }];
  const s = sheet({ views: snap.views, dims: autoDims(snap), overrides: {}, paper: 'A3', title: {}, features: snap.features, section, notes });
  const texts = s.prims.filter((p) => p.type === 'text').map((p) => p.text);
  assert.ok(texts.includes('剖面 A-A') && texts.some((t) => t.startsWith('詳圖 B')), texts.join());
  assert.ok(s.prims.some((p) => p.layer === 'HATCH'));
  assert.match(toDxf(s.prims), /HATCH/);
});

test('組合件零件表,且不可改模型', async () => {
  const pin = () => makeCylinder(3, 20, [0, 0, 0]);
  const asm = makeCompound([makeBox([10, 0, 0], [40, 30, 5]), pin(), pin().translate([0, 20, 0])]);
  const shape = await loadStep(asm.blobSTEP());
  const m = new Model(shape);
  const snap = m.snapshot([]);
  assert.equal(snap.features.parts.length, 3);
  assert.deepEqual(bomRows(snap.features.parts).map((r) => r.qty).sort(), [1, 2]);
  const s = sheet({ views: snap.views, dims: autoDims(snap), overrides: {}, paper: 'A3', title: {}, features: snap.features });
  assert.equal(s.rows.length, 2);
  assert.ok(bbox(shape).max[0] > 39);
  assert.throws(() => applyOp(shape, { type: 'stretch', axis: 'x', from: 0, to: 40, delta: 5 }), /組合件/);
});
