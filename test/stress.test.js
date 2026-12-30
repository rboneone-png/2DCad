// 版面組合壓力測試的快速版 (完整版:node test/stress.mjs 1500 [STEP 檔…])
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('隨機版面組合符合版面規則', () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('./stress.mjs', import.meta.url)), '300'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});
