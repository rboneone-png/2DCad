import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { init, samplePart } from './setup.js';
import { Model } from '../src/model.js';
import { autoDims, sheet, label } from '../src/drawing.js';
import { toDxf } from '../src/dxf.js';

let model;
before(async () => { await init(); model = new Model(samplePart()); });

test('自動標註外形、孔徑、孔位、圓角', () => {
  const dims = autoDims(model.snapshot([]));
  const texts = dims.map((d) => label(d));
  for (const t of ['100', '60', '18', '5×⌀8', '⌀16 DP4', '4×R6', '⌀20', '10', '90']) assert.ok(texts.includes(t), `缺少 ${t}: ${texts}`);
  assert.equal(new Set(dims.map((d) => d.id)).size, dims.length);
});

test('延伸線接到實際圖形', () => {
  const dims = autoDims(model.snapshot([]));
  const at = (id) => dims.find((d) => d.id === id).p2.map(Math.round);
  assert.deepEqual(at('ov:z'), [62, 18]); // 總高接到凸台左上角
  assert.deepEqual(at('lvl:z:0'), [32, 6]); // 沉頭孔底面
});

test('修改後尺寸 id 穩定、數值更新', () => {
  const before_ = autoDims(model.snapshot([]));
  const dia = before_.find((d) => label(d) === '5×⌀8');
  const holes = model.build([]).features.holes;
  const steps = [dia.link.ids.map((id) => {
    const h = holes.find((x) => x.id === id);
    return { type: 'hole', at: h.start, radius: h.radius, newRadius: 5 };
  }), [{ type: 'stretch', axis: 'x', from: 0, to: 100, delta: 20 }]];
  const after = autoDims(model.snapshot(steps));
  assert.equal(label(after.find((d) => d.id === dia.id)), '5×⌀10');
  assert.equal(label(after.find((d) => d.id === 'ov:x')), '120');
});

test('DXF 與圖面', () => {
  const snap = model.snapshot([]);
  const s = sheet({ views: snap.views, dims: autoDims(snap), overrides: { 'ov:x': { tol: '±0.1' } }, paper: 'A3', title: { name: '測試件' } });
  for (const p of s.prims) for (const q of [p.a, p.b, p.c, p.p, ...(p.pts || [])].filter(Boolean)) {
    assert.ok(q[0] >= 0 && q[0] <= s.W && q[1] >= 0 && q[1] <= s.H, `超出紙張 ${JSON.stringify(p)}`);
  }
  const dxf = toDxf(s.prims);
  assert.match(dxf, /100 %%p0\.1/);
  assert.match(dxf, /\\U\+6E2C/);
  assert.ok(dxf.endsWith('EOF\n'));
});
