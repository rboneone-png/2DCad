// 參考線:掛尺寸、改數值
import test from 'node:test';
import assert from 'node:assert/strict';
import { attachDim, setLength, resize, shift, stretch, at } from '../src/reflines.js';
import { rotateAnnotations } from '../src/anchor.js';
import { releaseDims } from '../src/viewaxes.js';

const line = { id: 'r', view: 'front', p1: [0, 0], p2: [30, 40], a1: {} };
const dim = (p1, p2, kind) => attachDim([line], { view: 'front', kind, p1, p2 });

test('量整條線改數值:起點不動,線長改變', () => {
  const d = dim([0, 0], [30, 40], 'aligned');
  assert.deepEqual([d.l1.t, d.l2.t], [0, 1]);
  assert.deepEqual(setLength([line], d, 100)[0].p2, [60, 80]);
  assert.deepEqual(setLength([line], dim([30, 40], [0, 0], 'aligned'), 25)[0].p1, [15, 20]);
  assert.deepEqual(setLength([line], dim([0, 0], [30, 40], 'h'), 50)[0].p2, [50, 40]);
  assert.deepEqual(resize([line], 'r', 5)[0].p2, [3, 4]);
});

test('只有一端在線上:整條線平移', () => {
  const d = dim([-10, 0], [0, 0], 'h');
  assert.equal(d.l1, undefined);
  const [moved] = setLength([line], d, 25);
  assert.deepEqual([moved.p1, moved.p2], [[15, 0], [45, 40]]);
  assert.equal(moved.a1, undefined);
  assert.deepEqual(at(moved, 0.5), [30, 20]);
});

test('拖曳整條線:兩端一起移動', () => {
  const [l] = shift([line], 'r', [5, -2]);
  assert.deepEqual([l.p1, l.p2, l.a1], [[5, -2], [35, 38], undefined]);
});

test('拖曳端點:只有那一端移動', () => {
  const [l] = stretch([line], 'r', 2, [60, 0]);
  assert.deepEqual([l.p1, l.p2, l.a1], [[0, 0], [60, 0], {}]);
});

test('端點本來在模型上時不掛到參考線;刪視圖與轉向時參考線跟著換視圖', () => {
  assert.equal(attachDim([line], { view: 'front', kind: 'h', p1: [0, 0], p2: [9, 9] }, () => true).l1, undefined);
  const state = { extraViews: [{ id: 'b', kind: 'back' }], overrides: {}, manual: [], notes: [], lines: [{ ...line, view: 'b' }] };
  releaseDims(state, ['b']);
  assert.deepEqual([state.lines[0].view, state.lines[0].p2], ['front', [-30, 40]]);
  state.extraViews = [];
  rotateAnnotations(state, 'z');
  assert.equal(state.lines[0].view, 'right');
});
