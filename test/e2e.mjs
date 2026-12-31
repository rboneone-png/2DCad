// 瀏覽器端到端測試: node test/e2e.mjs [網址]
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const url = process.argv[2] || 'http://localhost:4173/';
const out = process.env.SHOTS || 'test-results';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, acceptDownloads: true });
// 原生存檔視窗無法自動操作,一般流程走下載
await page.addInitScript(() => { delete window.showSaveFilePicker; });
const errors = [];
page.on('dialog', (d) => d.accept());
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const texts = () => page.$$eval('#sheet svg text.DIM', (n) => n.map((x) => x.textContent));
// 按鈕收在分頁與選單裡,操作前先切過去
const reveal = async (sel) => {
  const where = await page.$eval(sel, (n) => ({ tab: n.closest('[data-panel]')?.dataset.panel, menu: n.closest('[popover]')?.id }));
  if (where.tab) await page.click(`[data-tab="${where.tab}"]`);
  if (where.menu && !(await page.isVisible(sel))) await page.click(`[popovertarget="${where.menu}"]`);
};
const press = async (sel) => { await reveal(sel); await page.click(sel); };
const done = () => page.waitForFunction(() => !/計算中|讀取中/.test(document.querySelector('#status').textContent), null, { timeout: 90000 });
const set = async (sel, v) => { await page.fill(sel, v); await page.press(sel, 'Enter'); await page.waitForTimeout(200); await done(); };
const save = async (button) => { await reveal(button); const [d] = await Promise.all([page.waitForEvent('download'), page.click(button)]); return readFile(await d.path(), 'utf8'); };

await page.goto(url);
await page.click('#sample');
await page.waitForSelector('#sheet svg text.DIM', { timeout: 90000 });
assert.ok((await texts()).includes('100'));
await page.screenshot({ path: `${out}/loaded.png` });
// 範例零件有沉頭孔:預設自動剖面;之後的測試改用不剖切的視圖
assert.match(await page.textContent('#autoNote'), /目前自動使用.*剖面/, '自動剖面');
assert.ok(await page.locator('#sheet line.HATCH').count() > 3, '剖面線');
await page.selectOption('#section', ''); await page.waitForTimeout(300); await done();
assert.equal(await page.locator('#sheet line.HATCH').count(), 0, '關閉剖面');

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
// 自動鎖點:點在角落附近即可吸附到端點
await page.click('#sheet text.DIM:text-is("60")'); // 選取任一尺寸不影響新增
await press('[data-mode="lin"]');
// 取前視圖最下方水平線的兩端 (圖紙座標 → 螢幕座標)
const ends = await page.evaluate(() => {
  const svg = document.querySelector('#sheet svg');
  const lines = [...svg.querySelectorAll('line.OUTLINE')].map((l) => ['x1', 'y1', 'x2', 'y2'].map((k) => +l.getAttribute(k)))
    .filter((l) => Math.abs(l[1] - l[3]) < 0.01).sort((a, b) => b[1] - a[1] || Math.abs(b[2] - b[0]) - Math.abs(a[2] - a[0]));
  const [x1, y, x2] = lines[0];
  return [[x1, y], [x2, y]].map((p) => { const q = new DOMPoint(...p).matrixTransform(svg.getScreenCTM()); return [q.x, q.y]; });
});
await page.mouse.move(ends[0][0] + 5, ends[0][1] + 4);
assert.match(await page.textContent('#sheet .snapName'), /端點|交點/, '顯示鎖點類型');
await page.mouse.down(); await page.mouse.up();
await page.mouse.move(ends[1][0] - 4, ends[1][1] + 5);
await page.mouse.down(); await page.mouse.up();
// 第三下放置尺寸線:放在兩點下方 → 水平尺寸
await page.mouse.move((ends[0][0] + ends[1][0]) / 2, ends[0][1] + 25);
await page.mouse.down(); await page.mouse.up();
await page.waitForTimeout(200);
assert.equal((await texts()).length, count + 1, '鎖點新增尺寸');
assert.equal(await page.locator('#sheet .stale').count(), 0);

// 手勢:滾輪縮放、拖曳平移、雙擊全圖
const viewBox = () => page.getAttribute('#sheet svg', 'viewBox');
const full = await viewBox();
const board = await page.locator('#sheet').boundingBox();
const empty = [board.x + 30, board.y + 30];
await page.mouse.move(...empty);
await page.mouse.wheel(0, -500);
await page.waitForTimeout(100);
const zoomed = await viewBox();
assert.ok(+zoomed.split(' ')[2] < +full.split(' ')[2], '滾輪縮放');
await page.mouse.down(); await page.mouse.move(empty[0] + 80, empty[1] + 60, { steps: 4 }); await page.mouse.up();
assert.notEqual(await viewBox(), zoomed, '拖曳平移');
await press('#fit');
assert.equal(await viewBox(), full, '全圖');

// 觸控:雙指縮放、兩指點復原、三指點重做
const cdp = await page.context().newCDPSession(page);
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
const mid = [board.x + board.width / 2, board.y + board.height / 2];
const pair = (d) => [[mid[0] - d, mid[1]], [mid[0] + d, mid[1]]];
await touch('touchStart', pair(40));
for (const d of [60, 90, 130]) await touch('touchMove', pair(d));
await touch('touchEnd', []);
assert.ok(+(await viewBox()).split(' ')[2] < +full.split(' ')[2], '雙指放大');
await press('#fit');
const before2 = (await texts()).length;
await touch('touchStart', pair(40)); await touch('touchEnd', []);
await page.waitForTimeout(300);
assert.equal((await texts()).length, before2 - 1, '兩指點復原');
await touch('touchStart', [...pair(40), [mid[0], mid[1] + 60]]); await touch('touchEnd', []);
await page.waitForTimeout(300);
assert.equal((await texts()).length, before2, '三指點重做');
const newDim = await page.locator('#sheet svg text.DIM').last();
await newDim.click();
await page.click('#delete');
await page.waitForTimeout(200);
assert.equal((await texts()).length, count, '刪除');

// 文字:新增、修改、拖曳、刪除、復原
await page.click('#sheet text.DIM:text-is("60")');
assert.ok(await page.isVisible('#canvas #dimPanel #dimValue'), '點尺寸跳出修改框');
await page.click('#closePanel');
await page.waitForTimeout(200);
assert.equal(await page.locator('#closePanel').count(), 0, '關閉修改框');
await press('[data-mode="text"]');
const area = await page.locator('#sheet').boundingBox();
await page.mouse.click(area.x + area.width * 0.45, area.y + area.height * 0.62);
await page.fill('#noteText', '去毛邊\nSUS304');
// 直接點圖面 (不按完成) 也要保留剛輸入的文字
await page.mouse.click(area.x + 30, area.y + 30);
await page.waitForTimeout(200);
const notes = () => page.$$eval('#sheet svg text.userText', (n) => n.map((x) => x.textContent));
assert.deepEqual(await notes(), ['去毛邊', 'SUS304'], '新增文字');
const note = page.locator('#sheet text.userText').first();
const from = await note.boundingBox();
await page.mouse.move(from.x + 4, from.y + from.height / 2);
await page.mouse.down(); await page.mouse.move(from.x + 64, from.y + from.height / 2, { steps: 4 }); await page.mouse.up();
await page.waitForTimeout(200);
assert.ok((await note.boundingBox()).x > from.x + 40, '拖曳文字');
await page.selectOption('#noteSize', '7');
await page.click('#delete');
await page.waitForTimeout(200);
assert.deepEqual(await notes(), [], '刪除文字');
await page.click('#undo'); await page.waitForTimeout(200);
assert.deepEqual(await notes(), ['去毛邊', 'SUS304'], '復原文字');

// 引線、粗糙度、幾何公差、基準、螺紋
const tapSheet = async (fx, fy) => { const a = await page.locator('#sheet').boundingBox(); await page.mouse.click(a.x + a.width * fx, a.y + a.height * fy); await page.waitForTimeout(150); };
const corner = () => page.evaluate(() => {
  const svg = document.querySelector('#sheet svg');
  const l = [...svg.querySelectorAll('line.OUTLINE')].find((x) => x.getAttribute('y1') === x.getAttribute('y2'));
  const q = new DOMPoint(+l.getAttribute('x1'), +l.getAttribute('y1')).matrixTransform(svg.getScreenCTM());
  return [q.x, q.y];
});
for (const [mode, spot] of [['leader', [0.6, 0.55]], ['gdt', [0.62, 0.62]], ['datum', [0.45, 0.56]]]) {
  await press(`[data-mode="${mode}"]`);
  const [x, y] = await corner();
  await page.mouse.click(x, y); await page.waitForTimeout(150);
  await tapSheet(...spot);
  assert.ok(await page.isVisible('#dimPanel'), mode);
  await page.click('#closePanel'); await page.waitForTimeout(150);
}
await press('[data-mode="rough"]');
await tapSheet(0.3, 0.58);
await page.fill('#noteText', '1.6'); await page.click('#closePanel'); await page.waitForTimeout(200);
assert.ok((await page.$$eval('#sheet svg text', (n) => n.map((x) => x.textContent))).includes('Ra 1.6'), '粗糙度');
await page.click('#sheet text.DIM:text-is("5×⌀10")');
await page.selectOption('#thread', 'M12'); await page.waitForTimeout(200);
assert.ok((await texts()).includes('5×M12×1.75'), `螺紋 ${await texts()}`);
await page.click('#closePanel'); await page.waitForTimeout(150);
await page.fill('[data-title="tolerance"]', 'ISO 2768-m').catch(async () => { await page.click('summary:text("標題欄")'); await page.fill('[data-title="tolerance"]', 'ISO 2768-m'); });
await page.press('[data-title="tolerance"]', 'Tab'); await page.waitForTimeout(200);
assert.ok(await page.locator('#sheet line.CENTER').count() > 5, '中心線');

const project = await save('#save');
const dxf = await save('#dxf');
assert.match(dxf, /AC1009/);
assert.match(await save('#stp'), /ISO-10303-21/);
assert.match(await save('#save3d'), /ISO-10303-21/);
// 虛線可全部隱藏、個別顯示
const dashed = () => page.locator('#sheet svg .HIDDEN').count();
const before = await dashed();
assert.ok(before > 0, '原本有虛線');
await press('#dashNone'); await done(); await page.waitForTimeout(200);
assert.equal(await dashed(), 0, '全部隱藏');
await reveal('#dash-right');
await page.check('#dash-right'); await page.waitForTimeout(200);
assert.ok((await dashed()) > 0, '單一視圖顯示');
await press('#dashAll'); await page.waitForTimeout(200);
assert.equal(await dashed(), before, '全部顯示');
await page.screenshot({ path: `${out}/edited.png` });
await page.emulateMedia({ media: 'print' });
await page.pdf({ path: `${out}/drawing.pdf`, preferCSSPageSize: true, printBackground: true });
await page.emulateMedia({ media: 'screen' });

// 重新整理後開啟專案與 STEP
await page.reload();
await page.click('#restore');
await page.waitForSelector('#sheet svg text.DIM', { timeout: 90000 });
assert.ok((await texts()).includes('5×M12×1.75'), '還原自動暫存');
await page.reload();
await page.setInputFiles('#project', { name: 'p.2dcad.json', mimeType: 'application/json', buffer: Buffer.from(project) });
await page.waitForSelector('#sheet svg text.DIM', { timeout: 90000 });
assert.ok((await texts()).includes('120 ±0.1'), '開啟專案');
assert.equal(await page.locator('#sheet text.userText').count(), 6, '專案保留文字與註解');
await page.setInputFiles('#file', { name: 'a.step', mimeType: 'application/step', buffer: Buffer.from(await save('#stp')) });
await page.waitForFunction(() => /已載入 a/.test(document.querySelector('#status').textContent), null, { timeout: 90000 });
assert.ok((await texts()).includes('120'), '開啟 STEP');
await page.setInputFiles('#file', { name: 'bad.step', mimeType: 'application/step', buffer: Buffer.from('not a step') });
await page.waitForSelector('#status.error');

// 改圓角、剖視、局部放大、組合件
await page.click('#sample'); await done();
await page.waitForFunction(() => /已載入 範例零件/.test(document.querySelector('#status').textContent), null, { timeout: 90000 });
await set('#fillet-z', '10');
assert.ok((await texts()).includes('4×R10'), `改圓角 ${await texts()} ${await page.textContent('#status')}`);
await page.selectOption('#section', 'y'); await page.waitForTimeout(200); await done();
assert.ok(await page.locator('#sheet line.HATCH').count() > 3, '剖面線');
assert.ok((await page.$$eval('#sheet svg text', (n) => n.map((x) => x.textContent))).includes('剖面 A-A'));
await press('[data-mode="detail"]');
const c = await corner();
await page.mouse.click(c[0], c[1]); await page.waitForTimeout(300);
await page.selectOption('#detailK', '4'); await page.waitForTimeout(200);
assert.ok((await page.$$eval('#sheet svg text', (n) => n.map((x) => x.textContent))).some((t) => t.startsWith('詳圖 B')), '局部放大');
await page.click('#closePanel'); await page.waitForTimeout(150);
await page.screenshot({ path: `${out}/section.png` });
await page.setInputFiles('#file', 'test/fixtures/assembly.step');
await page.waitForFunction(() => /已載入 assembly/.test(document.querySelector('#status').textContent), null, { timeout: 90000 });
await set('#bom1-name', '底板');
assert.ok((await page.$$eval('#sheet svg text', (n) => n.map((x) => x.textContent))).includes('底板'), '零件表');
await page.screenshot({ path: `${out}/assembly.png` });

console.log('step: explode');
// 爆炸圖 (目前開著組合件)
const iso = () => page.$$eval('#sheet svg circle.DIM', (n) => n.map((c) => c.getAttribute('cx') + ',' + c.getAttribute('cy')).join());
const before3 = await iso();
await page.selectOption('#explode', '2'); await page.waitForTimeout(300); await done();
assert.notEqual(await iso(), before3, '爆炸圖');

console.log('step: table');
// 第一角法、孔表、階梯剖面、公司圖框
await page.click('#sample');
await page.waitForFunction(() => /已載入 範例零件/.test(document.querySelector('#status').textContent), null, { timeout: 90000 });
const all = () => page.$$eval('#sheet svg text', (n) => n.map((x) => x.textContent));
await reveal('#angle'); await page.selectOption('#angle', 'first'); await page.waitForTimeout(200);
assert.ok((await all()).includes('第一角法'), '第一角法');
await reveal('#holeTable'); await page.check('#holeTable'); await page.waitForTimeout(200);
assert.ok((await all()).includes('A1') && (await all()).includes('編號'), '孔表');
await page.selectOption('#section', 'y'); await page.waitForTimeout(200); await done();
await page.click('summary:text("階梯剖面")');
await page.locator('.stepHole').nth(0).check(); await page.waitForTimeout(300); await done();
await page.locator('.stepHole').nth(2).check(); await page.waitForTimeout(300); await done();
assert.match(await page.textContent('#status'), /完成/, '階梯剖面');
assert.ok(await page.locator('#sheet line.HATCH').count() > 3);
if (!(await page.isVisible('[data-title="company"]'))) await page.click('summary:text("標題欄")');
await set('[data-title="company"]', '測試公司');
const png = await page.screenshot({ clip: { x: 0, y: 0, width: 80, height: 30 } });
await page.setInputFiles('#logo', { name: 'logo.png', mimeType: 'image/png', buffer: png });
await page.waitForSelector('#sheet svg image', { state: 'attached' });
await page.screenshot({ path: `${out}/table.png` });

console.log('step: v1.5');
// 版次、配合公差、上視圖剖面、直接下載 PDF
await set('[data-title="name"]', '中文品名');
await page.fill('[data-title="revisions"]', 'A, 2026-12-01, 初版'); await page.press('[data-title="revisions"]', 'Tab'); await page.waitForTimeout(200);
assert.ok((await all()).includes('初版'), '版次');
await page.selectOption('#section', 'z'); await page.waitForTimeout(300); await done();
assert.ok((await all()).includes('剖面 A-A'), '上視圖剖面');
await page.selectOption('#section', ''); await page.waitForTimeout(300); await done();
await page.click('#sheet text.DIM:text-is("⌀20")');
await page.selectOption('#fitClass', 'h6'); await page.waitForTimeout(200);
assert.ok((await all()).includes('⌀20 h6 (0/-0.013)'), '配合公差');
await reveal('#pdf');
const [pdfFile] = await Promise.all([page.waitForEvent('download'), page.click('#pdf')]);
const pdf = await readFile(await pdfFile.path());
assert.ok(pdf.subarray(0, 8).toString() === '%PDF-1.4' && pdf.length > 5000, 'PDF');
await writeFile(`${out}/direct.pdf`, pdf);

// 組合件:各零件出圖
await page.setInputFiles('#file', 'test/fixtures/assembly.step');
await page.waitForFunction(() => /已載入 assembly/.test(document.querySelector('#status').textContent), null, { timeout: 90000 });
const [partsZip] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('#parts')]);
const partsBytes = await readFile(await partsZip.path());
for (const ext of ['.dxf', '.svg', '.pdf', '全部零件.pdf']) assert.ok(partsBytes.includes(ext), ext);

console.log('step: batch');
// 批次處理
const [bundle] = await Promise.all([
  page.waitForEvent('download', { timeout: 120000 }),
  page.setInputFiles('#batch', ['test/fixtures/assembly.step', 'test/fixtures/assembly.step']),
]);
const bytes = await readFile(await bundle.path());
for (const name of ['assembly.dxf', 'assembly.svg', 'assembly.pdf', 'assembly-2.dxf']) assert.ok(bytes.includes(name), name);
assert.ok(!bytes.includes('失敗清單'), '批次全部成功');

console.log('step: offline');
// 離線:service worker 存好檔案後,斷網重新整理仍可使用
await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 60000 });
await page.context().setOffline(true);
await page.reload();
await page.click('#sample');
await page.waitForSelector('#sheet svg text.DIM', { timeout: 60000 }).catch(async (e) => { console.log('offline status:', await page.textContent('#status'), errors.slice(-5)); throw e; });
await page.context().setOffline(false);

console.log('step: old projects');
// 舊版存的專案開啟後不走樣 (檔案由當時的版本實際存出)
const OLD_PROJECTS = {
  'project-v1.0.json': '10 10 100 18 30 40 4×R6 50 5×⌀8 6 60 90±0.1 ⌀16DP4 ⌀20',
  'project-v1.27.json': null,
};
for (const [file, list] of Object.entries(OLD_PROJECTS)) {
  await page.reload();
  await page.setInputFiles('#project', new URL(`./fixtures/${file}`, import.meta.url).pathname);
  await page.waitForSelector('#sheet svg text.DIM', { timeout: 90000 });
  await page.waitForFunction(() => document.querySelector('#status').textContent.startsWith('已載入'));
  const shown = (await texts()).map((t) => t.replaceAll(' ', '')).sort().join(' ');
  if (list) assert.equal(shown, list.split(' ').sort().join(' '), `${file} 尺寸和存檔時不同`);
  else assert.ok(shown.includes('90±0.1') && !shown.includes('(100)'), `${file} 缺少公差,或新增視圖仍重複標總寬: ${shown}`);
  assert.ok((await page.locator('#sheet text').allTextContents()).some((t) => /比例 1(\.5)?:1 /.test(t)), `${file} 比例改變`);
}
console.log('step: phone');
// 手機版面:圖面要佔畫面一半以上
// 支援選資料夾的瀏覽器:內容寫進使用者選的檔案;取消就不存
await page.evaluate(() => {
  window.saved = [];
  window.showSaveFilePicker = async ({ suggestedName }) => ({ createWritable: async () => ({ write: async (b) => window.saved.push([suggestedName, b.size]), close: async () => {} }) });
});
await reveal('#dxf');
await page.click('#dxf');
await page.waitForFunction(() => window.saved.length === 1);
assert.ok((await page.evaluate(() => window.saved[0]))[1] > 1000);
await page.evaluate(() => { window.showSaveFilePicker = async () => { throw new DOMException('', 'AbortError'); }; });
await reveal('#dxf');
await page.click('#dxf');
await page.waitForFunction(() => document.querySelector('#status').textContent === '已取消儲存');
// 開不了視窗時改用下載,並說明原因
await page.evaluate(() => { window.showSaveFilePicker = async () => { throw new DOMException('', 'SecurityError'); }; });
await reveal('#save');
await page.click('#save');
await page.waitForFunction(() => /SecurityError.*下載/.test(document.querySelector('#status').textContent));
const phone = await browser.newPage({ ...devices['Pixel 7'] });
await phone.goto(url);
await phone.tap('#sample');
await phone.waitForSelector('#sheet svg text.DIM', { timeout: 90000 });
const size = await phone.locator('#sheet').boundingBox();
const screen = phone.viewportSize();
assert.ok(size.height > screen.height * 0.5, `手機圖面高度 ${size.height}/${screen.height}`);
await phone.screenshot({ path: `${out}/phone.png` });
// 手機上選單要完整顯示在畫面內,分頁切換正常
await phone.tap('[popovertarget="menuExport"]');
const menu = await phone.locator('#menuExport').boundingBox();
assert.ok(menu && menu.x >= 0 && menu.x + menu.width <= screen.width && menu.height > 100, `手機選單 ${JSON.stringify(menu)}`);
await phone.screenshot({ path: `${out}/phone-menu.png` });
await phone.tap('[popovertarget="menuExport"]');
await phone.tap('[data-tab="note"]');
assert.ok(await phone.isVisible('[data-mode="detail"]') && !(await phone.isVisible('[data-mode="lin"]')), '手機分頁');
await phone.close();

assert.deepEqual(errors.filter((e) => !/WebGL|GPU/.test(e) && !/STEP|step/i.test(e)), []);
await browser.close();
console.log('e2e 通過');
