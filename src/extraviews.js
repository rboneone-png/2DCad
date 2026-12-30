// 使用者新增的視圖 (左/後/仰視圖、自訂角度)。只有輪廓,不自動標尺寸
export const EXTRA_KINDS = { left: '左視圖', back: '後視圖', bottom: '仰視圖', custom: '自訂視圖' };

const FIXED = {
  left: { dir: [-1, 0, 0], x: [0, -1, 0] },
  back: { dir: [0, 1, 0], x: [-1, 0, 0] },
  bottom: { dir: [0, 0, -1], x: [1, 0, 0] },
};

/** 觀察方向。自訂角度:az 由前視往右轉,el 由水平往上抬 (度) */
export function direction(view) {
  const { kind, az = 0, el = 0 } = view;
  if (FIXED[kind]) return FIXED[kind];
  if (kind === 'proj') { const { dir, x, pictorial } = view; return { dir, x, pictorial }; }
  const [a, e] = [az, el].map((v) => (v * Math.PI) / 180);
  return { dir: [Math.cos(e) * Math.sin(a), -Math.cos(e) * Math.cos(a), Math.sin(e)], x: [Math.cos(a), Math.sin(a), 0] };
}

export const extraTitle = (v) => (v.kind === 'custom' ? `視圖 (方位 ${v.az}°, 仰角 ${v.el}°)` : EXTRA_KINDS[v.kind]);
