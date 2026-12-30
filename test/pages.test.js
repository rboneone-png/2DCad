// 多張圖紙、長檔名、自動尺寸不重複定義
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { project } from '../src/kernel.js';
import { autoDims } from '../src/drawing.js';
import { direction } from '../src/extraviews.js';
import { redundant } from '../src/redundant.js';
import { pageSheet, pageCount, setPage } from '../src/pages.js';
import { textWidth } from '../src/annot.js';
import { samplePart } from '../src/sample.js';

before(init);

test('視圖移到第 2 頁,空頁自動遞補', () => {
  const state = { extraViews: [{ id: 'a' }, { id: 'b' }], offsets: { 'view:a': [1, 1] } };
  setPage(state, 'a', 2);
  setPage(state, 'b', 3);
  assert.deepEqual(state.pageOf, { a: 2, b: 3 });
  assert.equal(state.offsets['view:a'], undefined);
  setPage(state, 'a', 1);
  assert.deepEqual(state.pageOf, { b: 2 });
  assert.equal(pageCount(state), 2);
});

test('第 2 頁只有移過去的視圖,兩頁都有標題欄與頁次', () => {
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  const extras = [{ id: 'c', kind: 'custom', title: '自訂', geo: project(model.current.shape, direction({ kind: 'custom', az: 30, el: 20 })) }];
  const args = { views: snap.views, dims: autoDims(snap), overrides: {}, paper: 'A3', title: { name: 'x'.repeat(80) }, bbox: snap.bbox, features: snap.features, section: snap.section, extras };
  const state = { extraViews: extras, pageOf: { c: 2 } };
  const [one, two] = [1, 2].map((n) => pageSheet(args, state, n));
  const has = (s, view) => s.prims.some((p) => p.view === view);
  assert.ok(has(one, 'front') && !has(one, 'c'));
  assert.ok(has(two, 'c') && !has(two, 'front') && !two.prims.some((p) => p.dim));
  assert.ok(one.prims.some((p) => p.text === '第 1 / 2 頁') && two.prims.some((p) => p.text === '第 2 / 2 頁'));
  assert.equal(two.scale, one.scale);
  const name = one.prims.find((p) => p.text?.startsWith('xxx'));
  assert.ok(textWidth(name.text, name.h) <= 74.01, '品名不可超出欄位');
});

test('自動尺寸一開始不會重複定義', () => {
  const snap = new Model(samplePart()).snapshot([]);
  assert.equal(redundant(autoDims(snap)).size, 0);
});
