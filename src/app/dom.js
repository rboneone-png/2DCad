// DOM 小工具與狀態列


export const $ = (s) => document.querySelector(s);
export const $$ = (s) => [...document.querySelectorAll(s)];
export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
/** 圖面上的作業中動畫;文字跟著狀態列走 */
export function working(on) {
  $('#busy').hidden = !on;
}
export function status(text, error = false) {
  $('#busyText').textContent = text;
  $('#status').textContent = text;
  $('#status').className = error ? 'error' : '';
}
