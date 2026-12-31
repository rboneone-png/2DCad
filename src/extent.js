// 投影幾何的外框 (獨立成檔,核心與出圖都用得到)
export function extent(geo) {
  const lo = [Infinity, Infinity];
  const hi = [-Infinity, -Infinity];
  const put = (x, y) => { lo[0] = Math.min(lo[0], x); lo[1] = Math.min(lo[1], y); hi[0] = Math.max(hi[0], x); hi[1] = Math.max(hi[1], y); };
  for (const g of [...geo.visible, ...geo.hidden]) {
    if (g.p) g.p.forEach(([x, y]) => put(x, y));
    else if (g.t === 'arc') {
      // 只算圓弧實際走過的部分;當整圓算會把視圖撐大,投影就對不齊
      const sweep = (((g.a1 - g.a0) % 360) + 360) % 360;
      const quarters = [0, 90, 180, 270].filter((a) => (((a - g.a0) % 360) + 360) % 360 <= sweep);
      for (const a of [g.a0, g.a1, ...quarters]) put(g.c[0] + g.r * Math.cos((a * Math.PI) / 180), g.c[1] + g.r * Math.sin((a * Math.PI) / 180));
    } else { put(g.c[0] - g.r, g.c[1] - g.r); put(g.c[0] + g.r, g.c[1] + g.r); }
  }
  return { lo, hi, w: hi[0] - lo[0], h: hi[1] - lo[1] };
}
