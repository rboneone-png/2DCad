// 圖元 → 向量 PDF。英數用內建 Helvetica;中文等其他字元轉成高解析黑白影像,任何看圖軟體都能正確顯示
const PT = 72 / 25.4; // mm → pt

// Helvetica 字寬 (ASCII 32~126)
const W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722,
  667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556,
  333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const EXTRA = { '⌀': [0xd8, 778], 'Ø': [0xd8, 778], '±': [0xb1, 584], '°': [0xb0, 400], '×': [0xd7, 584], 'µ': [0xb5, 556] };

const glyph = (c) => {
  const code = c.charCodeAt(0);
  if (code >= 32 && code < 127) return [code, W[code - 32]];
  return EXTRA[c] || null;
};

const STYLE = {
  OUTLINE: [0.35], FRAME: [0.35], HIDDEN: [0.2, [2, 1]], CENTER: [0.15, [6, 1, 1, 1]], HATCH: [0.12], REF: [0.18, [8, 1, 1, 1, 1, 1]], DIM: [0.18], TEXT: [0.25],
};

const n = (v) => Number(v.toFixed(3));

function circlePath(c, r, a0 = 0, sweep = 360) {
  const parts = Math.max(1, Math.ceil(sweep / 90));
  const step = ((sweep / parts) * Math.PI) / 180;
  const k = (4 / 3) * Math.tan(step / 4) * r;
  let a = (a0 * Math.PI) / 180;
  const at = (t) => [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)];
  let out = `${at(a).map(n).join(' ')} m`;
  for (let i = 0; i < parts; i++, a += step) {
    const p = at(a);
    const q = at(a + step);
    const c1 = [p[0] - k * Math.sin(a), p[1] + k * Math.cos(a)];
    const c2 = [q[0] + k * Math.sin(a + step), q[1] - k * Math.cos(a + step)];
    out += ` ${[...c1, ...c2, ...q].map(n).join(' ')} c`;
  }
  return out;
}

/** 瀏覽器用:文字畫成 1 bit 遮罩 (1 = 透明),基線在字高 1.0 處,高度 1.3 字高 */
export function canvasText(text) {
  const em = 96;
  const canvas = document.createElement('canvas');
  let ctx = canvas.getContext('2d');
  ctx.font = `${em}px sans-serif`;
  const width = Math.max(1, Math.ceil(ctx.measureText(text).width));
  const height = Math.round(em * 1.3);
  canvas.width = width;
  canvas.height = height;
  ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.font = `${em}px sans-serif`;
  ctx.fillText(text, 0, em);
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const stride = Math.ceil(width / 8);
  const bits = new Uint8Array(stride * height).fill(0xff);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (rgba[(y * width + x) * 4 + 3] > 127) bits[y * stride + (x >> 3)] &= ~(0x80 >> (x & 7));
  }
  return { width, height, bits, em };
}

/** 瀏覽器用:Logo 轉成 JPEG (白底) */
export async function canvasImage(href) {
  const image = await createImageBitmap(await (await fetch(href)).blob());
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0);
  const data = atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1]);
  return { width: canvas.width, height: canvas.height, jpeg: Uint8Array.from(data, (c) => c.charCodeAt(0)) };
}

/** sheets = [{ W, H, prims }] → Uint8Array */
export async function makePdf(sheets, { rasterText = canvasText, loadImage = canvasImage } = {}) {
  const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
  const objects = [null, null, null]; // 1: Catalog, 2: Pages, 3: Font
  const add = (dict, stream) => { objects.push({ dict, stream }); return objects.length; };
  const images = new Map();
  const pages = [];

  for (const sheet of sheets) {
    const used = new Set();
    const ops = [`${n(PT)} 0 0 ${n(PT)} 0 0 cm 1 J 1 j`];
    let layer = null;
    const style = (name) => {
      if (name === layer) return;
      layer = name;
      const [width, dash] = STYLE[name] || STYLE.OUTLINE;
      ops.push(`${width} w [${dash ? dash.join(' ') : ''}] 0 d`);
    };
    const image = async (key, make) => {
      if (!images.has(key)) images.set(key, await make());
      const name = images.get(key);
      used.add(name);
      return name;
    };
    for (const p of sheet.prims) {
      if (p.type === 'dimdef') continue;
      if (p.type !== 'text' && p.type !== 'image') style(p.layer);
      if (p.type === 'line') ops.push(`${n(p.a[0])} ${n(p.a[1])} m ${n(p.b[0])} ${n(p.b[1])} l S`);
      else if (p.type === 'circle') ops.push(`${circlePath(p.c, p.r)} S`);
      else if (p.type === 'arc') ops.push(`${circlePath(p.c, p.r, p.a0, (p.a1 - p.a0 + 360) % 360)} S`);
      else if (p.type === 'poly' || p.type === 'tri') {
        const path = p.pts.map((q, i) => `${n(q[0])} ${n(q[1])} ${i ? 'l' : 'm'}`).join(' ');
        ops.push(p.type === 'tri' ? `${path} f` : `${path} S`);
      } else if (p.type === 'image') {
        const name = await image(`img:${p.href}`, async () => {
          const img = await loadImage(p.href);
          const id = add(`/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, img.jpeg);
          return { id, name: `I${id}`, width: img.width, height: img.height };
        });
        // 保持比例置中
        const k = Math.min(p.w / name.width, p.h / name.height);
        const [w, h] = [name.width * k, name.height * k];
        ops.push(`q ${n(w)} 0 0 ${n(h)} ${n(p.p[0] + (p.w - w) / 2)} ${n(p.p[1] + (p.h - h) / 2)} cm /${name.name} Do Q`);
      } else if (p.type === 'text' && p.text) {
        const size = p.h * 1.15;
        const a = ((p.rot || 0) * Math.PI) / 180;
        const [cos, sin] = [Math.cos(a), Math.sin(a)];
        const glyphs = [...p.text].map(glyph);
        if (glyphs.every(Boolean)) {
          const width = (glyphs.reduce((s, g) => s + g[1], 0) / 1000) * size;
          const back = p.anchor === 'middle' ? width / 2 : 0;
          const str = glyphs.map(([code]) => (code < 127 && !'()\\'.includes(String.fromCharCode(code)) ? String.fromCharCode(code) : `\\${code.toString(8).padStart(3, '0')}`)).join('');
          ops.push(`BT /F1 ${n(size)} Tf ${n(cos)} ${n(sin)} ${n(-sin)} ${n(cos)} ${n(p.p[0] - cos * back)} ${n(p.p[1] - sin * back)} Tm (${str}) Tj ET`);
        } else {
          const img = await image(`text:${p.text}`, async () => {
            const t = rasterText(p.text);
            const id = add(`/Type /XObject /Subtype /Image /Width ${t.width} /Height ${t.height} /ImageMask true /BitsPerComponent 1`, t.bits);
            return { id, name: `I${id}`, width: t.width, em: t.em };
          });
          const width = (img.width / img.em) * size;
          const height = 1.3 * size;
          const back = p.anchor === 'middle' ? width / 2 : 0;
          const x = p.p[0] - cos * back + sin * 0.3 * size;
          const y = p.p[1] - sin * back - cos * 0.3 * size;
          ops.push(`q ${n(width * cos)} ${n(width * sin)} ${n(-height * sin)} ${n(height * cos)} ${n(x)} ${n(y)} cm /${img.name} Do Q`);
        }
      }
    }
    const content = enc(ops.join('\n'));
    const contentId = add('', content);
    const xobjects = [...used].map((u) => `/${u.name} ${u.id} 0 R`).join(' ');
    pages.push(add(`/Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(sheet.W * PT)} ${n(sheet.H * PT)}] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R >> /XObject << ${xobjects} >> >>`));
  }
  objects[0] = { dict: '/Type /Catalog /Pages 2 0 R' };
  objects[1] = { dict: `/Type /Pages /Kids [${pages.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length}` };
  objects[2] = { dict: '/Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding' };

  const chunks = [];
  let length = 0;
  const push = (data) => { const bytes = typeof data === 'string' ? enc(data) : data; chunks.push(bytes); length += bytes.length; };
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  const offsets = objects.map((o, i) => {
    const at = length;
    push(`${i + 1} 0 obj\n<< ${o.dict}${o.stream ? ` /Length ${o.stream.length}` : ''} >>\n`);
    if (o.stream) { push('stream\n'); push(o.stream); push('\nendstream\n'); }
    push('endobj\n');
    return at;
  });
  const xref = length;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
