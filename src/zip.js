// 最小的 ZIP (只儲存、不壓縮),供批次匯出
const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** files = [{ name, text }] → Uint8Array */
export function zip(files) {
  const enc = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  const record = (size, fill) => {
    const view = new DataView(new ArrayBuffer(size));
    let at = 0;
    fill({
      u16: (v) => { view.setUint16(at, v, true); at += 2; },
      u32: (v) => { view.setUint32(at, v >>> 0, true); at += 4; },
    });
    return new Uint8Array(view.buffer);
  };
  for (const file of files) {
    const name = enc.encode(file.name);
    const data = file.data || enc.encode(file.text);
    const crc = crc32(data);
    // 0x0800: 檔名為 UTF-8
    const common = (w) => { w.u16(20); w.u16(0x0800); w.u16(0); w.u16(0); w.u16(0x21); w.u32(crc); w.u32(data.length); w.u32(data.length); w.u16(name.length); };
    const local = record(30, (w) => { w.u32(0x04034b50); common(w); w.u16(0); });
    central.push(record(46, (w) => { w.u32(0x02014b50); w.u16(20); common(w); w.u16(0); w.u16(0); w.u16(0); w.u16(0); w.u32(0); w.u32(offset); }), name);
    chunks.push(local, name, data);
    offset += local.length + name.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = record(22, (w) => { w.u32(0x06054b50); w.u16(0); w.u16(0); w.u16(files.length); w.u16(files.length); w.u32(size); w.u32(offset); w.u16(0); });
  const all = [...chunks, ...central, end];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let at = 0;
  for (const c of all) { out.set(c, at); at += c.length; }
  return out;
}
