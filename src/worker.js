import opencascade from 'replicad-opencascadejs';
import wasmUrl from 'replicad-opencascadejs/wasm?url';
import { setOC } from 'replicad';
import { loadStep } from './kernel.js';
import { stepNames } from './names.js';
import { Model } from './model.js';
import { samplePart } from './sample.js';

const ready = opencascade({ locateFile: () => wasmUrl }).then(setOC);
let model;

let names = [];
const snapshot = (steps, section, explode) => {
  const snap = model.snapshot(steps, section, explode);
  const { shape } = model.current;
  return { ...snap, names, mesh: shape.mesh({ tolerance: 0.1, angularTolerance: 15 }), edges: shape.meshEdges({ tolerance: 0.1 }) };
};

const commands = {
  async load({ text, steps, section, explode }) {
    const shape = text ? await loadStep(new Blob([text])) : samplePart();
    const source = text || await shape.blobSTEP().text();
    model = new Model(shape);
    const count = model.cache[0].features.parts.length;
    names = count > 1 ? stepNames(source, count) : [];
    return { ...snapshot(steps || [], section, explode), source };
  },
  build: ({ steps, section, explode }) => snapshot(steps, section, explode),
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
