// 新增視圖上的尺寸:和模型座標換算
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { project } from '../src/kernel.js';
import { direction } from '../src/extraviews.js';
import { viewMap, toMain, fromMain, dimToMain, releaseDims } from '../src/viewaxes.js';
import { followManual } from '../src/anchor.js';
import { snapData, isOnGeometry } from '../src/snap.js';
import { samplePart } from '../src/sample.js';

before(init);

const views = ['left', 'back', 'bottom'].map((kind) => ({ id: kind, kind }));

test('左、後、仰視圖換算到主視圖座標後落在圖形上', () => {
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  for (const v of views) {
    const map = viewMap(v.id, views);
    const geo = project(model.current.shape, direction(v));
    const main = snapData(snap.views[map.view]);
    const ends = geo.visible.filter((g) => g.t === 'line').flatMap((g) => g.p);
    assert.ok(ends.length);
    for (const p of ends) {
      assert.ok(isOnGeometry(main, toMain(map, p)), `${v.kind} ${p}`);
      assert.deepEqual(fromMain(map, toMain(map, p)).map((n) => n + 0), p.map((n) => n + 0));
    }
    const m = { view: v.id, kind: 'h', p1: ends[0], p2: ends[1], gap: 5 };
    const work = dimToMain(map, m);
    assert.equal(followManual(work, snap, snapData(geo), (p) => fromMain(map, p)).stale, false);
  }
});

test('斜向與立體視圖不能標尺寸;橫直對調時水平尺寸變垂直', () => {
  assert.equal(viewMap('c', [{ id: 'c', kind: 'custom', az: 30, el: 20 }]), null);
  const turned = [{ id: 'p', kind: 'proj', dir: [-1, 0, 0], x: [0, 0, 1] }];
  const map = viewMap('p', turned);
  assert.equal(map.swap, true);
  assert.equal(dimToMain(map, { view: 'p', kind: 'h', p1: [0, 0], p2: [5, 0] }).kind, 'v');
});

test('刪除新增視圖時尺寸改標到主視圖,斜向尺寸線留在同一側', () => {
  const state = { extraViews: views, overrides: {}, manual: [{ id: 'm1', view: 'back', kind: 'aligned', p1: [0, 0], p2: [4, 3], offset: 10 }] };
  releaseDims(state, ['back']);
  const [m] = state.manual;
  assert.equal(m.view, 'front');
  assert.deepEqual(m.p2, [-4, 3]);
  // 原本尺寸線在線段左上方,鏡射後在右上方
  const t = [-4, 3].map((v) => v / -5);
  const at = [-t[1] * m.offset, t[0] * m.offset];
  assert.ok(Math.abs(at[0] - 6) < 1e-9 && Math.abs(at[1] - 8) < 1e-9, `${at}`);
});
