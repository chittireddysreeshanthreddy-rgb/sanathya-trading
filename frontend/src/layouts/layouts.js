// Saved chart layouts (like TradingView's "Save layout" / "Open layout").
// A layout remembers the whole screen: the chart grid, sync options, and for every chart its symbol,
// timeframe, chart type, chart settings and indicators, plus all drawings.
// Stored as chartdesk:* keys, so layouts are saved to the signed-in account automatically.
import { DEFAULT_SETTINGS } from '../chart/chartTypes.js';
import { GRIDS, MAX_CHARTS, DEFAULT_SYNC } from './grid.js';

const PREFIX = 'chartdesk:';
const INDEX_KEY = `${PREFIX}layouts`; // { activeId, autosave, items: [{ id, name, symbol, display, tf, charts, updatedAt }] }
const layoutKey = (id) => `${PREFIX}layout:${id}`;
const DRAW_PREFIX = `${PREFIX}drawings:`;
export const CHARTS_KEY = `${PREFIX}charts`;
// chart type & settings: chart 0 keeps the original keys, chart N uses "<key>:N"
const typeKey = (i) => (i ? `${PREFIX}chart-type:${i}` : `${PREFIX}chart-type`);
const settingsKey = (i) => (i ? `${PREFIX}chart-settings:${i}` : `${PREFIX}chart-settings`);

const read = (k, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

function drawingKeys() {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(DRAW_PREFIX)) out.push(k);
  }
  return out;
}

// ---------- index ----------

export function readIndex() {
  const idx = read(INDEX_KEY, null);
  return {
    activeId: idx?.activeId || null,
    autosave: idx?.autosave !== false,
    items: Array.isArray(idx?.items) ? idx.items.filter((i) => i && i.id && i.name) : [],
  };
}
export const writeIndex = (idx) => write(INDEX_KEY, idx);

// ---------- chart state ----------

/** Snapshot of the screen as it is now (normalised, so equal screens give equal snapshots) */
export function captureState() {
  const charts = read(CHARTS_KEY, null) || { grid: '1', active: 0, sync: DEFAULT_SYNC, panes: [] };
  const n = charts.panes.length;
  const drawings = {};
  for (const k of drawingKeys().sort()) {
    const list = read(k, []);
    if (Array.isArray(list) && list.length) drawings[k.slice(DRAW_PREFIX.length)] = list;
  }
  const activePane = charts.panes[charts.active] || charts.panes[0];
  return {
    version: 2,
    charts,
    types: Array.from({ length: n }, (_, i) => read(typeKey(i), 'candles')),
    settings: Array.from({ length: n }, (_, i) => ({ ...DEFAULT_SETTINGS, ...read(settingsKey(i), {}) })),
    drawings,
    // shown in the layout list
    symbol: activePane?.symbol || null,
    tf: activePane?.tf || '1h',
  };
}

/** A fresh single chart for "Create new layout" */
export function blankState(selected) {
  const sym = selected || captureState().symbol;
  return {
    version: 2,
    charts: { grid: '1', active: 0, sync: { ...DEFAULT_SYNC }, panes: [{ symbol: sym, tf: '1h', indicators: [] }] },
    types: ['candles'],
    settings: [{ ...DEFAULT_SETTINGS }],
    drawings: {},
    symbol: sym,
    tf: '1h',
  };
}

/** Layouts saved before multi-chart had one chart: convert them */
function upgrade(state) {
  if (state?.version === 2) return state;
  const sym = state?.symbol?.symbol ? state.symbol : null;
  return {
    version: 2,
    charts: { grid: '1', active: 0, sync: { ...DEFAULT_SYNC }, panes: sym ? [{ symbol: sym, tf: state.tf || '1h', indicators: state.indicators || [] }] : [] },
    types: [state?.chartType || 'candles'],
    settings: [state?.settings || DEFAULT_SETTINGS],
    drawings: state?.drawings || {},
    symbol: sym,
    tf: state?.tf || '1h',
  };
}

/** Write a layout's state into the live chart keys (the app then reloads the charts) */
export function applyState(raw) {
  const state = upgrade(raw);
  write(CHARTS_KEY, state.charts);
  for (let i = 0; i < MAX_CHARTS; i++) {
    if (i < state.types.length) {
      write(typeKey(i), state.types[i] || 'candles');
      write(settingsKey(i), state.settings[i] || DEFAULT_SETTINGS);
    } else if (i > 0) {
      localStorage.removeItem(typeKey(i));
      localStorage.removeItem(settingsKey(i));
    }
  }
  for (const k of drawingKeys()) localStorage.removeItem(k);
  for (const [sym, list] of Object.entries(state.drawings || {})) write(DRAW_PREFIX + sym, list);
}

export const readLayout = (id) => read(layoutKey(id), null);

export function saveLayout(idx, id, name, state) {
  write(layoutKey(id), state);
  const meta = {
    id,
    name,
    symbol: state.symbol?.symbol,
    display: state.symbol?.display,
    tf: state.tf,
    charts: state.charts?.panes ? Math.min(state.charts.panes.length, chartCount(state)) : 1,
    updatedAt: Date.now(),
  };
  const items = idx.items.some((i) => i.id === id) ? idx.items.map((i) => (i.id === id ? meta : i)) : [...idx.items, meta];
  return { ...idx, items };
}

export function deleteLayout(idx, id) {
  localStorage.removeItem(layoutKey(id));
  return { ...idx, items: idx.items.filter((i) => i.id !== id), activeId: idx.activeId === id ? null : idx.activeId };
}

export const newLayoutId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function chartCount(state) {
  return GRIDS[state?.charts?.grid]?.count || 1;
}

export function drawingCount(state) {
  return Object.values(state?.drawings || {}).reduce((n, l) => n + l.length, 0);
}

export function indicatorCount(state) {
  return (state?.charts?.panes || []).reduce((n, p) => n + (p.indicators?.length || 0), 0);
}
