// 圖面手勢:滾輪/雙指縮放、拖曳平移、雙擊全圖、兩指點一下復原、三指點一下重做
export function createGestures(host, handlers) {
  let paper = [420, 297];
  let box = null; // null = 顯示整張
  const pointers = new Map();
  let action = null;
  let tap = null; // 多指輕點偵測
  let lastTap = null;

  const svg = () => host.querySelector('svg');
  const current = () => box || [0, 0, ...paper];
  const apply = () => svg()?.setAttribute('viewBox', current().join(' '));
  const toSvg = (x, y) => new DOMPoint(x, y).matrixTransform(svg().getScreenCTM().inverse());
  /** 螢幕 1px 等於圖紙幾 mm */
  const unit = () => 1 / svg().getScreenCTM().a;

  function zoomAt(x, y, factor) {
    const [bx, by, w, h] = current();
    const nw = Math.min(paper[0] * 1.5, Math.max(paper[0] / 20, w / factor));
    const k = nw / w;
    const p = toSvg(x, y);
    box = [p.x - (p.x - bx) * k, p.y - (p.y - by) * k, nw, h * k];
    apply();
  }

  function pan(dx, dy) {
    const [x, y, w, h] = current();
    const u = unit();
    box = [x - dx * u, y - dy * u, w, h];
    apply();
  }

  const fit = () => { box = null; apply(); };

  const two = () => {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
  };

  host.addEventListener('pointerdown', (e) => {
    if (!svg()) return;
    e.preventDefault();
    // preventDefault 會讓輸入框保持焦點,這裡主動移開,讓剛輸入的值生效
    document.activeElement?.blur?.();
    try { host.setPointerCapture(e.pointerId); } catch { /* 指標已結束 */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    if (pointers.size === 1) {
      tap = { t: performance.now(), fingers: 1, moved: false };
      // 中鍵一律平移
      action = (e.button === 0 && handlers.start(e)) || (e.button === 0 || e.button === 1 ? { pan: true } : null);
    } else {
      action?.cancel?.();
      action = { pinch: two() };
      if (tap) tap.fingers = Math.max(tap.fingers, pointers.size);
    }
  });

  host.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) { if (svg() && !pointers.size) handlers.hover(e); return; }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    const slop = e.pointerType === 'mouse' ? 3 : 8;
    if (tap && Math.hypot(p.x - p.x0, p.y - p.y0) > slop) tap.moved = true;
    if (action?.pinch) {
      if (pointers.size < 2) return;
      const next = two();
      const last = action.pinch;
      // 手指抖動很小時不縮放,讓輕點手勢不會移動畫面
      if (!tap?.moved) return;
      pan(next.x - last.x, next.y - last.y);
      if (last.d > 0 && next.d > 0) zoomAt(next.x, next.y, next.d / last.d);
      action.pinch = next;
    } else if (action?.pan) {
      if (tap?.moved) pan(dx, dy);
    } else action?.move?.(e);
  });

  const end = (e, cancelled) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size) return;
    const done = action;
    action = null;
    const quick = tap && !tap.moved && performance.now() - tap.t < 350 && !cancelled;
    if (done?.pinch) {
      if (quick && tap.fingers === 2) handlers.undo();
      if (quick && tap.fingers === 3) handlers.redo();
    } else if (cancelled) done?.cancel?.();
    else if (done?.pan) {
      if (quick) {
        const now = performance.now();
        if (lastTap && now - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) { fit(); lastTap = null; }
        else { lastTap = { t: now, x: e.clientX, y: e.clientY }; handlers.blankTap(); }
      }
    } else done?.end?.(e);
    tap = null;
  };
  host.addEventListener('pointerup', (e) => end(e, false));
  host.addEventListener('pointercancel', (e) => end(e, true));
  host.addEventListener('pointerleave', () => { if (!pointers.size) handlers.hover(null); });
  // 抬起手指後瀏覽器會補送 click;面板剛好在手指下時會誤觸輸入框,所以擋掉
  host.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  host.addEventListener('contextmenu', (e) => e.preventDefault());
  host.addEventListener('wheel', (e) => {
    if (!svg()) return;
    e.preventDefault();
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    // ctrlKey 是觸控板雙指縮放,位移量較小
    zoomAt(e.clientX, e.clientY, Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015)));
  }, { passive: false });

  // 列印時一律印整張
  window.addEventListener('beforeprint', () => svg()?.setAttribute('viewBox', `0 0 ${paper.join(' ')}`));
  window.addEventListener('afterprint', apply);

  return {
    setPaper(w, h) { if (paper[0] !== w || paper[1] !== h) { paper = [w, h]; box = null; } },
    apply,
    fit,
    toSvg,
    unit,
    zoom(factor) {
      const r = host.getBoundingClientRect();
      zoomAt(r.x + r.width / 2, r.y + r.height / 2, factor);
    },
  };
}
