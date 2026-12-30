// 進入點:串接各模組與按鈕
import { rotateAnnotations } from './anchor.js';
import { $, status, $$ } from './app/dom.js';
import { load, projectData, AUTO_KEY, history, commit } from './app/session.js';
import { app } from './app/state.js';
import './app/export.js';
import { saveFile } from './app/save.js';
import { gestures, setMode, mode } from './app/interact.js';
import { remove } from './app/dim-panel.js';
import { initMenus } from './app/menu.js';

const pick = (input, handle) => input.addEventListener('change', async () => {
  const file = input.files[0];
  input.value = '';
  if (file) handle(await file.text(), file.name);
});
pick($('#file'), (text, name) => load(text, name.replace(/\.(step|stp)$/i, '')));
pick($('#project'), (text) => {
  try {
    const p = JSON.parse(text);
    if (p.app !== '2dcad' || !p.source) throw new Error();
    load(p.source, p.fileName, p.state);
  } catch {
    status('不是 2DCad 專案檔', true);
  }
});
$('#sample').onclick = () => load(null, '範例零件');
$('#save').onclick = async () => {
  const name = `${app.fileName}.2dcad.json`;
  try {
    const done = await saveFile(name, () => JSON.stringify(projectData()));
    if (!done) return;
    app.dirty = false;
    status(done);
  } catch (e) {
    status(`儲存失敗:${e.message}`, true);
  }
};
const stored = (() => {
  try { return JSON.parse(localStorage.getItem(AUTO_KEY)); } catch { return null; }
})();
if (stored?.source) {
  $('#restore').hidden = false;
  $('#restore').textContent = `還原上次工作 (${stored.fileName})`;
  $('#restore').onclick = () => load(stored.source, stored.fileName, stored.state);
}
$('#undo').onclick = () => history(app.undo, app.redo);
$('#redo').onclick = () => history(app.redo, app.undo);
$('#fit').onclick = () => gestures.fit();
$('#zoomIn').onclick = () => gestures.zoom(1.4);
$('#zoomOut').onclick = () => gestures.zoom(1 / 1.4);
$('#paper').onchange = (e) => commit((s) => { s.paper = e.target.value; });
$('#angle').onchange = (e) => commit((s) => { s.angle = e.target.value; });
$('#unit').onchange = (e) => commit((s) => { s.dimStyle = { ...s.dimStyle, unit: e.target.value }; });
$('#holeTable').onchange = (e) => commit((s) => { s.holeTable = e.target.checked; });
$('#resetLayout').onclick = () => commit((s) => { s.offsets = {}; });
$('#reset').onclick = () => commit((s) => {
  const manual = new Set(s.manual.map((m) => m.id));
  s.overrides = Object.fromEntries(Object.entries(s.overrides).filter(([id]) => manual.has(id)));
});
$$('[data-mode]').forEach((b) => { b.onclick = () => app.snap && setMode(mode === b.dataset.mode ? null : b.dataset.mode); });
$$('[data-axis]').forEach((b) => {
  b.onclick = () => {
    // 轉向後手動尺寸與引線跟著轉到對應的視圖
    app.selected = null;
    commit((s) => {
      s.steps.push([{ type: 'rotate', axis: b.dataset.axis }]);
      rotateAnnotations(s, b.dataset.axis);
      s.section = null;
    });
  };
});
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select')) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && key === 'z' && !e.shiftKey) { e.preventDefault(); history(app.undo, app.redo); }
  else if ((e.ctrlKey || e.metaKey) && (key === 'y' || key === 'z')) { e.preventDefault(); history(app.redo, app.undo); }
  else if (key === 'delete' || key === 'backspace') remove();
  else if (key === 'escape') setMode(null);
});
$$('[data-need]').forEach((b) => { b.disabled = true; });
$('#undo').disabled = $('#redo').disabled = true;
status('載入 CAD 核心中…');
// 安裝成 App 與離線使用 (僅正式版);有新版本時提示重新整理
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  let current = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (current) $('#update').hidden = false;
    current = navigator.serviceWorker.controller;
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}
$('#update').onclick = () => location.reload();
initMenus();
