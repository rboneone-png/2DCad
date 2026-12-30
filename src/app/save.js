// 存檔:瀏覽器支援時讓使用者選資料夾與檔名,否則下載到預設資料夾
import { el, status } from './dom.js';

const TYPES = {
  dxf: ['DXF 圖檔', 'application/dxf'],
  pdf: ['PDF', 'application/pdf'],
  step: ['STEP 模型', 'application/step'],
  json: ['2DCad 專案', 'application/json'],
  zip: ['ZIP 壓縮檔', 'application/zip'],
};

function download(content, name, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 先問存到哪裡再產生內容 (視窗只能在使用者剛按下時開啟,產生 PDF/ZIP 可能要很久)。
 * 回傳 true = 已存檔, false = 使用者取消。
 */
export async function saveFile(name, produce) {
  const ext = name.split('.').pop().toLowerCase();
  const [description, type] = TYPES[ext];
  let handle = null;
  if (window.showSaveFilePicker) {
    try {
      // 同一個 id,下次開啟時回到上次的資料夾
      handle = await window.showSaveFilePicker({ suggestedName: name, id: '2dcad', types: [{ description, accept: { [type]: [`.${ext}`] } }] });
    } catch (e) {
      if (e.name === 'AbortError') { status('已取消儲存'); return false; }
      // 瀏覽器不允許開視窗時改用下載
    }
  }
  const content = await produce();
  if (!handle) { download(content, name, type); return true; }
  const file = await handle.createWritable();
  await file.write(new Blob([content], { type }));
  await file.close();
  return true;
}

/** 批次處理跑完時按鈕的效力已過期:支援選資料夾的瀏覽器要再按一下才能開視窗 */
export async function saveLater(name, produce) {
  if (!window.showSaveFilePicker || navigator.userActivation?.isActive) return saveFile(name, produce);
  const button = el('button', { id: 'saveNow', className: 'saveNow', textContent: `儲存 ${name} (選擇資料夾)` });
  button.onclick = async () => {
    try {
      if (await saveFile(name, produce)) { button.remove(); status(`已儲存 ${name}`); }
    } catch (e) {
      status(`儲存失敗:${e.message}`, true);
    }
  };
  document.getElementById('saveNow')?.remove();
  document.body.append(button);
  return false;
}
