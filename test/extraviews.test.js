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
  const extras = list.map((v) => ({ id: v.id, title: v.id, geo: project(model.current.shape, direction(v)) }));
  assert.ok(Math.abs(extent(extras[0].geo).w - 60) < 1e-2);
  assert.ok(Math.abs(extent(extras[2].geo).h - 60) < 1e-2);
  const s = sheet({ views: snap.views, dims: [], overrides: {}, paper: 'A3', title: {}, bbox: snap.bbox, extras });
  for (const v of list) assert.ok(s.prims.some((p) => p.view === v.id) && s.prims.some((p) => p.text === v.id));
  const boxes = Object.values(s.views).map((v) => [v.x, v.y, v.x + v.w * v.scale, v.y + v.h * v.scale]);
  for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) assert.ok(!(a[0] < b[2] - 0.1 && b[0] < a[2] - 0.1 && a[1] < b[3] - 0.1 && b[1] < a[3] - 0.1), '視圖重疊');
});
