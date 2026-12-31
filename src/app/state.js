// 各模組共用的目前狀態
export const blankState = () => ({ steps: [], offsets: {}, overrides: {}, manual: [], lines: [], notes: [], section: null, autoSection: true, autoDetail: true, fast: false, dimStyle: { h: 3.2, decimals: 2, unit: 'mm', pcd: true, sym: true, asm: true, hideAsm: true, tolTable: true }, bom: {}, paper: 'A3', angle: 'third', viewScale: { main: null, iso: null }, hiddenViews: [], extraViews: [], pageOf: {}, dashes: {}, holeTable: false, explode: 0, title: { date: new Date().toLocaleDateString('sv') } });

export const app = {
  state: blankState(),
  source: null, // 原始 STEP 文字
  fileName: 'part',
  snap: null,
  drawn: null,
  dims: [],
  undo: [],
  redo: [],
  selected: null,
  page: 1,
  busy: false,
  dirty: false,
};
