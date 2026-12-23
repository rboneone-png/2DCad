import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { makeBox, makeCylinder } from 'replicad';
import { init, samplePart } from './setup.js';
import { Model } from '../src/model.js';
import { autoDims, sheet, label, valueOf } from '../src/drawing.js';
import { fitText, deviations } from '../src/fits.js';
import { makePdf } from '../src/pdf.js';

before(init);

// 100×60×20:矩形口袋、長槽、斜切一角
function testPart() {
  let s = makeBox([0, 0, 0], [100, 60, 20]);
  s = s.cut(makeBox([10, 10, 12], [40, 30, 20]));
  const slot = makeBox([55, 36, 0], [75, 46, 20]).fuse(makeCylinder(5, 20, [55, 41, 0])).fuse(makeCylinder(5, 20, [75, 41, 0])).simplify();
  s = s.cut(slot);
  const wedge = makeBox([-20, -20, -30], [20, 80, 30]).rotate(30, [0, 0, 0], [0, 1, 0]).translate([100 + 20, 0, 20 + 20]);
  return s.cut(wedge).simplify();
}
const snapshot = (section = null) => new Model(testPart()).snapshot([], section);
const draw = (snap, extra = {}) => sheet({ views: snap.views, dims: autoDims(snap), overrides: {}, paper: 'A3', title: {}, features: snap.features, bbox: snap.bbox, section: snap.section, ...extra });
const texts = (s) => s.prims.filter((p) => p.type === 'text').map((p) => p.text);

test('口袋與長槽自動標註', () => {
  const snap = snapshot();
  const { outlines } = snap.features;
  assert.equal(outlines.length, 2, JSON.stringify(outlines));
  assert.equal(outlines.filter((o) => o.slot).length, 1);
  const values = autoDims(snap).filter((d) => d.link?.type === 'outline').map((d) => Math.round(valueOf(d)));
  // 口袋 30×20 位置 (10,10);長槽中心距 20,中心位置 (55,41)
  for (const v of [30, 20, 10, 55, 41]) assert.ok(values.includes(v), `缺 ${v}: ${values}`);
  // 側壁不再重複標階高
  assert.ok(!autoDims(snap).some((d) => d.id.startsWith('lvl:') && [36, 46, 40].includes(Math.round(valueOf(d)))));
});

test('尺寸排版:同一列的尺寸線不重疊,沒有重複尺寸', () => {
  const dims = autoDims(snapshot()).filter((d) => d.out);
  const rows = new Map();
  const seen = new Set();
  for (const d of dims) {
    const i = d.kind === 'h' ? 0 : 1;
    const span = [d.p1[i], d.p2[i]].sort((a, b) => a - b);
    const key = [d.view, d.kind, d.edge, d.out].join();
    for (const [s, t] of rows.get(key) || []) assert.ok(span[0] >= t || span[1] <= s, `重疊 ${key}`);
    rows.set(key, [...(rows.get(key) || []), span]);
    const same = [d.view, d.kind, ...span.map((v) => v.toFixed(3))].join();
    assert.ok(!seen.has(same), `重複 ${same}`);
    seen.add(same);
  }
});

test('斜面輔助視圖', () => {
  const snap = snapshot();
  const [face] = snap.features.inclined;
  assert.ok(face, '找到斜面');
  assert.equal(Math.round(face.tilt), 30);
  const s = draw(snap, { notes: [{ id: 't1', type: 'aux', key: face.key, p: [300, 150] }] });
  assert.ok(texts(s).some((t) => t.startsWith('輔助視圖 P')));
  assert.equal(texts(s).filter((t) => t === 'P').length, 1);
});

test('上視圖剖面', () => {
  const snap = snapshot({ axis: 'z', at: 16 });
  assert.ok(snap.views.top.cut.length >= 1);
  assert.ok(texts(draw(snap)).includes('剖面 A-A'));
});

test('配合公差', () => {
  assert.deepEqual(deviations('H7', 8), [0.015, 0]);
  assert.deepEqual(deviations('g6', 20), [-0.007, -0.02]);
  assert.deepEqual(deviations('p6', 50), [0.042, 0.026]);
  assert.equal(fitText('h6', 10), 'h6 (0/-0.009)');
  assert.equal(fitText('js6', 25), 'js6 (+0.0065/-0.0065)');
  assert.equal(fitText('H7', 900), 'H7');
  assert.equal(label({ kind: 'dia', r: 4 }, { fit: 'H7' }), '⌀8 H7 (+0.015/0)');
});

test('版次表', () => {
  const s = draw(snapshot(), { title: { revisions: 'A, 2026-01-01, 初版\nB,2026-02-01,改孔位, 加長槽' } });
  for (const t of ['版次', '初版', '改孔位,加長槽']) assert.ok(texts(s).includes(t), t);
});

test('PDF', async () => {
  const snap = new Model(samplePart()).snapshot([]);
  const s = draw(snap, { title: { name: '中文品名', logo: 'x' } });
  const rasterText = (t) => ({ width: t.length * 96, height: 125, em: 96, bits: new Uint8Array(Math.ceil((t.length * 96) / 8) * 125).fill(0x55) });
  const loadImage = async () => ({ width: 2, height: 2, jpeg: new Uint8Array([255, 216, 255, 217]) });
  const bytes = await makePdf([s, s], { rasterText, loadImage });
  const text = Buffer.from(bytes).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4') && text.includes('/Count 2') && text.trimEnd().endsWith('%%EOF'));
  // xref 位移正確
  const start = Number(/startxref\n(\d+)/.exec(text)[1]);
  assert.ok(text.slice(start).startsWith('xref'));
  [...text.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].forEach((m, i) => assert.ok(text.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)));
});
