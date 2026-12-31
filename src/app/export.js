// 匯出與批次處理
import { el, $, status, working } from './dom.js';
import { app } from './state.js';
import { toDxf } from '../dxf.js';
import { call } from './client.js';
import { setMode } from './interact.js';
import { plainSvg } from './sheet-view.js';
import { makePdf } from '../pdf.js';
import { svgFile } from '../svg.js';
import { sheet, autoDims } from '../drawing.js';
import { zip } from '../zip.js';
import { companyDefaults } from './title.js';
import { saveFile, saveLater } from './save.js';
import { pageSheet, pageCount } from '../pages.js';

// ---- 檔案 ----
/** 存檔並在狀態列回報結果 */
async function save(name, produce) {
  try {
    const done = await saveFile(name, produce);
    if (done) status(done);
  } catch (e) {
    status(`儲存失敗:${e.message}`, true);
  }
}
$('#dxf').onclick = () => {
  if (pageCount(app.state) < 2) return save(`${app.fileName}.dxf`, () => toDxf(app.drawn.prims, app.drawn.scale));
  return save(`${app.fileName}-dxf.zip`, () => zip(allPages().map((s, i) => ({ name: `${app.fileName}-p${i + 1}.dxf`, text: toDxf(s.prims, s.scale) }))));
};
// 多頁列印:另外排出每一頁 (按 Ctrl+P 也適用)
window.addEventListener('beforeprint', () => {
  if (app.snap && pageCount(app.state) > 1) $('#printPages').replaceChildren(...allPages().map(plainSvg));
});
window.addEventListener('afterprint', () => $('#printPages').replaceChildren());
$('#save3d').onclick = $('#stp').onclick = () => {
  if (app.busy) return;
  save(`${app.fileName}.step`, async () => (await call('step')).text);
};
$('#pdf').onclick = () => {
  setMode(null);
  save(`${app.fileName}.pdf`, () => { status('產生 PDF…'); return makePdf(allPages()); });
};
$('#print').onclick = () => {
  setMode(null);
  window.print();
};
/** 每一頁的圖紙 */
const allPages = () => Array.from({ length: pageCount(app.state) }, (_, i) => pageSheet(app.pageArgs, app.state, i + 1));
const exportFiles = async (s, name) => [
  { name: `${name}.dxf`, text: toDxf(s.prims, s.scale) },
  { name: `${name}.svg`, text: svgFile(s) },
  { name: `${name}.pdf`, data: await makePdf([s]) },
];
/** 組合件:每種零件各出一張圖,另附合併的 PDF */
export function exportParts() {
  if (app.busy) return;
  save(`${app.fileName}-零件圖.zip`, drawParts);
}
async function drawParts() {
  app.busy = true;
  working(true);
  const out = [];
  const sheets = [];
  const used = new Set();
  try {
    for (const [i, row] of app.drawn.rows.entries()) {
      status(`零件出圖 ${i + 1}/${app.drawn.rows.length}…`);
      const res = await call('part', { index: app.snap.features.parts.indexOf(row.part), auto: app.state.autoSection, fast: app.state.fast });
      const safe = row.name.replace(/[\\/:*?"<>|]/g, '_');
      let name = `${row.no}-${safe}`;
      for (let k = 2; used.has(name); k++) name = `${row.no}-${safe}-${k}`;
      used.add(name);
      const s = sheet({
        views: res.views, dims: autoDims(res, { holeTable: app.state.holeTable, style: app.state.dimStyle }), style: app.state.dimStyle, overrides: {}, features: res.features, bbox: res.bbox, section: res.section,
        paper: app.state.paper, angle: app.state.angle, holeTable: app.state.holeTable, title: { ...app.state.title, name: row.name, material: app.state.bom[row.key]?.material || app.state.title.material }, autoDetail: app.state.autoDetail,
      });
      sheets.push(s);
      out.push(...await exportFiles(s, name));
    }
    out.push({ name: `${app.fileName}-全部零件.pdf`, data: await makePdf(sheets) });
    return zip(out);
  } finally {
    app.busy = false;
    working(false);
  }
}
// ---- 批次處理:多個 STEP → DXF、SVG、PDF,打包成 ZIP ----
$('#batch').addEventListener('change', async () => {
  const files = [...$('#batch').files];
  $('#batch').value = '';
  if (!files.length) return;
  // 另開一個背景核心,不影響目前畫面上的圖
  let temp = null;
  // 單一檔案超過 3 分鐘就跳過,換新的核心處理下一個
  const ask = (args) => new Promise((resolve, reject) => {
    temp ||= new Worker(new URL('../worker.js', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => { temp.terminate(); temp = null; reject(new Error('超過 3 分鐘,零件太複雜 (例如真實螺紋)')); }, 180000);
    const settle = (fn, value) => { clearTimeout(timer); fn(value); };
    temp.onmessage = ({ data }) => {
      if (data.progress !== undefined) return;
      if (data.error) settle(reject, new Error(data.error));
      else settle(resolve, data.result);
    };
    temp.onerror = () => settle(reject, new Error('CAD 核心載入失敗'));
    temp.postMessage({ id: 1, cmd: 'load', ...args });
  });
  const out = [];
  const failed = [];
  const used = new Set();
  const settings = app.state;
  working(true);
  for (const [i, file] of files.entries()) {
    status(`批次處理 ${i + 1}/${files.length}…`);
    let name = file.name.replace(/\.(step|stp)$/i, '');
    for (let k = 2; used.has(name); k++) name = `${file.name.replace(/\.(step|stp)$/i, '')}-${k}`;
    used.add(name);
    try {
      const text = await file.text();
      // 精確投影超時的零件改用快速模式再試一次
      const res = await ask({ text, auto: settings.autoSection }).catch((e) => {
        if (!/超過/.test(e.message)) throw e;
        status(`批次處理 ${i + 1}/${files.length}(改用快速模式)…`);
        return ask({ text, fast: true });
      });
      const s = sheet({
        views: res.views, dims: autoDims(res, { holeTable: settings.holeTable, style: settings.dimStyle }), style: settings.dimStyle, overrides: {}, features: res.features, bbox: res.bbox, names: res.names, section: res.section,
        paper: settings.paper, angle: settings.angle, holeTable: settings.holeTable, title: { ...settings.title, ...companyDefaults(), name }, autoDetail: settings.autoDetail,
      });
      out.push(...await exportFiles(s, name));
    } catch (e) {
      failed.push(`${file.name}: ${e.message}`);
    }
  }
  temp?.terminate();
  working(false);
  if (failed.length) out.push({ name: '失敗清單.txt', text: failed.join('\n') });
  const summary = `批次完成:${files.length - failed.length} 個成功${failed.length ? `,${failed.length} 個失敗` : ''}`;
  status(summary, failed.length > 0);
  try {
    if (!(await saveLater('2dcad-batch.zip', () => zip(out)))) status(`${summary},請按下方按鈕儲存`, failed.length > 0);
  } catch (e) {
    status(`儲存失敗:${e.message}`, true);
  }
});
