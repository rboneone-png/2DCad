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
 * 回傳要顯示在狀態列的訊息 (改用下載時說明原因), false = 使用者取消。
 */
export async function saveFile(name, produce) {
  const ext = name.split('.').pop().toLowerCase();
  const [description, type] = TYPES[ext];
  let handle = null;
  let why = '此瀏覽器不支援選資料夾 (可開啟瀏覽器設定「下載前詢問儲存位置」)';
  if (window.showSaveFilePicker) {
    try {
      // 同一個 id,下次開啟時回到上次的資料夾
      handle = await window.showSaveFilePicker({ suggestedName: name, id: '2dcad', types: [{ description, accept: { [type]: [`.${ext}`] } }] });
    } catch (e) {
      if (e.name === 'AbortError') { status('已取消儲存'); return false; }
      why = `瀏覽器擋下了選資料夾視窗:${e.name}`; // 改用下載
    }
  }
  const content = await produce();
  if (!handle) {
    download(content, name, type);
    return `${why},${name} 已用下載方式儲存`;
  }
  const file = await handle.createWritable();
  await file.write(new Blob([content], { type }));
  await file.close();
  return `已儲存 ${name}`;
}

/** 批次處理跑完時按鈕的效力已過期:支援選資料夾的瀏覽器要再按一下才能開視窗 */
export async function saveLater(name, produce) {
  if (!window.showSaveFilePicker || navigator.userActivation?.isActive) return saveFile(name, produce);
  const button = el('button', { id: 'saveNow', className: 'saveNow', textContent: `儲存 ${name} (選擇資料夾)` });
  button.onclick = async () => {
    try {
      const done = await saveFile(name, produce);
      if (done) { button.remove(); status(done); }
    } catch (e) {
      status(`儲存失敗:${e.message}`, true);
    }
  };
  document.getElementById('saveNow')?.remove();
  document.body.append(button);
  return false;
}
