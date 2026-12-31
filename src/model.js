// 操作歷程:重播修改步驟,並讓孔在修改前後保有同一個編號
import { autoSection } from './autosection.js';
import { applyOp, features, bbox, project, sectionView, explode, VIEWS } from './kernel.js';

const AXES = ['x', 'y', 'z'];

function mapPoint(p, op, result) {
  if (op.type === 'stretch') {
    const i = AXES.indexOf(op.axis);
    return p.map((v, k) => (k === i && v > result.cut ? v + op.delta : v));
  }
  if (op.type === 'rotate') {
    const [x, y, z] = p;
    return { x: [x, -z, y], y: [z, y, -x], z: [-y, x, z] }[op.axis];
  }
  return p;
}

function assignIds(prev, next, op, result, counter) {
  const free = [...next];
  const coax = (h, t) => [0, 1, 2].every((i) => AXES[i] === h.axis || Math.abs(h.start[i] - t[i]) < 1e-3);
  for (const old of prev) {
    let want = mapPoint(old.start, op, result);
    if (op.type === 'hole' && op.move && coax(old, op.at)) want = want.map((v, i) => v + op.move[i]);
    let best = -1;
    let score = Infinity;
    free.forEach((h, i) => {
      const s = Math.hypot(...h.start.map((v, k) => v - want[k])) + Math.abs(h.radius - old.radius) * 0.01;
      if (s < score) { score = s; best = i; }
    });
    if (best >= 0) free.splice(best, 1)[0].id = old.id;
  }
  for (const h of free) h.id = counter.n++;
}

export class Model {
  constructor(shape) {
    const f = features(shape);
    this.counter = { n: 1 };
    f.holes.forEach((h) => { h.id = this.counter.n++; });
    this.cache = [{ key: '', shape, features: f, warnings: [] }];
  }

  /** steps = [[op, ...], ...];任一步失敗會丟出錯誤,先前狀態不受影響 */
  build(steps) {
    let cur = this.cache[0];
    for (let n = 0; n < steps.length; n++) {
      const key = JSON.stringify(steps.slice(0, n + 1));
      if (this.cache[n + 1]?.key !== key) {
        let { shape, features: f } = cur;
        const warnings = [...cur.warnings];
        for (const op of steps[n]) {
          const res = applyOp(shape, op);
          const nf = features(res.shape);
          assignIds(f.holes, nf.holes, op, res, this.counter);
          if (op.force && nf.holes.length < f.holes.length) warnings.push(`強制修改切掉了 ${f.holes.length - nf.holes.length} 個孔,請確認`);
          shape = res.shape;
          f = nf;
          if (res.warning) warnings.push(res.warning);
        }
        this.cache.length = n + 1;
        this.cache.push({ key, shape, features: f, warnings });
      }
      cur = this.cache[n + 1];
    }
    this.current = cur;
    return cur;
  }

  snapshot(steps, section = null, factor = 0, auto = false, fast = false) {
    const { shape, features: f, warnings } = this.build(steps);
    const views = Object.fromEntries(Object.keys(VIEWS).map((v) => [v, project(shape, v, fast)]));
    const place = (sec) => { views[{ y: 'front', x: 'right', z: 'top' }[sec.axis]] = sectionView(shape, sec, fast); };
    let used = section;
    if (section) place(section);
    else if (auto && !fast) { // 快速模式不自動剖 (切割複雜曲面也很慢)
      used = autoSection(f, bbox(shape));
      // 自動剖面算不出來時退回一般視圖,不讓整張圖失敗
      if (used) try { place(used); } catch { used = null; }
    }
    let feats = f;
    if (factor > 0 && f.parts.length > 1) {
      const e = explode(shape, factor);
      views.iso = project(e.shape, 'iso', fast);
      feats = { ...f, parts: f.parts.map((p, i) => ({ ...p, offset: e.offsets[i] })) };
    }
    return { views, features: feats, bbox: bbox(shape), warnings, section: used, fast };
  }
}
