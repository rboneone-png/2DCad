// 文字拖出尺寸線時,尺寸線跟著延伸
import test from 'node:test';
import assert from 'node:assert/strict';
import { dimPrims } from '../src/drawing.js';

const view = { x: 0, y: 0, scale: 1, lo: [0, 0] };
const dim = { id: 'a', view: 'front', kind: 'v', p1: [0, 0], p2: [0, 10], offset: 10 };
const reach = (drag) => {
  const prims = dimPrims(dim, view, drag ? { drag: [0, drag] } : {});
  const x = prims.find((p) => p.main).a[0];
  const ys = prims.filter((p) => p.type === 'line' && Math.abs(p.a[0] - x) < 1e-6 && Math.abs(p.b[0] - x) < 1e-6).flatMap((p) => [p.a[1], p.b[1]]);
  return { lo: Math.min(...ys), hi: Math.max(...ys), text: prims.find((p) => p.type === 'text').p[1] };
};

test('尺寸線隨文字位置延長及縮短', () => {
  assert.deepEqual([reach(0).lo, reach(0).hi], [0, 10]);
  const up = reach(30);
  assert.ok(up.hi > up.text && up.lo === 0);
  const down = reach(-30);
  assert.ok(down.lo < down.text && down.hi === 10);
  assert.ok(reach(-60).lo < down.lo);
});
