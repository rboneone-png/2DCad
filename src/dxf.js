// 輸出 AutoCAD R12 ASCII DXF;尺寸輸出為可編輯的 DIMENSION 物件
const LAYERS = { HATCH: [8, 'CONTINUOUS'], REF: [4, 'CONTINUOUS'], CENTER: [1, 'CENTER'], OUTLINE: [7, 'CONTINUOUS'], HIDDEN: [8, 'HIDDEN'], DIM: [3, 'CONTINUOUS'], FRAME: [7, 'CONTINUOUS'], TEXT: [2, 'CONTINUOUS'] };

// R12 沒有 Unicode 編碼,非 ASCII 字元用 \U+XXXX 表示
const encode = (s) => [...s.replaceAll('⌀', '%%c').replaceAll('±', '%%p').replaceAll('°', '%%d').replaceAll('×', 'x')]
  .map((c) => (c.charCodeAt(0) < 128 ? c : `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`))
  .join('')
  .replace(/[\r\n]+/g, ' ');

/** scale = 圖紙比例;CAD 重新量測尺寸時用 1/scale 換回實際大小 */
export function toDxf(prims, scale = 1) {
  const out = [];
  const g = (...pairs) => { for (let i = 0; i < pairs.length; i += 2) out.push(pairs[i], pairs[i + 1]); };
  const n = (v) => Number(v.toFixed(4));
  const xy = (p, c = 0) => g(10 + c, n(p[0]), 20 + c, n(p[1]), 30 + c, 0);
  const lfac = Number((1 / scale).toFixed(10));

  const entity = (p) => {
    const line = (a, b) => { g(0, 'LINE', 8, p.layer); xy(a); xy(b, 1); };
    if (p.type === 'line') line(p.a, p.b);
    else if (p.type === 'poly') for (let i = 1; i < p.pts.length; i++) line(p.pts[i - 1], p.pts[i]);
    else if (p.type === 'circle') { g(0, 'CIRCLE', 8, p.layer); xy(p.c); g(40, n(p.r)); }
    else if (p.type === 'arc') { g(0, 'ARC', 8, p.layer); xy(p.c); g(40, n(p.r), 50, n((p.a0 + 360) % 360), 51, n((p.a1 + 360) % 360)); }
    else if (p.type === 'tri') { g(0, 'SOLID', 8, p.layer); xy(p.pts[0]); xy(p.pts[1], 1); xy(p.pts[2], 2); xy(p.pts[2], 3); }
    else if (p.type === 'text') {
      g(0, 'TEXT', 8, p.layer);
      xy(p.p);
      g(40, p.h, 1, encode(p.text), 50, n(p.rot));
      if (p.anchor === 'middle') { g(72, 1); xy(p.p, 1); }
    }
  };

  // 每個尺寸一個匿名區塊 (*D0, *D1…) 存放外觀,DIMENSION 物件參照它
  const defs = prims.filter((p) => p.type === 'dimdef');
  const owner = new Map(defs.map((d, i) => [d.dim, i]));
  const parts = defs.map(() => []);
  const loose = [];
  for (const p of prims) {
    if (p.type === 'dimdef' || p.type === 'image') continue;
    if (p.dim && owner.has(p.dim)) parts[owner.get(p.dim)].push(p);
    else loose.push(p);
  }

  g(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 9, '$DIMLFAC', 40, lfac, 9, '$DIMTXT', 40, 3.2, 9, '$DIMASZ', 40, 2.8, 0, 'ENDSEC');
  g(0, 'SECTION', 2, 'TABLES');
  g(0, 'TABLE', 2, 'LTYPE', 70, 3);
  g(0, 'LTYPE', 2, 'CENTER', 70, 0, 3, 'Center', 72, 65, 73, 4, 40, 11, 49, 8, 49, -1, 49, 1, 49, -1);
  g(0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid', 72, 65, 73, 0, 40, 0);
  g(0, 'LTYPE', 2, 'HIDDEN', 70, 0, 3, 'Hidden', 72, 65, 73, 2, 40, 3, 49, 2, 49, -1);
  g(0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, Object.keys(LAYERS).length);
  for (const [name, [color, type]] of Object.entries(LAYERS)) g(0, 'LAYER', 2, name, 70, 0, 62, color, 6, type);
  g(0, 'ENDTAB', 0, 'TABLE', 2, 'STYLE', 70, 1, 0, 'STYLE', 2, 'STANDARD', 70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, 3.2, 3, 'txt', 4, '');
  g(0, 'ENDTAB', 0, 'TABLE', 2, 'DIMSTYLE', 70, 1, 0, 'DIMSTYLE', 2, 'STANDARD', 70, 0, 40, 1, 41, 2.8, 42, 1, 43, 7, 44, 1.5, 140, 3.2, 144, lfac, 147, 1, 73, 0, 74, 0, 77, 1);
  g(0, 'ENDTAB', 0, 'ENDSEC');

  g(0, 'SECTION', 2, 'BLOCKS');
  parts.forEach((list, i) => {
    g(0, 'BLOCK', 8, 'DIM', 2, `*D${i}`, 70, 1);
    xy([0, 0]);
    g(3, `*D${i}`);
    list.forEach(entity);
    g(0, 'ENDBLK', 8, 'DIM');
  });
  g(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  loose.forEach(entity);
  defs.forEach((d, i) => {
    g(0, 'DIMENSION', 8, 'DIM', 2, `*D${i}`);
    xy(d.p10);
    xy(d.mid, 1);
    g(70, d.kind, 1, encode(d.text), 3, 'STANDARD');
    if (d.kind === 0 || d.kind === 1) {
      xy(d.p13, 3);
      xy(d.p14, 4);
      if (d.kind === 0) g(50, d.angle);
    } else {
      xy(d.p15, 5);
      g(40, 0);
    }
  });
  g(0, 'ENDSEC', 0, 'EOF');
  return `${out.join('\n')}\n`;
}
