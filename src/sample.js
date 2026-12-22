import { makeBox, makeCylinder } from 'replicad';

/** 範例件: 100x60x10 板, 4 個 ⌀8 通孔 + 中央沉頭孔, 四角 R6 圓角, 一個凸台 */
export function samplePart() {
  let s = makeBox([0, 0, 0], [100, 60, 10]);
  s = s.fillet(6, (e) => e.inDirection('Z'));
  s = s.fuse(makeCylinder(10, 8, [72, 30, 10], [0, 0, 1]));
  for (const [x, y] of [[10, 10], [90, 10], [10, 50], [90, 50]]) s = s.cut(makeCylinder(4, 10, [x, y, 0]));
  s = s.cut(makeCylinder(4, 10, [40, 30, 0])).cut(makeCylinder(8, 4, [40, 30, 6]));
  return s.simplify();
}
