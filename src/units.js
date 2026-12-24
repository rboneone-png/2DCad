// 尺寸數字的單位與小數位 (模型一律是 mm)
export const DEFAULT_STYLE = { h: 3.2, decimals: 2, unit: 'mm', pcd: true, sym: true, asm: true, hideAsm: true, tolTable: true };
export const inUnit = (mm, style) => (style?.unit === 'inch' ? mm / 25.4 : mm);
export const fromUnit = (v, style) => (style?.unit === 'inch' ? v * 25.4 : v);
export const num = (mm, style) => String(Number(inUnit(mm, style).toFixed(style?.decimals ?? 2)) || 0);
