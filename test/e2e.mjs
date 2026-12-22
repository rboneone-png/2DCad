// 瀏覽器端到端測試: node test/e2e.mjs [網址]
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const url = process.argv[2] || 'http://localhost:4173/';
const out = process.env.SHOTS || 'test-results';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, acceptDownloads: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const texts = () => page.$$eval('#sheet svg text.DIM', (n) => n.map((x) => x.textContent));
const done = () => page.waitForFunction(() => !/計算中|讀取中/.test(document.querySelector('#status').textContent), null, { timeout: 90000 });
const set = async (sel, v) => { await page.fill(sel, v); await page.press(sel, 'Enter'); await page.waitForTimeout(200); await done(); };
const save = async (button) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(button)]); return readFile(await d.path(), 'utf8'); };

await page.goto(url);
await page.click('#sample');
await page.waitForSelector('#sheet svg text.DIM', { timeout: 90000 });
assert.ok((await texts()).includes('100'));
await page.screenshot({ path: `${out}/loaded.png` });

await set('#size-x', '120');
assert.ok((await texts()).includes('120'), '改長度');
await page.click('#undo'); await done();
assert.ok((await texts()).includes('100'), '復原');
await page.click('#redo'); await done();
assert.ok((await texts()).includes('120'), '重做');

await page.click('#sheet text.DIM:text-is("5×⌀8")');
await set('#dimValue', '10');
assert.ok((await texts()).includes('5×⌀10'), `從尺寸改孔徑: ${await texts()} ${await page.textContent('#status')}`);

await set('#hole0-x', '15');
assert.match(await page.textContent('#status'), /完成/);

await page.click('#sheet text.DIM:text-is("120")');
await page.fill('#dimPanel input[placeholder="±0.05"]', '±0.1'); await page.press('#dimPanel input[placeholder="±0.05"]', 'Tab');
assert.ok((await texts()).includes('120 ±0.1'), '公差');

const label = page.locator('#sheet text.DIM:text-is("120 ±0.1")');
const b = await label.boundingBox();
await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
await page.mouse.down(); await page.mouse.move(b.x + b.width / 2, b.y + 40, { steps: 5 }); await page.mouse.up();
const moved = (await label.boundingBox()).y - b.y;
assert.ok(moved > 10 && moved < 60, `拖曳距離 ${moved}`);

const count = (await texts()).length;
await page.click('[data-mode="h"]');
const snaps = page.locator('#sheet .snap');
await snaps.nth(0).click();
const n = await snaps.count();
for (let i = 1; i < n && (await texts()).length === count; i++) {
  await snaps.nth(i).click({ force: true });
  if (!(await page.locator('#sheet .snap').count())) break;
}
await page.waitForTimeout(200);
assert.equal((await texts()).length, count + 1, '手動新增');
await page.click('#delete');
await page.waitForTimeout(200);
assert.equal((await texts()).length, count, '刪除');

const project = await save('#save');
const dxf = await save('#dxf');
assert.match(dxf, /AC1009/);
assert.match(await save('#stp'), /ISO-10303-21/);
await page.screenshot({ path: `${out}/edited.png` });
await page.emulateMedia({ media: 'print' });
await page.pdf({ path: `${out}/drawing.pdf`, preferCSSPageSize: true, printBackground: true });
await page.emulateMedia({ media: 'screen' });

// 重新整理後開啟專案與 STEP
await page.reload();
await page.setInputFiles('#project', { name: 'p.2dcad.json', mimeType: 'application/json', buffer: Buffer.from(project) });
await page.waitForSelector('#sheet svg text.DIM', { timeout: 90000 });
assert.ok((await texts()).includes('120 ±0.1'), '開啟專案');
await page.setInputFiles('#file', { name: 'a.step', mimeType: 'application/step', buffer: Buffer.from(await save('#stp')) });
await page.waitForFunction(() => /已載入 a/.test(document.querySelector('#status').textContent), null, { timeout: 90000 });
assert.ok((await texts()).includes('120'), '開啟 STEP');
await page.setInputFiles('#file', { name: 'bad.step', mimeType: 'application/step', buffer: Buffer.from('not a step') });
await page.waitForSelector('#status.error');

assert.deepEqual(errors.filter((e) => !/WebGL|GPU/.test(e) && !/STEP|step/i.test(e)), []);
await browser.close();
console.log('e2e 通過');
