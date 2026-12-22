import { createRequire } from 'node:module';
import path from 'node:path';
import { setOC } from 'replicad';

const require = createRequire(import.meta.url);

export async function init() {
  const file = require.resolve('replicad-opencascadejs');
  globalThis.require = require;
  globalThis.__dirname = path.dirname(file);
  const opencascade = (await import('replicad-opencascadejs')).default;
  const wasm = (await import('node:fs')).readFileSync(path.join(path.dirname(file), 'replicad_single.wasm'));
  setOC(await opencascade({ wasmBinary: wasm }));
}

export { samplePart } from '../src/sample.js';
