// 新增視圖放在目前看的那一頁
import { app } from './state.js';

export function addView(s, view) {
  s.extraViews = [...(s.extraViews || []), view];
  if (app.page > 1) s.pageOf = { ...s.pageOf, [view.id]: app.page };
}
