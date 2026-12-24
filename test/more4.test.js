// 公開 STEP 檔測出的問題
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, makeCylinder } from 'replicad';
import { init } from './setup.js';
import { loadStep } from '../src/kernel.js';
import { Model } from '../src/model.js';
import { autoDims, sheet } from '../src/drawing.js';

before(init);
const draw = (snap, dims) => sheet({ views: snap.views, dims, overrides: {}, paper: 'A3', title: {}, features: snap.features, bbox: snap.bbox });

test('很多階高:尺寸不超出圖框、不蓋到視圖名稱', () => {
  let s = makeBox([0, 0, 0], [20, 60, 8]);
  for (let i = 1; i <= 4; i++) s = s.fuse(makeBox([20 * i, 0, 0], [20 * i + 20, 60, 8 + 8 * i]));
  const snap = new Model(s.simplify()).snapshot([]);
  const dims = autoDims(snap);
  const out = draw(snap, dims);
  const ys = out.prims.filter((p) => p.type === 'text' && p.dim);
  for (const p of ys) assert.ok(p.p[0] > 10 && p.p[1] > 10, `超出圖框 ${p.text} ${p.p}`);
  const name = out.prims.find((p) => p.text === '前視圖');
  const lowest = Math.min(...ys.filter((p) => dims.find((d) => d.id === p.dim)?.view === 'front').map((p) => p.p[1]));
  assert.ok(name.p[1] + 3 < lowest, `名稱 ${name.p[1]} 尺寸 ${lowest}`);
});

test('圓形零件的同心孔不標定位尺寸', () => {
  const ring = makeCylinder(20, 10).cut(makeCylinder(5, 10)).simplify();
  const dims = autoDims(new Model(ring).snapshot([]));
  assert.ok(!dims.some((d) => d.link?.type === 'holepos'), JSON.stringify(dims.map((d) => d.id)));
  assert.ok(dims.some((d) => d.kind === 'dia'));
});

test('沒有實體時說明原因', async () => {
  const wrap = (body) => new Blob([`ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN'));\nENDSEC;\nDATA;\n${body}\nENDSEC;\nEND-ISO-10303-21;\n`]);
  await assert.rejects(loadStep(wrap("#1=DOCUMENT_FILE('a.stp','',$,'',#2,$);")), /總表檔/);
  await assert.rejects(loadStep(wrap('#1=SHELL_BASED_SURFACE_MODEL(\'\',());')), /曲面或線框/);
});

test('B-spline 曲面形式的圓柱孔也能辨識', async () => {
  const { loft, assembleWire, makeCircle } = await import('replicad');
  const rings = [0, 5, 10].map((z) => assembleWire([makeCircle(5, [20, 15, z], [0, 0, 1])]));
  const pin = loft(rings, { ruled: false });
  const faces = pin.faces.map((f) => f.geomType);
  assert.ok(faces.includes('BSPLINE_SURFACE'), `測試件應含 B-spline 面: ${faces}`);
  const part = makeBox([0, 0, 0], [40, 30, 10]).cut(pin);
  const { holes } = new Model(part).snapshot([]).features;
  assert.equal(holes.length, 1);
  assert.equal(holes[0].radius, 5);
  assert.equal(holes[0].axis, 'z');
  assert.ok(holes[0].through);
});
