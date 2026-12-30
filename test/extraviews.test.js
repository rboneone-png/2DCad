// 新增視圖與圓弧範圍
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { draw } from 'replicad';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { project } from '../src/kernel.js';
import { sheet, extent, toPaper } from '../src/drawing.js';
import { direction } from '../src/extraviews.js';
import { samplePart } from '../src/sample.js';

before(init);

test('大半徑圓弧不會讓前視圖和上視圖錯開', () => {
  const shape = draw([0, 0]).lineTo([10, 0]).lineTo([10, 40]).threePointsArcTo([0, 40], [5, 40.3]).close().sketchOnPlane('XZ').extrude(8);
  const snap = new Model(shape).snapshot([]);
  assert.ok(Math.abs(extent(snap.views.front).lo[0]) < 1e-3);
  const s = sheet({ views: snap.views, dims: [], overrides: {}, paper: 'A4', title: {}, bbox: snap.bbox });
  assert.ok(Math.abs(toPaper(s.views.front, [0, 0])[0] - toPaper(s.views.top, [0, 0])[0]) < 1e-3);
});

test('左、後、仰視圖與自訂角度可加到圖上', () => {
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  const list = [{ id: 'a', kind: 'left' }, { id: 'b', kind: 'back' }, { id: 'c', kind: 'bottom' }, { id: 'd', kind: 'custom', az: 30, el: 20 }];
  const extras = list.map((v) => ({ id: v.id, title: v.id, kind: v.kind, geo: project(model.current.shape, direction(v)) }));
  assert.ok(Math.abs(extent(extras[0].geo).w - 60) < 1e-2);
  assert.ok(Math.abs(extent(extras[2].geo).h - 60) < 1e-2);
  const s = sheet({ views: snap.views, dims: [], overrides: {}, paper: 'A3', title: {}, bbox: snap.bbox, extras });
  for (const v of list) assert.ok(s.prims.some((p) => p.view === v.id) && s.prims.some((p) => p.text === v.id));
  const boxes = Object.values(s.views).map((v) => [v.x, v.y, v.x + v.w * v.scale, v.y + v.h * v.scale]);
  for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) assert.ok(!(a[0] < b[2] - 0.1 && b[0] < a[2] - 0.1 && a[1] < b[3] - 0.1 && b[1] < a[3] - 0.1), '視圖重疊');
});

test('左、仰、後視圖依投影法排列並對齊', () => {
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  const extras = ['left', 'bottom', 'back'].map((kind) => ({ id: `${kind}-view`, kind, title: kind, geo: project(model.current.shape, direction({ kind })) }));
  for (const angle of ['third', 'first']) {
    for (const paper of ['A4', 'A3']) {
      const s = sheet({ views: snap.views, dims: [], overrides: {}, paper, angle, title: {}, bbox: snap.bbox, extras });
      const front = s.views.front;
      const [left, bottom, back] = ['left', 'bottom', 'back'].map((k) => s.views[`${k}-view`]);
      const third = angle === 'third';
      assert.ok(Math.abs(toPaper(left, [0, 0])[1] - toPaper(front, [0, 0])[1]) < 1e-6, '左視圖高度');
      assert.ok(Math.abs(toPaper(back, [0, 0])[1] - toPaper(front, [0, 0])[1]) < 1e-6, '後視圖高度');
      assert.ok(Math.abs(toPaper(bottom, [0, 0])[0] - toPaper(front, [0, 0])[0]) < 1e-6, '仰視圖左右位置');
      assert.equal(left.x < front.x, third, '左視圖在哪一側');
      assert.equal(bottom.y < front.y, third, '仰視圖在上或下');
      assert.ok(back.x > Math.max(front.x, left.x, s.views.right.x), '後視圖在最右');
      assert.ok(Object.values(s.views).every((v) => v.x >= 10 && v.y >= 10 && v.x + v.w * v.scale <= s.W - 10 && v.y + v.h * v.scale <= s.H - 10), '超出圖框');
    }
  }
});
