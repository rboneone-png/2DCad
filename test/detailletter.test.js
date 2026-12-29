// 局部放大的代號可以單獨移動
import test from 'node:test';
import assert from 'node:assert/strict';
import { detailPrims } from '../src/views.js';

test('原處代號依拖曳量移動,放大圖不動', () => {
  const n = { id: 'a', c: [0, 0], r: 5, k: 2 };
  const view = { x: 10, y: 10, scale: 1, lo: [0, 0] };
  const draw = (shift) => detailPrims(n, [100, 100], { visible: [], hidden: [] }, view, (v, q) => [v.x + q[0], v.y + q[1]], 'B', { note: 'a' }, 0, shift);
  const [before, after] = [draw(), draw([7, -3])];
  const letter = (list) => list.find((p) => p.text === 'B');
  assert.deepEqual(letter(after).p, [letter(before).p[0] + 7, letter(before).p[1] - 3]);
  assert.equal(letter(after).label, 'detail:a');
  assert.equal(letter(after).note, undefined);
  assert.deepEqual(after.filter((p) => p.text !== 'B'), before.filter((p) => p.text !== 'B'));
});
