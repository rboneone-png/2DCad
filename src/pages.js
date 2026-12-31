// 多張圖紙:三視圖、立體圖和新增的視圖都可以指定放在第幾頁
import { sheet } from './drawing.js';

export const MAIN = ['front', 'top', 'right', 'iso'];
const PAIRED = ['left', 'bottom', 'back']; // 和前視圖對齊的視圖

export const pageOf = (state, id) => state.pageOf?.[id] || 1;
/** 有內容的視圖 (刪除的主視圖不算) */
const shown = (state) => [...MAIN.filter((m) => !state.hiddenViews?.includes(m)), ...(state.extraViews || []).map((v) => v.id)];
export const pageCount = (state) => Math.max(1, ...shown(state).map((id) => pageOf(state, id)));

/** 移動視圖到某一頁;空掉的頁面自動遞補 */
export function setPage(state, id, no) {
  const pages = Object.fromEntries(shown(state).map((v) => [v, v === id ? no : pageOf(state, v)]));
  const used = [...new Set(Object.values(pages))].sort((a, b) => a - b);
  state.pageOf = {};
  for (const [key, n] of Object.entries(pages)) if (used.indexOf(n) > 0) state.pageOf[key] = used.indexOf(n) + 1;
  // 換頁後原本拖曳的位置不適用
  // 跟著它放的視圖 (投影、剖面;前視圖的左/仰/後視圖) 一併清掉
  const followers = (state.extraViews || []).filter((v) => v.parent === id || (id === 'front' && PAIRED.includes(v.kind)));
  for (const key of [id, ...followers.map((v) => v.id)]) {
    delete state.offsets?.[`view:${key}`];
    delete state.offsets?.[`label:${key}`];
  }
}

/** 第 no 頁的圖紙;args 是整份圖的 sheet() 參數 */
export function pageSheet(args, state, no) {
  const total = pageCount(state);
  const page = { no, total };
  if (total === 1) return sheet({ ...args, page });
  const all = args.extras || [];
  const cuts = all.filter((v) => v.kind === 'section');
  const deleted = args.hidden || [];
  const here = MAIN.filter((m) => pageOf(state, m) === no && !deleted.includes(m));
  // 全部頁面用第 1 頁的比例
  const scale = no === 1 ? null : pageSheet(args, state, 1).scale;
  const extras = all.filter((v) => pageOf(state, v.id) === no).map((v) => {
    const tied = v.kind === 'proj' || v.kind === 'section';
    const home = tied ? pageOf(state, v.parent) : PAIRED.includes(v.kind) ? pageOf(state, 'front') : no;
    if (home === no) return v;
    return { ...v, loose: true, title: tied ? `${v.title} (自第 ${home} 頁)` : v.title };
  });
  const ids = new Set(extras.map((v) => v.id));
  const notes = (args.notes || []).filter((n) => {
    if (n.type !== 'detail') return (n.page || 1) === no;
    return MAIN.includes(n.view) ? here.includes(n.view) : ids.has(n.view);
  });
  return sheet({
    ...args,
    extras,
    notes,
    cuts,
    page,
    hidden: [...deleted, ...MAIN.filter((m) => !here.includes(m))],
    viewScale: no === 1 ? args.viewScale : { ...args.viewScale, main: scale },
    features: here.length ? args.features : null,
    noBom: !here.includes('iso'),
    holeTable: args.holeTable && here.includes('top'),
    unplaced: no === 1 ? args.unplaced : [],
    autoDetail: here.length ? args.autoDetail : false,
    style: args.style && { ...args.style, tolTable: args.style.tolTable && no === 1 },
  });
}
