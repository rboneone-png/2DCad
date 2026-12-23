// 工具列分頁與下拉選單
import { $, $$ } from './dom.js';
import { setMode } from './interact.js';

export function showTab(name) {
  $$('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== name; });
}

export function initMenus() {
  $$('[data-tab]').forEach((b) => {
    b.onclick = () => {
      setMode(null); // 換分頁時取消正在進行的標註
      showTab(b.dataset.tab);
    };
  });
  // 選單用 popover (最上層顯示,手機上不會被捲動列裁掉),開啟時對齊按鈕下方
  $$('[popover]').forEach((menu) => {
    const button = $(`[popovertarget="${menu.id}"]`);
    menu.addEventListener('toggle', (e) => {
      if (e.newState !== 'open') return;
      const box = button.getBoundingClientRect();
      menu.style.top = `${box.bottom + 4}px`;
      menu.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - menu.offsetWidth - 8))}px`;
    });
    // 選了項目就收起 (檔案選擇的項目等選完才收,避免打斷檔案視窗)
    menu.addEventListener('click', (e) => { if (e.target.closest('button')) menu.hidePopover(); });
    menu.addEventListener('change', () => menu.hidePopover());
  });
}
