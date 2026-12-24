// 畫面更新 (圖紙、面板、3D 預覽)
import { createViewer } from '../view3d.js';
import { $, $$ } from './dom.js';
import { app } from './state.js';
import { renderSheet } from './sheet-view.js';
import { renderDimPanel } from './dim-panel.js';
import { renderModelPanel } from './model-panel.js';

export const viewer = createViewer($('#view3d'));
export function render() {
  if (!app.snap) return;
  renderSheet();
  // 列印 (另存 PDF) 時紙張大小跟圖紙一致
  $('#pageStyle').textContent = `@page { size: ${app.state.paper} landscape; margin: 0; }`;
  renderDimPanel();
  renderModelPanel();
  $('#paper').value = app.state.paper;
  $('#angle').value = app.state.angle;
  $('#unit').value = app.state.dimStyle.unit;
  $('#holeTable').checked = app.state.holeTable;
  $('#logoClear').hidden = !app.state.title.logo;
  $$('[data-title]').forEach((i) => { i.value = app.state.title[i.dataset.title] || ''; });
  $('#undo').disabled = !app.undo.length;
  $('#redo').disabled = !app.redo.length;
  $$('[data-need]').forEach((b) => { b.disabled = false; });
}
