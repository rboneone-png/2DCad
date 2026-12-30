import opencascade from 'replicad-opencascadejs';
import wasmUrl from 'replicad-opencascadejs/wasm?url';
import { setOC } from 'replicad';
import { loadStep, project, sectionView } from './kernel.js';
import { direction } from './extraviews.js';
import { stepNames } from './names.js';
import { Model } from './model.js';
import { samplePart } from './sample.js';

/** 下載核心並回報進度 (約 22 MB,第一次之後由瀏覽器快取) */
async function download() {
  const res = await fetch(wasmUrl);
  if (!res.ok || !res.body) throw new Error('CAD 核心下載失敗,請檢查網路後重新整理');
  const chunks = [];
  let size = 0;
  let shown = -1;
  for (const reader = res.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    const percent = Math.min(99, Math.floor((size / __WASM_BYTES__) * 100));
    if (percent !== shown) { shown = percent; self.postMessage({ progress: percent }); }
  }
  return new Blob(chunks).arrayBuffer();
}

const ready = download().then((wasmBinary) => opencascade({ wasmBinary })).then((oc) => {
  setOC(oc);
  self.postMessage({ progress: 100 });
});
ready.catch(() => {});
let model;

let names = [];
const geometry = (shape, view, fast) => (view.kind === 'section' ? sectionView(shape, view, fast) : project(shape, direction(view), fast));
const snapshot = (steps, section, explode, auto, fast, extra = []) => {
  const snap = model.snapshot(steps, section, explode, auto, fast);
  const { shape } = model.current;
  const extras = extra.flatMap((e) => {
    // 模型改過後剖切位置可能落在零件外,那個剖面就不畫
    try { return [{ ...e, geo: geometry(shape, e, fast) }]; } catch (err) { if (e.kind === 'section') return []; throw err; }
  });
  return { ...snap, extras, names, mesh: shape.mesh({ tolerance: 0.1, angularTolerance: 15 }), edges: shape.meshEdges({ tolerance: 0.1 }) };
};

const commands = {
  async load({ text, steps, section, explode, auto, fast, extra }) {
    const shape = text ? await loadStep(new Blob([text])) : samplePart();
    const source = text || await shape.blobSTEP().text();
    model = new Model(shape);
    const count = model.cache[0].features.parts.length;
    names = count > 1 ? stepNames(source, count) : [];
    return { ...snapshot(steps || [], section, explode, auto, fast, extra), source };
  },
  build: ({ steps, section, explode, auto, fast, extra }) => snapshot(steps, section, explode, auto, fast, extra),
  // 組合件的單一零件另外出圖,不影響目前模型
  part({ index, auto, fast }) {
    const solid = model.current.shape.solids[index];
    return new Model(solid.clone()).snapshot([], null, 0, auto, fast);
  },
  // 投影視圖的預覽
  project: ({ view, fast }) => geometry(model.current.shape, view, fast),
  step: async () => ({ text: await model.current.shape.blobSTEP().text() }),
};

self.onmessage = async ({ data }) => {
  const { id, cmd, ...args } = data;
  try {
    await ready;
    self.postMessage({ id, result: await commands[cmd](args) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'CAD 核心運算失敗,已保留原模型';
    self.postMessage({ id, error: msg });
  }
};
