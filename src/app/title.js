// 公司名稱與 Logo
import { app } from './state.js';
import { $$, $, el, status } from './dom.js';
import { commit } from './session.js';

// ---- 公司圖框:公司名稱與 Logo 記在瀏覽器,之後開新圖自動帶入 ----
const COMPANY_KEY = '2dcad:company';
export function companyDefaults() {
  try { return JSON.parse(localStorage.getItem(COMPANY_KEY)) || {}; } catch { return {}; }
}
function rememberCompany() {
  const { company, logo } = app.state.title;
  try { localStorage.setItem(COMPANY_KEY, JSON.stringify({ company, logo })); } catch { /* 空間不足時略過 */ }
}
$$('[data-title]').forEach((i) => i.addEventListener('change', async () => {
  if (await commit((s) => { s.title[i.dataset.title] = i.value; })) rememberCompany();
}));
/** Logo 縮小到寬 400px 以內,避免自動暫存放不下 */
$('#logo').addEventListener('change', async () => {
  const file = $('#logo').files[0];
  $('#logo').value = '';
  if (!file) return;
  try {
    const image = await createImageBitmap(file);
    const k = Math.min(1, 400 / image.width, 240 / image.height);
    const canvas = el('canvas', { width: Math.round(image.width * k), height: Math.round(image.height * k) });
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    if (await commit((s) => { s.title.logo = canvas.toDataURL('image/png'); })) rememberCompany();
  } catch {
    status('無法讀取這個圖片檔 (請用 PNG 或 JPG)', true);
  }
});
$('#logoClear').onclick = async () => { if (await commit((s) => { delete s.title.logo; })) rememberCompany(); };
