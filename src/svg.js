// 圖元 → SVG (畫面與批次匯出共用)
const NS = 'http://www.w3.org/2000/svg';

export const svgEl = (tag, attrs) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

/** 回傳 null 表示此圖元不需繪製 (例如 DXF 專用的尺寸定義) */
export function primNode(p, H) {
  const y = (v) => H - v;
  if (p.type === 'line') return svgEl('line', { x1: p.a[0], y1: y(p.a[1]), x2: p.b[0], y2: y(p.b[1]) });
  if (p.type === 'circle') return svgEl('circle', { cx: p.c[0], cy: y(p.c[1]), r: p.r });
  if (p.type === 'arc') {
    const at = (a) => `${p.c[0] + p.r * Math.cos((a * Math.PI) / 180)} ${y(p.c[1] + p.r * Math.sin((a * Math.PI) / 180))}`;
    const sweep = (p.a1 - p.a0 + 360) % 360;
    return svgEl('path', { d: `M ${at(p.a0)} A ${p.r} ${p.r} 0 ${sweep > 180 ? 1 : 0} 0 ${at(p.a1)}` });
  }
  if (p.type === 'poly' || p.type === 'tri') return svgEl(p.type === 'tri' ? 'polygon' : 'polyline', { points: p.pts.map((q) => `${q[0]},${y(q[1])}`).join(' ') });
  if (p.type === 'image') return svgEl('image', { x: p.p[0], y: y(p.p[1] + p.h), width: p.w, height: p.h, href: p.href, preserveAspectRatio: 'xMidYMid meet' });
  if (p.type === 'text') {
    const n = svgEl('text', { x: p.p[0], y: y(p.p[1]), 'font-size': p.h * 1.15, 'text-anchor': p.anchor });
    if (p.rot) n.setAttribute('transform', `rotate(${-p.rot} ${p.p[0]} ${y(p.p[1])})`);
    n.textContent = p.text;
    return n;
  }
  return null;
}

const STYLE = 'line,circle,path,polyline{fill:none;stroke:#000;stroke-width:.25}.OUTLINE,.FRAME{stroke-width:.35}.HIDDEN{stroke-width:.2;stroke-dasharray:2 1}'
  + '.CENTER{stroke-width:.15;stroke-dasharray:6 1 1 1}.HATCH{stroke-width:.12}.REF{stroke-width:.18;stroke-dasharray:8 1 1 1 1 1}polygon{fill:#000}text{fill:#000;font-family:sans-serif}';

/** 獨立的 SVG 檔 (可用瀏覽器開啟列印) */
export function svgFile({ W, H, prims }) {
  const svg = svgEl('svg', { xmlns: NS, width: `${W}mm`, height: `${H}mm`, viewBox: `0 0 ${W} ${H}` });
  const style = svgEl('style', {});
  style.textContent = STYLE;
  svg.append(style, svgEl('rect', { width: W, height: H, fill: '#fff' }));
  for (const p of prims) {
    const n = primNode(p, H);
    if (!n) continue;
    n.setAttribute('class', p.layer || '');
    svg.append(n);
  }
  return new XMLSerializer().serializeToString(svg);
}
