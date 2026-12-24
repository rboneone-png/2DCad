import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, makeCylinder } from 'replicad';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { autoDims, sheet } from '../src/drawing.js';

before(init);

// 長軸上有一道很窄的溝槽與一個很小的盲孔
const part = () => {
  const groove = makeCylinder(20, 1.5, [200, 0, 0], [1, 0, 0]).cut(makeCylinder(18, 1.5, [200, 0, 0], [1, 0, 0]));
  return makeCylinder(20, 300, [0, 0, 0], [1, 0, 0]).cut(groove).cut(makeCylinder(1, 3, [0, 0, 0], [1, 0, 0])).simplify();
};
const draw = (snap, extra = {}) => sheet({ views: snap.views, dims: autoDims(snap), overrides: {}, paper: 'A3', title: {}, features: snap.features, bbox: snap.bbox, autoDetail: true, ...extra });

test('小特徵自動放大,尺寸搬到放大圖', () => {
  const snap = new Model(part()).snapshot([]);
  const off = draw(snap, { autoDetail: false });
  assert.equal(off.details.length, 0);
  const on = draw(snap);
  assert.ok(on.details.length >= 1 && on.details.length <= 2);
  const d = on.details[0];
  assert.match(d.id, /^auto:/);
  assert.ok(d.k >= 2);
  assert.ok(on.prims.some((p) => p.type === 'text' && /^詳圖 B/.test(p.text)));
  // 放大圖在圖框內
  const R = d.r * on.scale * d.k;
  assert.ok(d.p[0] - R > 10 && d.p[0] + R < on.W - 10 && d.p[1] - R > 10 && d.p[1] + R < on.H - 10);
  // 搬過去的尺寸離放大圖很近
  const moved = on.prims.filter((p) => p.type === 'text' && p.dim && Math.hypot(p.p[0] - d.p[0], p.p[1] - d.p[1]) < R + 40);
  assert.ok(moved.length >= 1, '放大圖上沒有尺寸');
  // 每個尺寸只畫一次
  const texts = on.prims.filter((p) => p.type === 'text' && p.dim).map((p) => p.dim);
  assert.equal(new Set(texts).size, texts.length);
});

test('刪除後不再產生;使用者調整過的位置保留', () => {
  const snap = new Model(part()).snapshot([]);
  const first = draw(snap).details[0];
  const gone = draw(snap, { overrides: { [first.id]: { deleted: true } } });
  assert.ok(!gone.details.some((d) => d.id === first.id));
  const kept = draw(snap, { notes: [{ ...first, p: [200, 100] }] });
  assert.deepEqual(kept.details.find((d) => d.id === first.id).p, [200, 100]);
  assert.equal(kept.details.filter((d) => d.id === first.id).length, 1);
});

test('沒有小特徵就不放大', () => {
  const plate = makeBox([0, 0, 0], [100, 60, 10]).cut(makeCylinder(8, 10, [50, 30, 0]));
  assert.equal(draw(new Model(plate).snapshot([])).details.length, 0);
});
