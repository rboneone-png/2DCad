// 新增視圖 / 剖面的自動尺寸與重複定義
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { project, sectionView } from '../src/kernel.js';
import { direction } from '../src/extraviews.js';
import { autoDims, sheet, label, valueOf } from '../src/drawing.js';
import { addedDims } from '../src/added.js';
import { redundant } from '../src/redundant.js';
import { samplePart } from '../src/sample.js';

before(init);

test('新增視圖只標還沒標到的尺寸;主視圖刪掉時尺寸搬過來', () => {
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  const extras = [{ id: 'b', kind: 'bottom' }];
  snap.extras = extras.map((e) => ({ ...e, geo: project(model.current.shape, direction(e)) }));
  const auto = autoDims(snap);
  const { dims } = addedDims(extras, auto, snap);
  assert.equal(dims.length, 0, `重複的尺寸不該標出:${dims.map((d) => d.id)}`);
  const moved = addedDims(extras, auto, snap, ['top']);
  assert.ok(moved.dims.length > 2 && moved.dims.every((d) => !d.ref && d.view === 'b') && moved.drop.size > 0);
  assert.ok(moved.dims.some((d) => d.kind === 'dia'));
  // 主視圖沒標到的整體尺寸要補標,不加括號
  const fresh = addedDims(extras, [], snap).dims;
  assert.deepEqual(fresh.map((d) => d.id), ['b|ov:h', 'b|ov:v']);
  assert.doesNotMatch(label(fresh[0]), /^\(/);
});

test('自訂剖面標出剖到的孔徑與深度,並畫出剖切線', () => {
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  const hole = snap.features.holes.find((h) => !h.through && h.axis === 'z');
  const x = { id: 's', kind: 'section', parent: 'top', axis: 'y', at: hole.start[1], sx: 1, sy: 1, off: [90, 0] };
  snap.extras = [{ ...x, geo: sectionView(model.current.shape, x) }];
  const auto = autoDims(snap);
  // 主視圖已標的孔,剖面不再重複標
  assert.ok(!addedDims([x], auto, snap).dims.some((d) => d.id.startsWith(`s|cut:${hole.id}`) || d.id.startsWith(`s|dp:${hole.id}`)));
  // 主視圖什麼都沒標時,孔徑和深度都在剖面上標出
  const { dims } = addedDims([x], [], snap);
  const values = dims.filter((d) => d.p1).map((d) => +valueOf(d).toFixed(2));
  assert.ok(values.includes(2 * hole.radius) && values.includes(hole.depth), `${values}`);
  const s = sheet({ views: snap.views, dims, overrides: {}, paper: 'A3', title: {}, bbox: snap.bbox, extras: [{ ...snap.extras[0], letter: 'B', title: '剖面 B-B' }] });
  const texts = s.prims.filter((p) => p.type === 'text').map((p) => p.text);
  assert.equal(texts.filter((t) => t === 'B').length, 2);
  assert.ok(texts.includes('剖面 B-B'));
  assert.ok(s.prims.some((p) => p.layer === 'HATCH' && p.view === 's'));
});

test('新增的仰視圖連同尺寸都在圖框內', () => {
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  const extras = [{ id: 'b', kind: 'bottom' }];
  snap.extras = extras.map((e) => ({ ...e, title: '仰視圖', geo: project(model.current.shape, direction(e)) }));
  const auto = autoDims(snap);
  const added = addedDims(extras, auto, snap, ['top']);
  const dims = [...auto.filter((d) => !added.drop.has(d.id)), ...added.dims];
  const s = sheet({ views: snap.views, dims, overrides: {}, paper: 'A3', title: {}, bbox: snap.bbox, extras: snap.extras });
  const found = s.prims.filter((x) => x.dim?.startsWith('b|') && x.type === 'text');
  assert.ok(found.length > 2);
  for (const p of found) assert.ok(p.p[1] > 10 && p.p[0] > 10, `${p.text} ${p.p}`);
});

test('重複定義:同一段標兩次、封閉尺寸鏈、同一個圓;參考尺寸不算', () => {
  const h = (id, a, b, extra) => ({ id, view: 'front', kind: 'h', p1: [a, 0], p2: [b, 0], ...extra });
  const dims = [h('a', 0, 10), h('b', 10, 30), h('c', 0, 30), h('d', 0, 10, { view: 'top' }), h('e', 0, 10, { ref: true }),
    { id: 'f', view: 'top', kind: 'dia', c: [5, 5], r: 2 }, { id: 'g', view: 'top', kind: 'dia', c: [5, 5], r: 2 }];
  assert.deepEqual([...redundant(dims).keys()], ['c', 'd', 'g']);
  assert.equal(redundant(dims).get('c').length, 2);
  assert.equal(redundant(dims, { c: { ref: true } }).has('c'), false);
});

test('範例零件的自動尺寸沒有重複定義', () => {
  const snap = new Model(samplePart()).snapshot([], null, 0, true);
  assert.deepEqual([...redundant(autoDims(snap))], []);
});
