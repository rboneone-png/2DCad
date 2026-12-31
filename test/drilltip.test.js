import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBox, measureVolume, draw } from 'replicad';
import { init } from './setup.js';
import { features, editHole } from '../src/kernel.js';

await init();

const box = () => makeBox([-30, -30, -30], [30, 30, 30]);
/** 從 +Z 面往下鑽的盲孔 (含尖角),再轉到指定的面 */
function drilled(radius, depth, angle, turn, x = 0, y = 0) {
  const tip = radius / Math.tan((angle * Math.PI) / 360);
  const drill = draw([0, 31]).lineTo([radius, 31]).lineTo([radius, 30 - depth]).lineTo([0, 30 - depth - tip]).close()
    .sketchOnPlane('XZ').revolve([0, 0, 1]).translate([x, y, 0]);
  return box().cut(turn ? drill.rotate(turn[0], [0, 0, 0], turn[1]) : drill).simplify();
}
const faces = [null, [180, [1, 0, 0]], [90, [0, 1, 0]], [-90, [0, 1, 0]], [90, [1, 0, 0]], [-90, [1, 0, 0]]];

test('尖底盲孔:改直徑和深度,尖角角度不變', () => {
  for (const angle of [118, 135, 90, 60]) {
    for (const turn of angle === 118 ? faces : [null, faces[3]]) {
      const part = drilled(4, 12, angle, turn);
      const h = features(part).holes[0];
      assert.equal(h.through, false, `${angle}° 不是通孔`);
      for (const [change, radius, depth] of [[{ newRadius: 5 }, 5, 12], [{ newDepth: 20 }, 4, 20], [{ newRadius: 3, newDepth: 6 }, 3, 6]]) {
        const res = editHole(part, { at: h.start, radius: h.radius, ...change });
        const want = drilled(radius, depth, angle, turn);
        assert.ok(Math.abs(measureVolume(res.shape) - measureVolume(want)) < 0.05, `${angle}° ${JSON.stringify(turn)} ${JSON.stringify(change)}: ${measureVolume(res.shape)} / ${measureVolume(want)}`);
        assert.equal(res.shape.faces.length, want.faces.length);
        assert.equal(res.warning, null);
      }
    }
  }
});

test('尖底盲孔可以移動', () => {
  const part = drilled(4, 12, 118, null);
  const h = features(part).holes[0];
  const res = editHole(part, { at: h.start, radius: h.radius, move: [10, -8, 0] });
  const moved = features(res.shape).holes[0];
  assert.ok(Math.abs(moved.start[0] - 10) < 1e-3 && Math.abs(moved.start[1] + 8) < 1e-3);
  assert.ok(Math.abs(measureVolume(res.shape) - measureVolume(part)) < 0.05);
});
