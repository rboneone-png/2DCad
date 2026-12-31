import test from 'node:test';
import assert from 'node:assert/strict';
import { projectedEdge } from '../src/kernel.js';

const limits = [[-10, 10], [-10, 10]];
const edge = (geomType, f) => ({ geomType, pointAt: (t) => { const [x, y] = f(t); return { x, y }; } });

test('投影結果超出零件外框的線不畫', () => {
  assert.equal(projectedEdge(edge('LINE', (t) => [0, t * 1000]), limits), null);
  assert.deepEqual(projectedEdge(edge('LINE', (t) => [t * 5, 0]), limits), { t: 'line', p: [[0, 0], [5, 0]] });
});

test('不是真圓弧的邊改用取樣點,不畫出巨大的圓', () => {
  const g = projectedEdge(edge('CIRCLE', (t) => [t, t === 0.5 ? 0.0001 : t === 0.25 ? 0.5 : 0]), limits);
  assert.equal(g.t, 'poly');
});
