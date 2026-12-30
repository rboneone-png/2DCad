// 投影視圖:方向、命名、位置
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { project, VIEWS } from '../src/kernel.js';
import { sheet, toPaper } from '../src/drawing.js';
import { projectedSpec, namedView, aim, placeProjected } from '../src/projected.js';
import { samplePart } from '../src/sample.js';

before(init);

test('前視圖往四周投影得到對應的視圖', () => {
  const name = (sx, sy, angle) => namedView(projectedSpec(VIEWS.front, sx, sy, angle))?.title;
  assert.deepEqual([name(1, 0), name(-1, 0), name(0, 1), name(0, -1)], ['右視圖', '左視圖', '上視圖', '仰視圖']);
  assert.deepEqual([name(1, 0, 'first'), name(-1, 0, 'first'), name(0, 1, 'first'), name(0, -1, 'first')], ['左視圖', '右視圖', '仰視圖', '上視圖']);
  assert.equal(projectedSpec(VIEWS.front, 1, 1).pictorial, true);
});

test('指標位置決定方向;放下的視圖和主視圖對齊', () => {
  const P = { x: 100, y: 100, w: 20, h: 10, scale: 2, lo: [0, 0] };
  const e = { w: 10, h: 10, lo: [0, 0] };
  assert.equal(aim(P, e, [120, 110]), null);
  assert.deepEqual(aim(P, e, [60, 110]), { sx: -1, sy: 0, off: 30 });
  assert.deepEqual(placeProjected(P, e, -1, 0, 30), { x: 50, y: 100 });
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  const spec = projectedSpec(VIEWS.front, -1, 0);
  const extras = [{ id: 'p', kind: 'proj', title: '左', parent: 'front', sx: -1, sy: 0, off: 15, geo: project(model.current.shape, spec) }];
  const s = sheet({ views: snap.views, dims: [], overrides: {}, paper: 'A3', title: {}, bbox: snap.bbox, extras, offsets: { 'view:front': [40, 5] } });
  const [front, left] = [s.views.front, s.views.p];
  const low = sheet({ views: snap.views, dims: [], overrides: {}, paper: 'A3', title: {}, bbox: snap.bbox, extras: [{ id: 'q', kind: 'proj', title: '仰', parent: 'front', sx: 0, sy: -1, off: 10, geo: project(model.current.shape, projectedSpec(VIEWS.front, 0, -1)) }] });
  assert.ok(low.views.q.y >= 10, '自動縮小比例讓投影視圖留在圖框內');
  assert.ok(low.views.front.y - (low.views.q.y + low.views.q.h * low.scale) >= 26, '不壓到主視圖的名稱');
  assert.equal(low.views.bottom, undefined);
  assert.ok(Math.abs(toPaper(front, [0, 0])[1] - toPaper(left, [0, 0])[1]) < 1e-6);
  assert.ok(Math.abs(front.x - (left.x + left.w * left.scale) - 15) < 1e-6);
});
