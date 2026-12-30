// 視圖避讓、剖面轉向、斜向實長、參考線角度
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { project, sectionView } from '../src/kernel.js';
import { sheet, valueOf, extent, autoDims } from '../src/drawing.js';
import { direction } from '../src/extraviews.js';
import { rotateAnnotations } from '../src/anchor.js';
import { releaseDims } from '../src/viewaxes.js';
import { isOblique, projectPoint, vertices, followOblique } from '../src/oblique.js';
import { angleOf, turnLine } from '../src/reflines.js';
import { samplePart } from '../src/sample.js';

before(init);

const box = (v) => [v.x, v.y, v.x + v.w * v.scale, v.y + v.h * v.scale];
const hit = (a, b) => a[0] < b[2] - 0.1 && b[0] < a[2] - 0.1 && a[1] < b[3] - 0.1 && b[1] < a[3] - 0.1;

test('多個剖面與投影視圖不互相重疊', () => {
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  const shape = model.current.shape;
  const section = (id, axis, at) => ({ id, kind: 'section', parent: 'top', axis, at, sx: 0, sy: -1, off: 20 });
  const list = [section('s1', 'y', 30), section('s2', 'y', 30), { ...section('s3', 'x', 50), sx: 1, sy: 1, off: [0, 0] }];
  const extras = list.map((v) => ({ ...v, title: v.id, letter: 'B', geo: sectionView(shape, v) }));
  const s = sheet({ views: snap.views, dims: [], overrides: {}, paper: 'A2', title: {}, bbox: snap.bbox, extras });
  const all = Object.values(s.views).filter((v) => !v.off);
  // 重疊的一定要回報 (使用者新增時會自動換頁),不靠把整張圖縮得很小來硬塞
  for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert.ok(!hit(box(a), box(b)) || s.crowded.includes(a.name) || s.crowded.includes(b.name), `${a.name} 和 ${b.name} 重疊卻沒回報`);
  const alone = sheet({ views: snap.views, dims: [], overrides: {}, paper: 'A2', title: {}, bbox: snap.bbox });
  assert.ok(s.scale >= alone.scale / 4, `${alone.scale} → ${s.scale}`);
});

test('模型轉向後自訂剖面保留並跟著轉', () => {
  const model = new Model(samplePart());
  const state = { extraViews: [{ id: 's', kind: 'section', parent: 'top', axis: 'y', at: 30, sx: 0, sy: -1, off: 20 }], manual: [], notes: [], overrides: {}, offsets: { 'view:s': [5, 5] }, lines: [] };
  for (const axis of ['x', 'y', 'z']) {
    const next = structuredClone(state);
    rotateAnnotations(next, axis);
    assert.equal(next.extraViews.length, 1);
    const [v] = next.extraViews;
    assert.equal(v.kind, 'section');
    assert.equal(next.offsets['view:s'], undefined);
    const turned = model.snapshot([[{ type: 'rotate', axis }]]);
    assert.ok(turned);
    const geo = sectionView(model.current.shape, v);
    assert.ok(geo.cut.length > 0, `繞 ${axis} 後剖不到零件`);
  }
});

test('投影座標和核心一致,斜向視圖量到實長', () => {
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  const view = { id: 'c', kind: 'custom', az: 30, el: 20 };
  assert.ok(isOblique('c', [view]));
  assert.ok(!isOblique('l', [{ id: 'l', kind: 'left' }]));
  const data = { edges: model.current.shape.meshEdges({ tolerance: 0.1 }), features: snap.features };
  const points = vertices(data);
  const geo = project(model.current.shape, direction(view));
  const drawn = extent(geo);
  const flat = points.map((q) => projectPoint(view, q));
  for (const i of [0, 1]) {
    assert.ok(Math.min(...flat.map((p) => p[i])) >= drawn.lo[i] - 0.1);
    assert.ok(Math.max(...flat.map((p) => p[i])) <= drawn.hi[i] + 0.1);
  }
  const ends = geo.visible.filter((g) => g.t === 'line').map((g) => g.p[0]);
  // 圓柱面的外形輪廓線沒有固定的模型點,其餘的端點都要對得到
  const matched = ends.filter((e) => flat.some((p) => Math.hypot(p[0] - e[0], p[1] - e[1]) < 0.05));
  assert.ok(matched.length >= 8, `只對到 ${matched.length} 點`);
  const dim = { id: 'm', view: 'c', kind: 'aligned', q: [points[0], points[1]] };
  const now = followOblique(dim, view, points);
  assert.equal(now.stale, false);
  assert.ok(Math.abs(valueOf(now) - Math.hypot(...points[0].map((v, i) => v - points[1][i]))) < 1e-9);
  assert.equal(followOblique({ ...dim, q: [[999, 0, 0], points[1]] }, view, points).stale, true);
  const state = { extraViews: [view], manual: [dim], overrides: {}, lines: [] };
  releaseDims(state, ['c']);
  assert.equal(state.manual.length, 0);
});

test('參考線改角度:起點與長度不動', () => {
  const [l] = turnLine([{ id: 'r', p1: [1, 1], p2: [11, 1], a1: {}, a2: {} }], 'r', 90);
  assert.ok(Math.abs(angleOf(l) - 90) < 1e-9);
  assert.ok(Math.hypot(l.p2[0] - 1, l.p2[1] - 11) < 1e-9);
  assert.ok(l.a1 && !l.a2);
});

test('斜向視圖可點圓柱的外形輪廓端點', () => {
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  const view = { id: 'c', kind: 'custom', az: 30, el: 20 };
  const data = { edges: model.current.shape.meshEdges({ tolerance: 0.1 }), features: snap.features };
  const flat = vertices(data, view).map((q) => projectPoint(view, q));
  const ends = project(model.current.shape, direction(view)).visible.filter((g) => g.t === 'line').map((g) => g.p[0]);
  const missed = ends.filter((e) => !flat.some((p) => Math.hypot(p[0] - e[0], p[1] - e[1]) < 0.05));
  assert.equal(missed.length, 0, `${missed.length} 個端點點不到`);
});

test('避不開重疊時不把整張圖縮得很小 (舊專案開啟不走樣)', () => {
  const model = new Model(samplePart());
  const snap = model.snapshot([]);
  const shape = model.current.shape;
  const proj = { id: 'p', kind: 'proj', parent: 'front', sx: -1, sy: 0, off: 29, dir: [-1, 0, 0], x: [0, -1, 0] };
  const extras = [{ id: 'l', kind: 'left', title: 'l', geo: project(shape, direction({ kind: 'left' })) }, { ...proj, title: 'p', geo: project(shape, direction(proj)) }];
  const args = { views: snap.views, dims: autoDims(snap), overrides: {}, paper: 'A3', title: {}, bbox: snap.bbox, features: snap.features };
  const without = sheet({ ...args, extras: extras.slice(0, 1) });
  const with2 = sheet({ ...args, extras });
  assert.ok(with2.scale >= without.scale / 2, `${without.scale} → ${with2.scale}`);
});
