// ISO 2768-1 一般公差表 (線性尺寸、倒角與圓角、角度)
const CLASSES = ['f', 'm', 'c', 'v'];

const LINEAR = {
  ranges: ['0.5~3', '3~6', '6~30', '30~120', '120~400', '400~1000', '1000~2000', '2000~4000'],
  f: ['0.05', '0.05', '0.1', '0.15', '0.2', '0.3', '0.5', '-'],
  m: ['0.1', '0.1', '0.2', '0.3', '0.5', '0.8', '1.2', '2'],
  c: ['0.2', '0.3', '0.5', '0.8', '1.2', '2', '3', '4'],
  v: ['-', '0.5', '1', '1.5', '2.5', '4', '6', '8'],
};
const EDGE = { ranges: ['0.5~3', '3~6', '>6'], f: ['0.2', '0.5', '1'], c: ['0.4', '1', '2'] };
EDGE.m = EDGE.f;
EDGE.v = EDGE.c;
const ANGLE = {
  ranges: ['≤10', '10~50', '50~120', '120~400', '>400'],
  f: ['1°', "30'", "20'", "10'", "5'"],
  c: ["1°30'", '1°', "30'", "15'", "10'"],
  v: ['3°', '2°', '1°', "30'", "20'"],
};
ANGLE.m = ANGLE.f;

/** 由標題欄的通用公差文字取出等級 (例如 "ISO 2768-m") */
export function toleranceClass(text) {
  const found = /2768\s*[-–—]?\s*([fmcv])/i.exec(text || '');
  const c = found?.[1].toLowerCase();
  return CLASSES.includes(c) ? c : null;
}

export function toleranceRows(c) {
  const row = (name, t) => [[name, ...t.ranges], ['公差 ±', ...t[c]]];
  return [...row('長度 (mm)', LINEAR), ...row('倒角、圓角', EDGE), ...row('角度 (短邊)', ANGLE)];
}

export const TOL_WIDTH = 130;
export const TOL_ROW = 3.6;
export const TOL_HEIGHT = TOL_ROW * 7;

/** 表格左下角 (x, y) */
export function toleranceTable(c, x, y) {
  const out = [];
  const rows = toleranceRows(c);
  const line = (a, b) => out.push({ type: 'line', a, b, layer: 'FRAME' });
  const text = (p, t, anchor = 'middle') => out.push({ type: 'text', p, text: t, h: 2.1, anchor, rot: 0, layer: 'TEXT' });
  const top = y + TOL_HEIGHT;
  const first = 19;
  text([x + 1.5, top - TOL_ROW + 1], `一般公差 ISO 2768-${c} (單位 mm)`, 'start');
  for (let i = 0; i <= 7; i++) line([x, top - i * TOL_ROW], [x + TOL_WIDTH, top - i * TOL_ROW]);
  line([x, y], [x, top]);
  line([x + TOL_WIDTH, y], [x + TOL_WIDTH, top]);
  rows.forEach((cells, r) => {
    const lineTop = top - (r + 1) * TOL_ROW;
    const n = cells.length - 1;
    const w = (TOL_WIDTH - first) / n;
    line([x + first, lineTop], [x + first, lineTop - TOL_ROW]);
    for (let k = 1; k < n; k++) line([x + first + k * w, lineTop], [x + first + k * w, lineTop - TOL_ROW]);
    cells.forEach((cell, k) => text([k ? x + first + (k - 0.5) * w : x + 1.5, lineTop - TOL_ROW + 1], cell, k ? 'middle' : 'start'));
  });
  return out;
}
