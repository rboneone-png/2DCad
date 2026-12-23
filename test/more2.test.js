import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { init, samplePart } from './setup.js';
import { sectionView, loadStep } from '../src/kernel.js';
import { Model } from '../src/model.js';
import { autoDims, sheet } from '../src/drawing.js';
import { toDxf } from '../src/dxf.js';
import { holeRows } from '../src/views.js';
import { stepNames } from '../src/names.js';
import { zip, crc32 } from '../src/zip.js';

before(init);
const build = (opts = {}, extra = {}) => {
  const snap = new Model(samplePart()).snapshot([], extra.section || null);
  const dims = autoDims(snap, { holeTable: opts.holeTable });
  return { snap, dims, s: sheet({ views: snap.views, dims, overrides: {}, paper: 'A3', title: opts.title || {}, features: snap.features, bbox: snap.bbox, ...opts, ...extra }) };
};
const texts = (s) => s.prims.filter((p) => p.type === 'text').map((p) => p.text);
const inside = (s) => {
  for (const p of s.prims.filter((x) => x.type !== 'dimdef')) {
    for (const q of [p.a, p.b, p.c, p.type === 'text' ? p.p : null, ...(p.pts || [])].filter(Boolean)) assert.ok(q[0] >= 0 && q[0] <= s.W && q[1] >= 0 && q[1] <= s.H, `超出紙張 ${JSON.stringify(p)}`);
  }
};

test('孔表', () => {
  const { s, snap, dims } = build({ holeTable: true });
  const rows = holeRows(snap.features.holes, snap.bbox);
  assert.equal(rows.length, 6);
  assert.equal(new Set(rows.map((r) => r.tag)).size, 6);
  assert.ok(!dims.some((d) => d.link?.type === 'holepos' || d.link?.type === 'holedia'));
  for (const t of ['編號', 'A1', '⌀8', '通']) assert.ok(texts(s).includes(t), t);
  inside(s);
});

test('第一角法版面', () => {
  const third = build().s.views;
  const first = build({ angle: 'first' }).s;
  assert.ok(third.top.y > third.front.y && third.right.x > third.front.x);
  assert.ok(first.views.top.y < first.views.front.y, '上視圖在下方');
  assert.ok(first.views.right.x < first.views.front.x, '右側視圖在左方');
  assert.ok(texts(first).includes('第一角法'));
  inside(first);
});

test('公司圖框與 Logo', () => {
  const { s } = build({ title: { company: '測試公司', logo: 'data:image/png;base64,AA==' } });
  assert.ok(s.prims.some((p) => p.type === 'image'));
  assert.ok(texts(s).includes('測試公司'));
  assert.doesNotMatch(toDxf(s.prims, s.scale), /data:image/);
});

test('階梯剖面:通過角落孔與中央沉頭孔', () => {
  const section = { axis: 'y', at: 10, parts: [{ at: 10, to: 23 }, { at: 30, to: 55 }, { at: 10, to: 100 }] };
  const view = sectionView(samplePart(), section);
  const xs = view.cut.flat().flat().map((p) => p[0]);
  assert.ok(Math.min(...xs) < 1 && Math.max(...xs) > 99);
  // 轉折處不畫線
  assert.ok(!view.visible.some((g) => g.t === 'line' && g.p.every((p) => Math.abs(p[0] - 23) < 1e-3)));
  const { s } = build({}, { section });
  assert.ok(texts(s).includes('剖面 A-A'));
  inside(s);
});

test('DXF 尺寸物件', () => {
  const { s, dims } = build();
  const dxf = toDxf(s.prims, s.scale);
  const count = dxf.split('\n0\nDIMENSION\n').length - 1;
  assert.ok(count >= dims.filter((d) => d.kind !== 'note').length, `${count}`);
  writeFileSync(process.env.DXF_OUT || '/dev/null', dxf);
});

test('STEP 零件名稱', () => {
  const text = "#1=MANIFOLD_SOLID_BREP('Base plate',#2);\n#3=MANIFOLD_SOLID_BREP('\\X2\\87BA4E1D\\X0\\',#4);";
  assert.deepEqual(stepNames(text, 2), ['Base plate', '螺丝']);
  assert.deepEqual(stepNames(text, 3), []);
  assert.deepEqual(stepNames("#1=PRODUCT('asm','a',$);#2=PRODUCT('A','a',$);#3=PRODUCT('B','b',$);", 2), ['A', 'B']);
});

test('ZIP', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const data = zip([{ name: '圖.dxf', text: 'abc' }, { name: 'b.svg', text: '<svg/>' }]);
  writeFileSync(process.env.ZIP_OUT || '/dev/null', data);
  assert.equal(data[0], 0x50);
});

test('爆炸圖', async () => {
  const { readFileSync } = await import('node:fs');
  const shape = await loadStep(new Blob([readFileSync(new URL('./fixtures/assembly.step', import.meta.url))]));
  const m = new Model(shape);
  const flat = m.snapshot([]);
  const exploded = m.snapshot([], null, 1);
  assert.ok(exploded.features.parts.every((p) => p.offset));
  assert.notDeepEqual(exploded.views.iso, flat.views.iso);
  assert.deepEqual(exploded.bbox, flat.bbox);
});
