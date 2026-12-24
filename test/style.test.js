import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, makeCylinder } from 'replicad';
import { init, samplePart } from './setup.js';
import { Model } from '../src/model.js';
import { autoDims, sheet, label, valueOf } from '../src/drawing.js';
import { DEFAULT_STYLE } from '../src/units.js';

before(init);
const snapOf = (shape, fast = false) => new Model(shape).snapshot([], null, 0, false, fast);

/** 法蘭:中心孔 + 6 個均佈孔 */
const flange = () => {
  let s = makeCylinder(50, 10).cut(makeCylinder(15, 10));
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    s = s.cut(makeCylinder(3.4, 10, [35 * Math.cos(a), 35 * Math.sin(a), 0]));
  }
  return s.simplify();
};

test('均佈孔標 PCD,不逐一標座標', () => {
  const snap = snapOf(flange());
  const dims = autoDims(snap, { style: DEFAULT_STYLE });
  const pcd = dims.find((d) => d.pitch);
  assert.equal(label(pcd), 'PCD ⌀70');
  assert.ok(dims.some((d) => label(d) === '6×⌀6.8 均佈'));
  assert.ok(!dims.some((d) => d.link?.type === 'holepos'));
  assert.ok(autoDims(snap).some((d) => d.link?.type === 'holepos'), '關閉時照原本標法');
});

test('對稱孔由中心標註;範例件的矩形孔不算 PCD', () => {
  const plate = [[20, 15], [80, 15], [20, 45], [80, 45]].reduce((s, [x, y]) => s.cut(makeCylinder(4, 10, [x, y, 0])), makeBox([0, 0, 0], [100, 60, 10]));
  const dims = autoDims(snapOf(plate), { style: DEFAULT_STYLE });
  assert.ok(!dims.some((d) => d.pitch || d.link?.type === 'holepos'));
  assert.deepEqual(dims.filter((d) => d.link?.type === 'holespan').map(valueOf).sort((a, b) => a - b), [30, 60]);
  // 不對稱的方向維持由基準標註
  const sample = autoDims(snapOf(samplePart()), { style: DEFAULT_STYLE });
  assert.ok(sample.some((d) => d.link?.type === 'holepos' && d.link.axis === 'x'));
  assert.ok(sample.some((d) => d.link?.type === 'holespan' && d.link.axis === 'y'));
});

test('字高、小數位、英制', () => {
  const snap = snapOf(samplePart());
  const style = { ...DEFAULT_STYLE, unit: 'inch', decimals: 3, h: 5 };
  const out = sheet({ views: snap.views, dims: autoDims(snap, { style }), overrides: {}, paper: 'A3', title: {}, features: snap.features, bbox: snap.bbox, style });
  const texts = out.prims.filter((p) => p.type === 'text');
  assert.ok(texts.some((p) => p.text === '3.937' && p.h === 5), '100 mm = 3.937 in');
  assert.ok(texts.some((p) => /單位 inch/.test(p.text)));
});

test('快速投影:外形與虛線和精確投影一致', () => {
  const exact = snapOf(samplePart());
  const fast = snapOf(samplePart(), true);
  const extent = (v) => [...v.visible, ...v.hidden].flatMap((g) => g.p || [[g.c[0] - g.r, g.c[1] - g.r], [g.c[0] + g.r, g.c[1] + g.r]])
    .reduce((e, [x, y]) => [Math.min(e[0], x), Math.min(e[1], y), Math.max(e[2], x), Math.max(e[3], y)], [1e9, 1e9, -1e9, -1e9]);
  for (const name of ['front', 'top', 'right', 'iso']) {
    extent(exact.views[name]).forEach((v, i) => assert.ok(Math.abs(v - extent(fast.views[name])[i]) < 0.1, `${name} ${i}`));
    assert.ok(fast.views[name].visible.length > 0);
  }
  assert.ok(fast.views.front.hidden.length > 0, '孔要有虛線');
  assert.equal(fast.views.iso.hidden.length, 0);
});
