// 多張圖紙:新增的視圖可以移到第 2、3… 頁;三視圖與立體圖固定在第 1 頁
import { sheet, SCALES } from './drawing.js';

const MAIN = ['front', 'top', 'right', 'iso'];

export const pageOf = (state, id) => state.pageOf?.[id] || 1;
export const pageCount = (state) => Math.max(1, ...(state.extraViews || []).map((v) => pageOf(state, v.id)));

/** 移動視圖到某一頁;空掉的頁面自動遞補 */
export function setPage(state, id, no) {
  const pages = Object.fromEntries((state.extraViews || []).map((v) => [v.id, v.id === id ? no : pageOf(state, v.id)]));
  const used = [...new Set([1, ...Object.values(pages)])].sort((a, b) => a - b);
  state.pageOf = {};
  for (const [key, n] of Object.entries(pages)) if (n > 1) state.pageOf[key] = used.indexOf(n) + 1;
  // 換頁後原本拖曳的位置不適用
  delete state.offsets?.[`view:${id}`];
  delete state.offsets?.[`label:${id}`];
}

/** 主視圖以外、要畫在第 no 頁的視圖;args 是整份圖的 sheet() 參數 */
export function pageSheet(args, state, no) {
  const total = pageCount(state);
  const page = { no, total };
  const all = args.extras || [];
  const here = all.filter((v) => pageOf(state, v.id) === no);
  const ids = new Set(here.map((v) => v.id));
  const onPage = (n) => (n.page || 1) === no;
  const notes = (args.notes || []).filter((n) => (n.type === 'detail' ? (MAIN.includes(n.view) ? no === 1 : ids.has(n.view)) : onPage(n)));
  if (total === 1) return sheet({ ...args, page });
  const cuts = all.filter((v) => v.kind === 'section');
  if (no === 1) {
    const extras = here.map((v) => ({ ...v, loose: !MAIN.includes(v.parent) && v.parent !== undefined && !ids.has(v.parent) }));
    return sheet({ ...args, extras, notes, cuts, page });
  }
  const first = sheet({ ...args, extras: all.filter((v) => pageOf(state, v.id) === 1), cuts, page });
  return sheet({
    ...args,
    extras: here.map((v) => ({ ...v, loose: !ids.has(v.parent) })),
    notes,
    cuts,
    page,
    hidden: MAIN,
    viewScale: { ...args.viewScale, main: SCALES.includes(first.scale) ? first.scale : null },
    features: null,
    section: null,
    bom: {},
    holeTable: false,
    unplaced: [],
    autoDetail: false,
    style: args.style && { ...args.style, tolTable: false },
  });
}
