// 短尺寸的箭頭翻到外側,也可手動反向
import test from 'node:test';
import assert from 'node:assert/strict';
import { dimPrims } from '../src/drawing.js';

const view = { x: 0, y: 0, lo: [0, 0], scale: 1 };
// 左端箭頭:尖端在 x=0,尾端在右邊代表箭頭在內側
const inward = (length, o = {}) => {
  const tri = dimPrims({ id: 'd', kind: 'h', p1: [0, 0], p2: [length, 0] }, view, o).find((p) => p.type === 'tri');
  return tri.pts[1][0] > tri.pts[0][0];
};

test('放得下時箭頭在內側,太短自動翻到外側,可手動反向', () => {
  assert.equal(inward(40), true);
  assert.equal(inward(2), false);
  assert.equal(inward(40, { flip: true }), false);
  assert.equal(inward(2, { flip: true }), true);
});
