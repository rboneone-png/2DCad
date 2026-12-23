import test from 'node:test';
import assert from 'node:assert/strict';
import { snapData, findSnap, findCurve, isOnGeometry } from '../src/snap.js';

const line = (a, b) => ({ t: 'line', p: [a, b] });
const data = snapData({
  visible: [line([0, 0], [10, 0]), line([4, -2], [4, 6]), { t: 'circle', c: [20, 0], r: 5 }],
  hidden: [],
});

test('鎖點類型與優先順序', () => {
  assert.equal(findSnap(data, [0.3, 0.2], 1).type, 'end');
  assert.deepEqual(findSnap(data, [4.2, 0.1], 1), { p: [4, 0], type: 'int' });
  assert.equal(findSnap(data, [5.1, 0.1], 0.5).type, 'mid');
  assert.equal(findSnap(data, [20.2, 0.1], 1).type, 'center');
  assert.equal(findSnap(data, [25.2, 0.1], 1).type, 'quad');
  assert.deepEqual(findSnap(data, [8, 0.3], 0.5), { p: [8, 0], type: 'on' });
  assert.equal(findSnap(data, [50, 50], 1), null);
});

test('圓的鎖定與過期判斷', () => {
  assert.equal(findCurve(data, [20, 5.3], 1).r, 5);
  assert.equal(findCurve(data, [40, 0], 1), null);
  assert.ok(isOnGeometry(data, [4, 0]));
  assert.ok(!isOnGeometry(data, [7, 3]));
});
