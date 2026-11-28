// Multi-chart grids (TradingView "Select layout") and the shared sync bus.

// cols/rows are CSS grid templates; `areas` places charts for uneven layouts (chart i gets area letter i)
export const GRIDS = {
  1: { count: 1, cols: '1fr', rows: '1fr' },
  '2v': { count: 2, cols: '1fr 1fr', rows: '1fr' },
  '2h': { count: 2, cols: '1fr', rows: '1fr 1fr' },
  '3v': { count: 3, cols: 'repeat(3, 1fr)', rows: '1fr' },
  '3h': { count: 3, cols: '1fr', rows: 'repeat(3, 1fr)' },
  '3l': { count: 3, cols: '1fr 1fr', rows: '1fr 1fr', areas: '"a b" "a c"' },
  '3t': { count: 3, cols: '1fr 1fr', rows: '1fr 1fr', areas: '"a a" "b c"' },
  4: { count: 4, cols: '1fr 1fr', rows: '1fr 1fr' },
  '4v': { count: 4, cols: 'repeat(4, 1fr)', rows: '1fr' },
  '4l': { count: 4, cols: '2fr 1fr', rows: 'repeat(3, 1fr)', areas: '"a b" "a c" "a d"' },
  6: { count: 6, cols: 'repeat(3, 1fr)', rows: '1fr 1fr' },
  8: { count: 8, cols: 'repeat(4, 1fr)', rows: '1fr 1fr' },
};
export const GRID_ROWS = [['1'], ['2v', '2h'], ['3v', '3h', '3l', '3t'], ['4', '4v', '4l'], ['6'], ['8']];
export const MAX_CHARTS = 8;
export const DEFAULT_SYNC = { symbol: false, interval: false, crosshair: true, time: false };

export const gridStyle = (id) => {
  const g = GRIDS[id] || GRIDS[1];
  return { gridTemplateColumns: g.cols, gridTemplateRows: g.rows, ...(g.areas ? { gridTemplateAreas: g.areas } : {}) };
};
export const cellStyle = (id, i) => (GRIDS[id]?.areas ? { gridArea: 'abcdefgh'[i] } : undefined);

/** Tiny event bus: charts publish crosshair/scroll positions, the others follow */
export function createBus() {
  const handlers = {};
  return {
    on(type, fn) {
      (handlers[type] ||= new Set()).add(fn);
      return () => handlers[type].delete(fn);
    },
    emit(type, data) {
      handlers[type]?.forEach((fn) => fn(data));
    },
  };
}
