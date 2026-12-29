// 指定視圖比例
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { autoDims, sheet } from '../src/drawing.js';
import { samplePart } from '../src/sample.js';

before(init);

test('三視圖比例連動,立體圖可另外指定', () => {
  const snap = new Model(samplePart()).snapshot([]);
  const draw = (viewScale) => sheet({ views: snap.views, dims: autoDims(snap), overrides: {}, paper: 'A3', title: {}, features: snap.features, bbox: snap.bbox, viewScale });
  const auto = draw({});
  const half = draw({ main: auto.scale / 2 });
  for (const k of ['front', 'top', 'right']) assert.equal(half.views[k].scale, auto.scale / 2);
  assert.equal(half.views.front.x, half.views.top.x);
  const iso = draw({ iso: 0.5 });
  assert.equal(iso.views.iso.scale, 0.5);
  assert.equal(iso.scale, auto.scale);
  assert.ok(iso.prims.some((p) => p.text === '立體圖 (1:2)'));
});
