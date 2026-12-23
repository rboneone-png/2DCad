// DOM 小工具與狀態列


export const $ = (s) => document.querySelector(s);
export const $$ = (s) => [...document.querySelectorAll(s)];
export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
export function status(text, error = false) {
  $('#status').textContent = text;
  $('#status').className = error ? 'error' : '';
}
