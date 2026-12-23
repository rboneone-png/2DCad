// 從 STEP 文字取出實體名稱 (組合件零件表用)

function decode(s) {
  return s
    .replace(/\\X2\\([0-9A-F]+)\\X0\\/g, (_, hex) => hex.match(/.{4}/g).map((h) => String.fromCharCode(parseInt(h, 16))).join(''))
    .replace(/\\X\\([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replaceAll("''", "'");
}

const collect = (text, type) => [...text.matchAll(new RegExp(`=\\s*${type}\\s*\\(\\s*'((?:[^']|'')*)'`, 'g'))].map((m) => decode(m[1]).trim());

/** 只有名稱數量與實體數量一致時才能依序對應,否則回傳空陣列讓使用者自行填寫 */
export function stepNames(text, count) {
  const meaningful = (n) => n && !/^(none|open cascade.*|solid|body)?\s*[\d.]*$/i.test(n);
  for (const type of ['MANIFOLD_SOLID_BREP', 'PRODUCT']) {
    let names = collect(text, type);
    // 組合件的第一個 PRODUCT 通常是整個組合本身
    if (type === 'PRODUCT' && names.length === count + 1) names = names.slice(1);
    if (names.length === count && names.some(meaningful)) return names.map((n) => (meaningful(n) ? n : ''));
  }
  return [];
}
