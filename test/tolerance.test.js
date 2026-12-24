import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, makeCylinder, makeCompound } from 'replicad';
import { init, samplePart } from './setup.js';
import { Model } from '../src/model.js';
import { autoDims, sheet, label } from '../src/drawing.js';
import { DEFAULT_STYLE } from '../src/units.js';
import { toleranceClass, toleranceRows } from '../src/tolerance.js';

before(init);
const draw = (snap, extra = {}) => sheet({ views: snap.views, dims: autoDims(snap, { style: DEFAULT_STYLE }), overrides: {}, paper: 'A3', title: {}, features: snap.features, bbox: snap.bbox, style: DEFAULT_STYLE, ...extra });
const flangeShape = (first) => {
  let s = makeCylinder(50, 10).cut(makeCylinder(15, 10));
  for (let i = 0; i < 6; i++) {
    const a = ((first + i * 60) * Math.PI) / 180;
    s = s.cut(makeCylinder(3.4, 10, [35 * Math.cos(a), 35 * Math.sin(a), 0]));
  }
  return s.simplify();
};
const flange = (first) => new Model(flangeShape(first)).snapshot([]);
const flangeStep = (first) => flangeShape(first).blobSTEP().text();

test('均佈孔不在水平垂直方向時標起始角度', () => {
  const dims = autoDims(flange(15), { style: DEFAULT_STYLE });
  assert.equal(label(dims.find((d) => d.kind === 'ang')), '15°');
  assert.ok(draw(flange(15)).prims.some((p) => p.type === 'text' && p.text === '15°'));
  assert.ok(!autoDims(flange(0), { style: DEFAULT_STYLE }).some((d) => d.kind === 'ang'));
});

test('ISO 2768 公差表', () => {
  assert.equal(toleranceClass('ISO 2768-m'), 'm');
  assert.equal(toleranceClass('iso2768 F'), 'f');
  assert.equal(toleranceClass('±0.1'), null);
  assert.equal(toleranceRows('m')[1][3], '0.2'); // 6~30
  assert.equal(toleranceRows('c')[3][1], '0.4'); // 倒角 0.5~3
  const snap = new Model(samplePart()).snapshot([]);
  for (const paper of ['A4', 'A3']) {
    const out = draw(snap, { paper, title: { tolerance: 'ISO 2768-m', company: '公司' } });
    const head = out.prims.find((p) => p.type === 'text' && p.text?.startsWith('一般公差 ISO 2768-m'));
    assert.ok(head && head.p[0] > 10 && head.p[0] + 128 < out.W - 9, paper);
  }
  assert.ok(!draw(snap).prims.some((p) => p.text?.startsWith('一般公差')));
});

test('組合圖預設不畫虛線', () => {
  const plate = makeBox([0, 0, 0], [100, 60, 10]).cut(makeCylinder(5, 10, [20, 20, 0]));
  const snap = new Model(makeCompound([plate, makeCylinder(8, 30, [60, 30, 10])])).snapshot([]);
  const hidden = (out) => out.prims.filter((p) => p.layer === 'HIDDEN').length;
  assert.equal(hidden(draw(snap)), 0);
  assert.ok(hidden(draw(snap, { style: { ...DEFAULT_STYLE, hideAsm: false } })) > 0);
});

test('旋轉均佈孔後仍是 6 個孔,沒有多出圓角', async () => {
  const { loadStep } = await import('../src/kernel.js');
  const shape = await loadStep(new Blob([await flangeStep(15)]));
  const model = new Model(shape);
  const before = model.snapshot([]).features.holes.filter((h) => h.radius < 5);
  const t = (5 * Math.PI) / 180;
  const ops = before.map((h) => {
    const [x, y] = h.start;
    return { type: 'hole', at: h.start, radius: h.radius, move: [x * Math.cos(t) - y * Math.sin(t) - x, x * Math.sin(t) + y * Math.cos(t) - y, 0] };
  });
  const { features } = model.snapshot([ops]);
  assert.equal(features.holes.length, 7);
  assert.equal(features.fillets.length, 0);
});
