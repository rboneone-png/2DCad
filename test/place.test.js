// 選線與放置方向
import test from 'node:test';
import assert from 'node:assert/strict';
import { directionAt, lineOrPoint, toLine, betweenLines, placeDim } from '../src/place.js';

test('游標在上下方是水平,左右方是垂直', () => {
  const [a, b] = [[0, 0], [40, 20]];
  assert.equal(directionAt(a, b, [20, 35]), 'h');
  assert.equal(directionAt(a, b, [20, -15]), 'h');
  assert.equal(directionAt(a, b, [55, 10]), 'v');
  assert.equal(directionAt(a, b, [-15, 10]), 'v');
  assert.equal(directionAt([0, 0], [0, 20], [0, 50]), 'v'); // 只有一個方向有長度
});

test('指到線中段選整條線,靠近端點仍鎖端點', () => {
  const lines = [[[0, 0], [40, 0]]];
  assert.equal(lineOrPoint(null, lines, [10, 0.5], 2).type, 'line');
  assert.equal(lineOrPoint({ p: [0, 0], type: 'end' }, lines, [0.5, 0], 2).type, 'end');
  assert.equal(lineOrPoint({ p: [20, 0], type: 'mid' }, lines, [20.5, 0], 2).type, 'mid');
  assert.equal(lineOrPoint({ p: [20, 0], type: 'mid' }, lines, [21.8, 0], 2).type, 'line');
});

test('點到線、平行線距離', () => {
  assert.deepEqual(toLine([5, 30], [[0, 0], [40, 0]]), { p1: [5, 30], p2: [5, 0], kind: 'v' });
  assert.deepEqual(betweenLines([[0, 0], [0, 10]], [[8, 0], [8, 10]]), { p1: [0, 5], p2: [8, 5], kind: 'h' });
  assert.equal(betweenLines([[0, 0], [0, 10]], [[0, 0], [10, 0]]), null);
});

test('放置位置決定尺寸線距離', () => {
  const d = placeDim({ view: 'top', p1: [0, 0], p2: [40, 0] }, 'lin', [20, -12], 2);
  assert.deepEqual([d.kind, d.gap], ['h', -12]);
  const s = placeDim({ view: 'top', p1: [0, 0], p2: [30, 40] }, 'aligned', [-4, 3], 2);
  assert.deepEqual([s.kind, Math.round(s.offset)], ['aligned', 10]);
});
