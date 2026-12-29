// 刪除視圖後,尺寸改標到其他視圖
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { init } from './setup.js';
import { Model } from '../src/model.js';
import { autoDims, sheet, label, valueOf } from '../src/drawing.js';
import { samplePart } from '../src/sample.js';
import { moveDims } from '../src/hideview.js';

before(init);

test('刪除上視圖:位置與直徑改標到其他視圖,圓角列在圖上', () => {
  const snap = new Model(samplePart()).snapshot([]);
  const dims = autoDims(snap);
  const out = moveDims(dims, ['top'], snap.views);
  assert.ok(out.dims.every((d) => d.view !== 'top'));
  for (const d of dims.filter((x) => x.view === 'top' && ['h', 'v', 'dia'].includes(x.kind))) {
    const m = out.dims.find((x) => x.id === d.id);
    const same = out.dims.some((x) => x.kind !== 'dia' && Math.abs(valueOf(x) - valueOf(d)) < 1e-3);
    assert.ok(m ? Math.abs(valueOf(m) - valueOf(d)) < 1e-3 : same, `${d.id} ${label(d)}`);
  }
  assert.ok(out.unplaced.some((t) => t.includes('R6')));
  const s = sheet({ views: snap.views, dims: out.dims, overrides: {}, paper: 'A3', title: {}, features: snap.features, bbox: snap.bbox, hidden: ['top'], unplaced: out.unplaced });
  assert.ok(!s.prims.some((p) => p.view === 'top' || p.text === '上視圖'));
  assert.ok(s.prims.some((p) => p.text?.startsWith('其他尺寸:')));
});

test('只留一個視圖、刪除立體圖都能出圖', () => {
  const snap = new Model(samplePart()).snapshot([]);
  for (const hidden of [['top', 'right'], ['front', 'right'], ['front', 'top'], ['iso']]) {
    const out = moveDims(autoDims(snap), hidden, snap.views);
    const s = sheet({ views: snap.views, dims: out.dims, overrides: {}, paper: 'A3', title: {}, features: snap.features, bbox: snap.bbox, section: null, hidden, unplaced: out.unplaced });
    assert.ok(s.prims.length > 0);
    assert.ok(out.dims.every((d) => !hidden.includes(d.view)));
  }
});
