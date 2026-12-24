// 與背景 CAD 核心溝通
import { app } from './state.js';
import { $, status } from './dom.js';

let worker;
const pending = new Map();
let seq = 0;
export const call = (cmd, args) => new Promise((resolve, reject) => {
  pending.set(++seq, { resolve, reject });
  worker.postMessage({ id: seq, cmd, ...args });
});
function start() {
  worker = new Worker(new URL('../worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = receive;
  worker.onerror = () => status('CAD 核心載入失敗,請重新整理頁面', true);
}
function receive({ data }) {
  if (data.progress !== undefined) { showProgress(data.progress); return; }
  const p = pending.get(data.id);
  pending.delete(data.id);
  if (data.error) p.reject(new Error(data.error));
  else p.resolve(data.result);
}
start();

/** 中止進行中的運算:換一個新的核心 (原本載入的模型會消失,需重新載入) */
export function restart() {
  worker.terminate();
  for (const p of pending.values()) p.reject(new Error('已取消'));
  pending.clear();
  start();
}

function showProgress(percent) {
  $('#progress').hidden = percent >= 100;
  $('#progress').value = percent;
  const text = $('#status').textContent;
  // 只在等待核心時顯示百分比,不蓋掉其他訊息
  if (!/核心|讀取中|請開啟/.test(text)) return;
  status(percent < 100 ? `載入 CAD 核心 ${percent}%` : app.busy ? '讀取中…' : '請開啟 STEP 檔');
}
