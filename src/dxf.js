// 輸出 AutoCAD R12 ASCII DXF
const LAYERS = { HATCH: [8, 'CONTINUOUS'], CENTER: [1, 'CENTER'], OUTLINE: [7, 'CONTINUOUS'], HIDDEN: [8, 'HIDDEN'], DIM: [3, 'CONTINUOUS'], FRAME: [7, 'CONTINUOUS'], TEXT: [2, 'CONTINUOUS'] };

// R12 沒有 Unicode 編碼,非 ASCII 字元用 \U+XXXX 表示
const encode = (s) => [...s.replaceAll('⌀', '%%c').replaceAll('±', '%%p').replaceAll('°', '%%d').replaceAll('×', 'x')]
  .map((c) => (c.charCodeAt(0) < 128 ? c : `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`))
  .join('')
  .replace(/[\r\n]+/g, ' ');

export function toDxf(prims) {
  const out = [];
  const g = (...pairs) => { for (let i = 0; i < pairs.length; i += 2) out.push(pairs[i], pairs[i + 1]); };
  const n = (v) => Number(v.toFixed(4));
  const xy = (p, c = 0) => g(10 + c, n(p[0]), 20 + c, n(p[1]), 30 + c, 0);
  g(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC');
  g(0, 'SECTION', 2, 'TABLES');
  g(0, 'TABLE', 2, 'LTYPE', 70, 3);
  g(0, 'LTYPE', 2, 'CENTER', 70, 0, 3, 'Center', 72, 65, 73, 4, 40, 11, 49, 8, 49, -1, 49, 1, 49, -1);
  g(0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid', 72, 65, 73, 0, 40, 0);
  g(0, 'LTYPE', 2, 'HIDDEN', 70, 0, 3, 'Hidden', 72, 65, 73, 2, 40, 3, 49, 2, 49, -1);
  g(0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, Object.keys(LAYERS).length);
  for (const [name, [color, type]] of Object.entries(LAYERS)) g(0, 'LAYER', 2, name, 70, 0, 62, color, 6, type);
  g(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  const line = (a, b, layer) => { g(0, 'LINE', 8, layer); xy(a); xy(b, 1); };
  for (const p of prims) {
    if (p.type === 'line') line(p.a, p.b, p.layer);
    else if (p.type === 'poly') for (let i = 1; i < p.pts.length; i++) line(p.pts[i - 1], p.pts[i], p.layer);
    else if (p.type === 'circle') { g(0, 'CIRCLE', 8, p.layer); xy(p.c); g(40, n(p.r)); }
    else if (p.type === 'arc') { g(0, 'ARC', 8, p.layer); xy(p.c); g(40, n(p.r), 50, n((p.a0 + 360) % 360), 51, n((p.a1 + 360) % 360)); }
    else if (p.type === 'tri') { g(0, 'SOLID', 8, p.layer); xy(p.pts[0]); xy(p.pts[1], 1); xy(p.pts[2], 2); xy(p.pts[2], 3); }
    else if (p.type === 'text') {
      g(0, 'TEXT', 8, p.layer);
      xy(p.p);
      g(40, p.h, 1, encode(p.text), 50, n(p.rot));
      if (p.anchor === 'middle') { g(72, 1); xy(p.p, 1); }
    }
  }
  g(0, 'ENDSEC', 0, 'EOF');
  return `${out.join('\n')}\n`;
}
