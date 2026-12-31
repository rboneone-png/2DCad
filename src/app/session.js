// 修改、復原、自動暫存、載入
import { app, blankState } from './state.js';
import { render, viewer } from './render.js';
import { status, working, $ } from './dom.js';
import { call, restart } from './client.js';
import { DEFAULT_STYLE } from '../units.js';
import { ratio } from '../drawing.js';
import { companyDefaults } from './title.js';
import { carryAnnotations } from '../carry.js';
import { gestures } from './interact.js';
import { addView } from './add-view.js';

/** 所有修改都走這裡:先套用到模型,成功才記入歷程 */
export async function commit(change) {
  if (app.busy || !app.snap) return false;
  const next = structuredClone(app.state);
  change(next);
  if (JSON.stringify(next) === JSON.stringify(app.state)) return true;
  const before = app.snap;
  if (!(await apply(next)) && !(await force(next))) return false;
  // 改了模型:公差等設定跟著原本的特徵
  if (next.steps.length > app.state.steps.length && app.snap.features.parts.length <= 1) carryAnnotations(app.state, next, before, app.snap);
  app.undo.push(app.state);
  if (app.undo.length > 100) app.undo.shift();
  app.redo = [];
  app.state = next;
  render();
  autosave();
  return true;
}
/** 改尺寸失敗時,問使用者要不要強制修改 (在影響最小的位置硬插入或拿掉一段) */
async function force(next) {
  const added = next.steps.length > app.state.steps.length ? next.steps.at(-1) : [];
  const ops = added.filter((op) => op.type === 'stretch' && !op.force);
  if (!ops.length || /必須大於|組合件/.test(app.failed)) return false;
  if (!confirm(`${app.failed}\n\n要強制修改嗎?會在影響最小的位置硬插入或拿掉一段:切到的斜面、圓角或孔形狀會改變,縮短時那一段裡的孔和凸台會整個消失 (可用「復原」取消)。`)) return false;
  for (const op of ops) op.force = true;
  return apply(next);
}
/** 新增視圖;放不下也留在目前這頁,要不要移到別頁由使用者決定 */
export async function commitView(view) {
  const { scale } = app.drawn;
  if (!(await commit((s) => addView(s, view)))) return;
  if (app.drawn.crowded.includes(view.id)) status('這一頁放不下新視圖,可在「視圖」清單選擇頁次', true);
  else if (app.drawn.scale < scale) status(`比例改為 ${ratio(app.drawn.scale)} 以放下新視圖,也可在「視圖」清單選擇頁次`);
}
async function apply(next) {
  const geometry = (s) => JSON.stringify([s.steps, s.section, s.explode, s.autoSection, s.fast, s.extraViews]);
  if (geometry(next) === geometry(app.state)) return true;
  app.busy = true;
  working(true);
  status('計算中…');
  try {
    app.snap = await call('build', { steps: next.steps, section: next.section, explode: next.explode, auto: next.autoSection, fast: next.fast, extra: next.extraViews });
    viewer.show(app.snap);
    status('完成');
    return true;
  } catch (e) {
    app.failed = e.message;
    status(e.message, true);
    return false;
  } finally {
    app.busy = false;
    working(false);
  }
}
export async function history(from, to) {
  if (app.busy || !from.length) return;
  const next = from.at(-1);
  if (!(await apply(next))) return;
  from.pop();
  to.push(app.state);
  app.state = next;
  app.selected = null;
  render();
  autosave();
}
// ---- 自動存檔 ----
export const AUTO_KEY = '2dcad:auto';
export function projectData() {
  return { app: '2dcad', version: 1, fileName: app.fileName, source: app.source, state: app.state };
}
function autosave(changed = true) {
  if (changed) app.dirty = true;
  try {
    localStorage.setItem(AUTO_KEY, JSON.stringify(projectData()));
    $('#saved').textContent = '已自動暫存';
  } catch {
    $('#saved').textContent = '檔案太大,無法自動暫存,請用「存專案」';
  }
}
window.addEventListener('beforeunload', (e) => {
  if (app.dirty) { e.preventDefault(); e.returnValue = ''; }
});
export async function load(text, name, saved, fast = Boolean(saved?.fast)) {
  if (app.busy) return;
  app.busy = true;
  working(true);
  status('讀取中…');
  // 久了顯示經過時間與取消鈕 (真實螺紋等複雜曲面可能要好幾分鐘)
  const began = Date.now();
  let cancelled = false;
  let retry = false;
  const timer = setInterval(() => {
    const seconds = Math.round((Date.now() - began) / 1000);
    if (seconds < 8) return;
    status(`讀取中… ${seconds} 秒 (零件較複雜)`);
    $('#cancel').hidden = false;
    $('#fast').hidden = fast;
  }, 1000);
  $('#cancel').onclick = () => { cancelled = true; restart(); };
  $('#fast').onclick = () => { cancelled = true; retry = true; restart(); };
  try {
    const res = await call('load', { text, steps: saved?.steps, section: saved?.section, explode: saved?.explode, auto: saved ? saved.autoSection === true : true, fast, extra: saved?.extraViews });
    app.snap = res;
    app.source = res.source;
    app.fileName = name;
    // 舊版存的專案沒有自動剖面設定,維持原樣
    app.state = { ...blankState(), ...saved, ...(saved && saved.autoSection === undefined ? { autoSection: false } : {}), ...(saved && saved.autoDetail === undefined ? { autoDetail: false } : {}), fast };
    // 舊專案沒有樣式設定:不改變原有的標法
    app.state.dimStyle = { ...DEFAULT_STYLE, ...(saved && { asm: false, hideAsm: false, tolTable: false }), ...(saved && !saved.dimStyle ? { pcd: false, sym: false } : saved?.dimStyle) };
    if (!saved) Object.assign(app.state.title, companyDefaults(), { name });
    app.undo = [];
    app.redo = [];
    app.selected = null;
    app.page = 1;
    gestures.fit();
    viewer.show(app.snap);
    render();
    app.dirty = false;
    autosave(false);
    $('#restore').hidden = true;
    status(`已載入 ${name}`);
  } catch (e) {
    status(e.message, true);
    // 取消後換了新核心,把原本開著的模型載回去
    if (cancelled && app.snap) {
      status('已取消,正在恢復原本的圖…');
      $('#cancel').hidden = true;
      clearInterval(timer);
      if (!retry) {
        await call('load', { text: app.source, steps: app.state.steps, section: app.state.section, explode: app.state.explode, auto: app.state.autoSection, fast: app.state.fast, extra: app.state.extraViews });
        status('已取消,保留原本的圖');
      }
    }
  } finally {
    clearInterval(timer);
    $('#cancel').hidden = true;
    $('#fast').hidden = true;
    app.busy = false;
    working(false);
  }
  if (retry) await load(text, name, saved, true);
}
