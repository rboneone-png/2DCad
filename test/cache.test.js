import test from 'node:test';
import assert from 'node:assert/strict';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { project, sectionView, explode } from '../src/kernel.js';
import { samplePart } from '../src/sample.js';

await init();

test('同一形狀的投影、剖面、爆炸圖只算一次', () => {
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  const { shape } = model.current;
  assert.equal(project(shape, 'front'), snap.views.front);
  assert.equal(model.snapshot([]).views.top, snap.views.top);
  assert.notEqual(project(shape, 'front', true), snap.views.front);
  const cut = { axis: 'y', at: 30 };
  assert.equal(sectionView(shape, cut), sectionView(shape, { ...cut }));
  assert.notEqual(sectionView(shape, cut), sectionView(shape, { axis: 'y', at: 20 }));
  assert.equal(explode(shape, 1), explode(shape, 1));
});

test('修改模型後重新投影', () => {
  const model = new Model(samplePart());
  const before = model.snapshot([]);
  const after = model.snapshot([[{ type: 'rotate', axis: 'x' }]]);
  assert.notDeepEqual(after.views.front, before.views.front);
  assert.equal(model.snapshot([]).views.front, before.views.front);
});
