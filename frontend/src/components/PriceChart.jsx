import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createChart, HistogramSeries, LineSeries, CrosshairMode, PriceScaleMode, LineStyle } from 'lightweight-charts';
import { api as http, subscribeCandles, precisionFor } from '../api.js';
import { guard } from '../auth/session.js';
import DrawingLayer from '../drawing/DrawingLayer.jsx';
import { IndicatorManager } from '../indicators/manager.js';
import IndicatorLegend from '../indicators/IndicatorLegend.jsx';
import ChartToolbar, { TF_LABEL } from '../chart/ChartToolbar.jsx';
import ChartBottomBar from '../chart/ChartBottomBar.jsx';
import ContextMenu from '../chart/ContextMenu.jsx';
import MenuIcon from '../chart/MenuIcons.jsx';
import { SettingsDialog, TableViewDialog, ObjectTreeDialog, SaveTemplateDialog, Modal } from '../chart/Dialogs.jsx';
import SymbolSearch from './SymbolSearch.jsx';
import { DEFAULT_SETTINGS, createMainSeries, toSeriesData, lastSeriesPoint } from '../chart/chartTypes.js';

const TF_SECONDS = { '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800 };
const VISIBLE_BARS = 150; // how many recent bars are shown when a chart opens (like TradingView)
// Scrolling left loads older candles page by page, back to this date (or the oldest data the provider has)
const HISTORY_START = Date.UTC(2005, 0, 1) / 1000;
const LOAD_OLDER_AT = 40; // start loading when fewer than this many bars are left of the visible area

// Lightweight Charts shows times in UTC; shift by the browser offset so the axis shows local time.
const LOCAL_OFFSET = -new Date().getTimezoneOffset() * 60;
const toLocal = (c) => ({ ...c, time: c.time + LOCAL_OFFSET });

// Free-plan alternatives offered when a symbol needs a paid Twelve Data plan
const FREE_ALTERNATIVES = [
  { symbol: 'TD:XAU/USD', display: 'XAU/USD', description: 'Gold Spot / US Dollar', market: 'commodities' },
  { symbol: 'TD:XAG/USD', display: 'XAG/USD', description: 'Silver Spot / US Dollar', market: 'commodities' },
  { symbol: 'TD:EUR/USD', display: 'EUR/USD', description: 'Euro / US Dollar', market: 'forex' },
  { symbol: 'TD:AAPL', display: 'AAPL', description: 'Apple Inc', market: 'stocks' },
];

const SETTINGS_KEY = 'chartdesk:chart-settings';
const TYPE_KEY = 'chartdesk:chart-type';
const TEMPLATES_KEY = 'chartdesk:templates';

function loadJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

function exchangeLabel(symbol, info) {
  const prefix = symbol.split(':')[0];
  if (prefix === 'BINANCE') return 'Binance';
  if (prefix === 'TD') return { forex: 'FX', stocks: info.exchange || 'US', commodities: 'Commodity' }[info.market] || 'Twelve Data';
  return prefix; // NSE, BSE, MCX
}

/** index of the last bar whose time is <= t (for syncing the crosshair across different timeframes) */
function floorIndex(bars, t) {
  let lo = 0;
  let hi = bars.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (bars[m].time <= t) {
      ans = m;
      lo = m + 1;
    } else hi = m - 1;
  }
  return ans;
}

function findIndex(bars, time) {
  let lo = 0;
  let hi = bars.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (bars[m].time === time) return m;
    if (bars[m].time < time) lo = m + 1;
    else hi = m - 1;
  }
  return -1;
}

export default function PriceChart({
  symbol,
  info = {},
  tf,
  onTfChange,
  onPrice,
  indicators = [],
  onIndicatorChange,
  onIndicatorRemove,
  onIndicatorsReplace,
  onOpenIndicators,
  onSuggest,
  alerts = [],
  onCreateAlert,
  // multi-chart layout
  paneIndex = 0, // which chart in the grid (chart type & settings are saved per chart)
  active = true, // the selected chart: owns the top toolbar, drawing tools, range bar and keyboard shortcuts
  multi = false,
  onActivate,
  hosts = {}, // DOM nodes the active chart renders its toolbars into: { top, left, bottom }
  bus = null, // shared crosshair/scroll sync between charts
  sync = {}, // { crosshair, time }
  compares = [], // other symbols drawn on this chart as % lines: [{ symbol: {symbol, display, ...}, color, hidden }]
  onComparesChange,
}) {
  const typeKey = paneIndex ? `${TYPE_KEY}:${paneIndex}` : TYPE_KEY;
  const settingsKey = paneIndex ? `${SETTINGS_KEY}:${paneIndex}` : SETTINGS_KEY;
  const activeRef = useRef(active);
  activeRef.current = active;
  const onPriceRef = useRef(onPrice);
  onPriceRef.current = onPrice;
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const mouseInside = useRef(false); // the user's mouse is over this chart (only that chart broadcasts sync events)
  const paneId = useRef(Math.random().toString(36).slice(2));
  const wrapRef = useRef(null);
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const mainRef = useRef(null);
  const volumeRef = useRef(null);
  const dataRef = useRef([]);
  const precisionRef = useRef(2);
  const managerRef = useRef(null);
  const drawRef = useRef(null);
  const recalcTimer = useRef(null);
  const hoveringRef = useRef(false);
  const pendingRange = useRef(null);
  const alertLines = useRef([]);
  const lastMouse = useRef(null);
  const history = useRef({ gen: 0, loading: false, done: false }); // older-data paging state
  const loadOlderRef = useRef(null);
  // bar replay: the full data is kept in fullRef while dataRef holds the bars revealed so far
  const replayRef = useRef(null); // null | { phase: 'select' } | { phase: 'play', index }
  const fullRef = useRef(null);
  const loadAllHistoryRef = useRef(null);

  const [chartApi, setChartApi] = useState(null);
  const [state, setState] = useState({ loading: true, error: '' });
  const [legend, setLegend] = useState(null); // { bar, prevClose }
  const [indValues, setIndValues] = useState({});
  const [paneTops, setPaneTops] = useState([]);
  const [precision, setPrecision] = useState(2);
  const [retry, setRetry] = useState(0);
  const [settings, setSettings] = useState(() => ({ ...DEFAULT_SETTINGS, ...loadJson(settingsKey, {}) }));
  const [chartType, setChartType] = useState(() => loadJson(typeKey, 'candles'));
  const [templates, setTemplates] = useState(() => loadJson(TEMPLATES_KEY, []));
  const [menu, setMenu] = useState(null); // right-click menu
  const [dialog, setDialog] = useState(null); // settings | table | tree | saveTemplate
  const [activeRange, setActiveRange] = useState(null);
  const [historyState, setHistoryState] = useState(''); // '' | 'loading' | 'start'

  // Latest values for use inside long-lived callbacks (so changing them doesn't reload data)
  const chartTypeRef = useRef(chartType);
  chartTypeRef.current = chartType;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => saveJson(settingsKey, settings), [settings, settingsKey]);
  useEffect(() => saveJson(typeKey, chartType), [chartType, typeKey]);
  useEffect(() => saveJson(TEMPLATES_KEY, templates), [templates]);

  const fmt = useCallback((v) => (v == null || Number.isNaN(v) ? '' : Number(v).toFixed(precisionRef.current)), []);
  const display = info.display || symbol.split(':').slice(1).join(':');

  const refreshPaneTops = useCallback(() => {
    if (managerRef.current && containerRef.current) setPaneTops(managerRef.current.paneTops(containerRef.current));
  }, []);

  const recalcIndicators = useCallback(() => {
    const m = managerRef.current;
    if (!m) return;
    m.recompute(dataRef.current);
    setIndValues(m.values());
  }, []);

  const showLastLegend = useCallback(() => {
    const d = dataRef.current;
    if (!d.length || hoveringRef.current) return;
    setLegend({ bar: d[d.length - 1], prevClose: d.length > 1 ? d[d.length - 2].close : d[d.length - 1].open });
  }, []);

  const showRecent = useCallback(() => {
    const n = dataRef.current.length;
    if (!n || !chartRef.current) return;
    chartRef.current.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - VISIBLE_BARS), to: n + 8 });
  }, []);

  // ---------- create the chart once ----------
  useEffect(() => {
    const chart = createChart(containerRef.current, {
      autoSize: true,
      layout: {
        background: { color: '#131722' },
        textColor: '#d1d4dc',
        attributionLogo: true,
        panes: { separatorColor: '#2a2e39', separatorHoverColor: '#2962ff33', enableResize: true },
      },
      grid: { vertLines: { color: '#1e222d' }, horzLines: { color: '#1e222d' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: '#2a2e39' },
      timeScale: { borderColor: '#2a2e39', timeVisible: true, secondsVisible: false, rightOffset: 8 },
    });
    const volume = chart.addSeries(HistogramSeries, { priceScaleId: '', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

    const manager = new IndicatorManager(chart);
    managerRef.current = manager;

    chart.subscribeCrosshairMove((param) => {
      const d = dataRef.current;
      if (param?.time && d.length) {
        hoveringRef.current = true;
        const i = findIndex(d, param.time);
        if (i >= 0) setLegend({ bar: d[i], prevClose: i > 0 ? d[i - 1].close : d[i].open });
      } else {
        hoveringRef.current = false;
        showLastLegend();
      }
      setIndValues(manager.values(param?.time ? param.seriesData : undefined));
      if (replayRef.current?.phase === 'select') setReplayHover(param?.point && param.time ? param.point.x : null);
      const cv = {};
      for (const [sym, e] of compareRefs.current) {
        const v = param?.time ? param.seriesData.get(e.series) : null;
        cv[sym] = v?.value ?? e.data[e.data.length - 1]?.value ?? null;
      }
      setCmpValues(cv);
      // crosshair sync: tell the other charts where the mouse is
      if (bus && mouseInside.current && syncRef.current.crosshair) bus.emit('crosshair', { from: paneId.current, time: param?.time ?? null });
    });

    // TradingView-style infinite history: scrolling near the left edge loads older candles
    chart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      if (r && r.from < LOAD_OLDER_AT) loadOlderRef.current?.();
      // time sync: scrolling/zooming this chart moves the others to the same dates
      if (bus && mouseInside.current && syncRef.current.time) {
        const range = chart.timeScale().getVisibleRange();
        if (range) bus.emit('range', { from: paneId.current, range });
      }
    });

    const offCross = bus?.on('crosshair', ({ from, time }) => {
      if (from === paneId.current || !mainRef.current) return;
      const d = dataRef.current;
      const i = time == null ? -1 : floorIndex(d, time);
      try {
        if (i < 0) {
          chart.clearCrosshairPosition();
          hoveringRef.current = false;
          showLastLegend();
        } else {
          chart.setCrosshairPosition(d[i].close, d[i].time, mainRef.current);
          hoveringRef.current = true;
          setLegend({ bar: d[i], prevClose: i > 0 ? d[i - 1].close : d[i].open });
        }
      } catch {
        /* chart not ready */
      }
    });
    const offRange = bus?.on('range', ({ from, range }) => {
      if (from === paneId.current || !dataRef.current.length) return;
      try {
        chart.timeScale().setVisibleRange(range);
      } catch {
        /* dates outside this chart's data */
      }
    });
    const el = containerRef.current;
    const enter = () => (mouseInside.current = true);
    const leave = () => {
      mouseInside.current = false;
      if (bus && syncRef.current.crosshair) bus.emit('crosshair', { from: paneId.current, time: null });
    };
    el.addEventListener('mouseenter', enter);
    el.addEventListener('mouseleave', leave);

    chart.subscribeClick((param) => {
      if (replayRef.current?.phase !== 'select' || param?.logical == null) return;
      startReplayRef.current?.(Math.round(param.logical));
    });

    const ro = new ResizeObserver(() => requestAnimationFrame(refreshPaneTops));
    ro.observe(containerRef.current);

    chartRef.current = chart;
    volumeRef.current = volume;
    return () => {
      offCross?.();
      offRange?.();
      el.removeEventListener('mouseenter', enter);
      el.removeEventListener('mouseleave', leave);
      ro.disconnect();
      clearTimeout(recalcTimer.current);
      setChartApi(null);
      managerRef.current = null;
      mainRef.current = null;
      chart.remove();
    };
  }, [refreshPaneTops, showLastLegend]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- main price series (re-created when the chart type or candle colours change) ----------
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (mainRef.current) chart.removeSeries(mainRef.current);
    alertLines.current = [];
    const main = createMainSeries(chart, chartType, settings, precisionRef.current);
    mainRef.current = main;
    const data = dataRef.current;
    if (data.length) {
      main.setData(toSeriesData(chartType, data));
      if (chartType === 'baseline') main.applyOptions({ baseValue: { type: 'price', price: data[Math.max(0, data.length - VISIBLE_BARS)].close } });
    }
    main.applyOptions({ priceLineVisible: settingsRef.current.lastPriceLine !== false });
    setChartApi({ chart, series: main, dataRef });
  }, [chartType, settings.upColor, settings.downColor]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- chart-wide settings ----------
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const gridColor = settings.grid ? '#1e222d' : 'rgba(0,0,0,0)';
    chart.applyOptions({
      layout: { background: { color: settings.background } },
      grid: { vertLines: { color: gridColor }, horzLines: { color: gridColor } },
      crosshair: { mode: settings.magnet ? CrosshairMode.Magnet : CrosshairMode.Normal },
    });
    // scale mode applies to the price chart only (pane 0), not to RSI/MACD panes
    chart.priceScale('right', 0).applyOptions({
      mode:
        { normal: PriceScaleMode.Normal, log: PriceScaleMode.Logarithmic, percent: PriceScaleMode.Percentage, indexed: PriceScaleMode.IndexedTo100 }[settings.scaleMode] ??
        PriceScaleMode.Normal,
      invertScale: Boolean(settings.invertScale),
    });
    mainRef.current?.applyOptions({ priceLineVisible: settings.lastPriceLine !== false });
    for (let i = 1; i < chart.panes().length; i++) chart.priceScale('right', i).applyOptions({ mode: PriceScaleMode.Normal });
    volumeRef.current?.applyOptions({ visible: settings.showVolume });
    const d = dataRef.current;
    if (d.length) {
      volumeRef.current?.setData(d.map((c) => ({ time: c.time, value: c.volume, color: c.close >= c.open ? `${settings.upColor}66` : `${settings.downColor}66` })));
    }
  }, [settings]);

  // ---------- indicators ----------
  useEffect(() => {
    const m = managerRef.current;
    if (!m) return;
    m.setInstances(indicators);
    recalcIndicators();
    requestAnimationFrame(() => requestAnimationFrame(refreshPaneTops));
  }, [indicators, chartApi, recalcIndicators, refreshPaneTops]);

  // the phone Menu tab opens the selected chart's settings
  useEffect(() => {
    const on = (e) => activeRef.current && e.detail === 'settings' && setDialog('settings');
    window.addEventListener('sanathya:chart', on);
    return () => window.removeEventListener('sanathya:chart', on);
  }, []);

  // ---------- bar replay ----------
  const [replay, setReplay] = useState(null); // mirrors replayRef for rendering: { phase, index, playing, speed }
  const [replayHover, setReplayHover] = useState(null);
  const startReplayRef = useRef(null);

  const showBars = useCallback(
    (index) => {
      const full = fullRef.current;
      const main = mainRef.current;
      if (!full || !main) return;
      const i = Math.max(1, Math.min(index, full.length - 1));
      const sub = full.slice(0, i + 1);
      dataRef.current = sub;
      const s = settingsRef.current;
      main.setData(toSeriesData(chartTypeRef.current, sub));
      volumeRef.current?.setData(sub.map((c) => ({ time: c.time, value: c.volume, color: c.close >= c.open ? `${s.upColor}66` : `${s.downColor}66` })));
      recalcIndicators();
      hoveringRef.current = false;
      showLastLegend();
      // keep the newest replayed bar on screen
      const ts = chartRef.current.timeScale();
      const r = ts.getVisibleLogicalRange();
      if (r && i > r.to - 3) ts.setVisibleLogicalRange({ from: r.from + (i - (r.to - 3)), to: i + 3 });
      replayRef.current = { phase: 'play', index: i };
      setReplay((rp) => ({ speed: 1, ...rp, phase: 'play', index: i, end: i >= full.length - 1 }));
    },
    [recalcIndicators, showLastLegend],
  );

  /** Replay button: start choosing the bar to replay from (or leave replay) */
  const toggleReplay = () => {
    if (replay) return exitReplay();
    if (!dataRef.current.length) return;
    fullRef.current = dataRef.current;
    replayRef.current = { phase: 'select' };
    setReplay({ phase: 'select', playing: false, speed: 1 });
  };
  const selectAgain = () => {
    if (!fullRef.current) return;
    showBars(fullRef.current.length - 1); // show everything while choosing
    replayRef.current = { phase: 'select' };
    setReplay((rp) => ({ ...rp, phase: 'select', playing: false }));
  };
  startReplayRef.current = (logical) => {
    setReplayHover(null);
    showBars(logical);
  };
  const exitReplay = useCallback(() => {
    const full = fullRef.current;
    replayRef.current = null;
    fullRef.current = null;
    setReplay(null);
    setReplayHover(null);
    if (!full || !mainRef.current) return;
    dataRef.current = full;
    const s = settingsRef.current;
    mainRef.current.setData(toSeriesData(chartTypeRef.current, full));
    volumeRef.current?.setData(full.map((c) => ({ time: c.time, value: c.volume, color: c.close >= c.open ? `${s.upColor}66` : `${s.downColor}66` })));
    recalcIndicators();
    hoveringRef.current = false;
    showLastLegend();
  }, [recalcIndicators, showLastLegend]);
  const stepReplay = (n) => replayRef.current?.phase === 'play' && showBars(replayRef.current.index + n);

  // play: reveal `speed` bars per second
  useEffect(() => {
    if (!replay?.playing || replay.phase !== 'play') return undefined;
    if (replay.end) {
      setReplay((rp) => ({ ...rp, playing: false }));
      return undefined;
    }
    const t = setTimeout(() => stepReplay(1), 1000 / replay.speed);
    return () => clearTimeout(t);
  }, [replay]); // eslint-disable-line react-hooks/exhaustive-deps

  // Shift+→ next bar, Shift+↓ play/pause (TradingView keys)
  useEffect(() => {
    if (!replay) return undefined;
    const onKey = (e) => {
      if (!activeRef.current) return;
      if (e.key === 'Escape' && replay.phase === 'select') return exitReplay();
      if (!e.shiftKey || replay.phase !== 'play') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepReplay(1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setReplay((rp) => ({ ...rp, playing: !rp.playing }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [replay]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- compare symbols (TradingView "Compare or add symbol") ----------
  const compareRefs = useRef(new Map()); // symbol -> { series, data }
  const [cmpValues, setCmpValues] = useState({});
  const cmpKey = compares.map((c) => c.symbol.symbol).join('|');
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !chartApi) return undefined;
    let cancelled = false;
    const offs = [];
    for (const c of compares) {
      const sym = c.symbol.symbol;
      const series = chart.addSeries(
        LineSeries,
        { color: c.color, lineWidth: 2, priceLineVisible: false, lastValueVisible: true, visible: !c.hidden, crosshairMarkerRadius: 3, title: c.symbol.display },
        0,
      );
      const entry = { series, data: [] };
      compareRefs.current.set(sym, entry);
      http
        .candles(sym, tf)
        .then(({ candles: rows }) => {
          if (cancelled) return;
          entry.data = rows.map((r) => ({ time: r.time + LOCAL_OFFSET, value: r.close }));
          const p = precisionFor(rows[rows.length - 1]?.close || 1);
          series.applyOptions({ priceFormat: { type: 'price', precision: p, minMove: 1 / 10 ** p } });
          series.setData(entry.data);
          setCmpValues((v) => ({ ...v, [sym]: entry.data[entry.data.length - 1]?.value ?? null }));
        })
        .catch((err) => !cancelled && setCmpValues((v) => ({ ...v, [sym]: err.message.startsWith('PAID_PLAN') ? 'paid plan' : 'no data' })));
      offs.push(
        subscribeCandles(sym, tf, (candle) => {
          if (cancelled || !entry.data.length) return;
          const pt = { time: candle.time + LOCAL_OFFSET, value: candle.close };
          const last = entry.data[entry.data.length - 1];
          if (pt.time < last.time) return;
          if (pt.time === last.time) entry.data[entry.data.length - 1] = pt;
          else entry.data.push(pt);
          series.update(pt);
        }),
      );
    }
    return () => {
      cancelled = true;
      offs.forEach((off) => off());
      for (const [, e] of compareRefs.current) {
        try {
          chart.removeSeries(e.series);
        } catch {
          /* chart already removed */
        }
      }
      compareRefs.current.clear();
    };
  }, [cmpKey, tf, chartApi]); // eslint-disable-line react-hooks/exhaustive-deps

  // colour / hidden changes without reloading data
  useEffect(() => {
    for (const c of compares) compareRefs.current.get(c.symbol.symbol)?.series.applyOptions({ color: c.color, visible: !c.hidden });
  }, [compares]);

  const CMP_COLORS = ['#f7931a', '#e040fb', '#00bcd4', '#ffeb3b', '#8bc34a', '#ff5252', '#7e57c2', '#26c6da'];
  const addCompare = (r) => {
    if (r.symbol === symbol || compares.some((c) => c.symbol.symbol === r.symbol)) return;
    const used = new Set(compares.map((c) => c.color));
    const color = CMP_COLORS.find((c) => !used.has(c)) || CMP_COLORS[compares.length % CMP_COLORS.length];
    const sym = { symbol: r.symbol, display: r.display, description: r.description, market: r.market, ...(r.exchange ? { exchange: r.exchange } : {}) };
    onComparesChange?.([...compares, { symbol: sym, color, hidden: false }]);
    // comparing only makes sense in percent: switch the scale like TradingView does
    if (!compares.length && settings.scaleMode !== 'percent') setSettings((st) => ({ ...st, scaleMode: 'percent', lockRatio: false }));
  };
  const removeCompare = (sym) => {
    const next = compares.filter((c) => c.symbol.symbol !== sym);
    onComparesChange?.(next);
    if (!next.length && settings.scaleMode === 'percent') setSettings((st) => ({ ...st, scaleMode: 'normal' }));
  };
  const toggleCompare = (sym) => onComparesChange?.(compares.map((c) => (c.symbol.symbol === sym ? { ...c, hidden: !c.hidden } : c)));

  // ---------- lock price to bar ratio: zooming the time axis zooms the price axis by the same amount ----------
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !chartApi || !settings.lockRatio) return undefined;
    const ps = chart.priceScale('right', 0);
    const ts = chart.timeScale();
    const spacing = () => {
      const r = ts.getVisibleLogicalRange();
      return r && r.to > r.from ? ts.width() / (r.to - r.from) : null;
    };
    const pr = ps.getVisibleRange();
    const sp0 = spacing();
    const h0 = chart.paneSize(0).height;
    if (!pr || !sp0 || !h0) return undefined;
    const pricePerBar = ((pr.to - pr.from) / h0) * sp0; // price units per bar width — kept constant
    ps.setAutoScale(false);
    const onZoom = () => {
      const sp = spacing();
      const cur = ps.getVisibleRange();
      const h = chart.paneSize(0).height;
      if (!sp || !cur || !h) return;
      const half = ((pricePerBar / sp) * h) / 2;
      const mid = (cur.from + cur.to) / 2;
      if (Math.abs(cur.to - cur.from - half * 2) > 1e-9 * Math.abs(mid || 1)) ps.setVisibleRange({ from: mid - half, to: mid + half });
    };
    ts.subscribeVisibleLogicalRangeChange(onZoom);
    return () => ts.unsubscribeVisibleLogicalRangeChange(onZoom);
  }, [settings.lockRatio, chartApi]);

  // ---------- countdown to bar close (under the last-price label) ----------
  const [countdown, setCountdown] = useState(null); // { text, top, width, up }
  useEffect(() => {
    if (settings.countdown === false || !chartApi || replay) {
      setCountdown(null);
      return undefined;
    }
    const tick = () => {
      const d = dataRef.current;
      const main = mainRef.current;
      const chart = chartRef.current;
      if (!d.length || !main || !chart) return setCountdown(null);
      const last = d[d.length - 1];
      const left = Math.max(0, Math.floor(last.time + TF_SECONDS[tf] - (Date.now() / 1000 + LOCAL_OFFSET)));
      const y = main.priceToCoordinate(last.close);
      if (y == null || y < 0 || y > chart.paneSize(0).height - 10) return setCountdown(null);
      const dd = Math.floor(left / 86400);
      const hh = Math.floor((left % 86400) / 3600);
      const mm = Math.floor((left % 3600) / 60);
      const ss = left % 60;
      const p2 = (n) => String(n).padStart(2, '0');
      const text = dd ? `${dd}d ${p2(hh)}h` : hh ? `${p2(hh)}:${p2(mm)}:${p2(ss)}` : `${p2(mm)}:${p2(ss)}`;
      setCountdown({ text, top: y + 10, width: chart.priceScale('right', 0).width(), up: last.close >= last.open });
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [settings.countdown, chartApi, tf, Boolean(replay)]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- alert lines for this symbol ----------
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    for (const l of alertLines.current) {
      try {
        main.removePriceLine(l);
      } catch {
        /* series was replaced */
      }
    }
    alertLines.current = alerts
      .filter((a) => a.active)
      .map((a) =>
        main.createPriceLine({ price: a.price, color: '#ff9800', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '⏰' }),
      );
  }, [alerts, chartApi]);

  // ---------- history + live candles ----------
  useEffect(() => {
    let cancelled = false;
    const volume = volumeRef.current;
    history.current = { gen: history.current.gen + 1, loading: false, done: false };
    replayRef.current = null;
    fullRef.current = null;
    setReplay(null);
    setHistoryState('');
    setState({ loading: true, error: '' });
    mainRef.current?.setData([]);
    volume.setData([]);
    dataRef.current = [];
    recalcIndicators();

    const volBar = (c) => {
      const s = settingsRef.current;
      return { time: c.time, value: c.volume, color: c.close >= c.open ? `${s.upColor}66` : `${s.downColor}66` };
    };

    const reportPrice = () => {
      const d = dataRef.current;
      if (!d.length) return;
      const last = d[d.length - 1];
      const prev = d.length > 1 ? d[d.length - 2].close : last.open;
      onPriceRef.current?.({ price: last.close, change: last.close - prev, changePct: ((last.close - prev) / prev) * 100, precision: precisionFor(last.close) });
    };

    http
      .candles(symbol, tf)
      .then(({ candles: rows }) => {
        if (cancelled) return;
        const local = rows.map(toLocal);
        dataRef.current = local;
        if (local.length) {
          const p = precisionFor(local[local.length - 1].close);
          precisionRef.current = p;
          setPrecision(p);
          mainRef.current?.applyOptions({ priceFormat: { type: 'price', precision: p, minMove: 1 / 10 ** p } });
          managerRef.current?.setPrecision(p);
        }
        const main = mainRef.current;
        main?.setData(toSeriesData(chartTypeRef.current, local));
        if (chartTypeRef.current === 'baseline' && local.length) {
          main.applyOptions({ baseValue: { type: 'price', price: local[Math.max(0, local.length - VISIBLE_BARS)].close } });
        }
        volume.setData(local.map(volBar));
        recalcIndicators();
        // zoom: a date-range button was pressed, or default to the most recent bars
        const r = pendingRange.current;
        pendingRange.current = null;
        if (r && local.length) {
          if (r.all) {
            setTimeout(() => loadAllHistoryRef.current?.(), 0);
          } else {
            const last = local[local.length - 1].time;
            const from = r.ytd ? Date.UTC(new Date().getFullYear(), 0, 1) / 1000 + LOCAL_OFFSET : last - r.secs;
            try {
              chartRef.current.timeScale().setVisibleRange({ from: Math.max(from, local[0].time), to: last });
            } catch {
              showRecent();
            }
          }
        } else showRecent();
        hoveringRef.current = false;
        showLastLegend();
        reportPrice();
        setState({ loading: false, error: local.length ? '' : 'No data for this symbol/timeframe' });
      })
      .catch((err) => !cancelled && setState({ loading: false, error: err.message }));

    const onCandle = (candle) => {
      if (cancelled) return;
      const c = toLocal(candle);
      if (replayRef.current && fullRef.current) {
        const f = fullRef.current;
        const lf = f[f.length - 1];
        if (lf && c.time === lf.time) f[f.length - 1] = c;
        else if (!lf || c.time > lf.time) f.push(c);
        return;
      }
      const d = dataRef.current;
      const last = d[d.length - 1];
      if (last && c.time < last.time) return; // never update an older bar
      if (last && c.time === last.time) d[d.length - 1] = c;
      else d.push(c);
      const pt = lastSeriesPoint(chartTypeRef.current, d);
      if (pt) mainRef.current?.update(pt);
      volume.update(volBar(c));
      showLastLegend();
      reportPrice();
      if (!recalcTimer.current) {
        recalcTimer.current = setTimeout(() => {
          recalcTimer.current = null;
          recalcIndicators();
        }, 300);
      }
    };
    const onStreamError = (message) => setState((s) => ({ ...s, error: `Live feed: ${message}` }));
    const unsubscribe = subscribeCandles(symbol, tf, onCandle, onStreamError);

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [symbol, tf, recalcIndicators, retry, showRecent, showLastLegend]);

  // "Start of available data" is shown briefly, then hidden
  useEffect(() => {
    if (historyState !== 'start') return undefined;
    const t = setTimeout(() => setHistoryState(''), 4000);
    return () => clearTimeout(t);
  }, [historyState]);

  // Rate limits and network hiccups are temporary: try again automatically
  useEffect(() => {
    if (!state.error || !/limit|credits|fetch|network|timeout|reach/i.test(state.error)) return undefined;
    const t = setTimeout(() => setRetry((r) => r + 1), 20000);
    return () => clearTimeout(t);
  }, [state.error]);

  // ---------- older history (page by page, back to 2005) ----------

  const loadOlder = useCallback(async () => {
    const h = history.current;
    const d = dataRef.current;
    if (h.loading || h.done || !d.length || !mainRef.current || replayRef.current) return 0;
    const firstUtc = d[0].time - LOCAL_OFFSET;
    if (firstUtc <= HISTORY_START) {
      h.done = true;
      setHistoryState('start');
      return 0;
    }
    const gen = h.gen;
    h.loading = true;
    setHistoryState('loading');
    try {
      const { candles: rows } = await http.candles(symbol, tf, 1000, firstUtc);
      if (gen !== history.current.gen) return 0; // symbol/timeframe changed meanwhile
      const firstLocal = dataRef.current[0].time;
      const older = rows.map(toLocal).filter((c) => c.time < firstLocal && c.time - LOCAL_OFFSET >= HISTORY_START);
      if (!older.length) {
        h.done = true;
        setHistoryState('start');
        return 0;
      }
      const ts = chartRef.current.timeScale();
      const range = ts.getVisibleLogicalRange();
      const all = older.concat(dataRef.current);
      dataRef.current = all;
      const s = settingsRef.current;
      mainRef.current.setData(toSeriesData(chartTypeRef.current, all));
      volumeRef.current.setData(all.map((c) => ({ time: c.time, value: c.volume, color: c.close >= c.open ? `${s.upColor}66` : `${s.downColor}66` })));
      // keep the same candles on screen after adding bars on the left
      if (range) ts.setVisibleLogicalRange({ from: range.from + older.length, to: range.to + older.length });
      recalcIndicators();
      if (older[0].time - LOCAL_OFFSET <= HISTORY_START) {
        h.done = true;
        setHistoryState('start');
      } else setHistoryState('');
      return older.length;
    } catch {
      setHistoryState('');
      return 0;
    } finally {
      if (gen === history.current.gen) history.current.loading = false;
    }
  }, [symbol, tf, recalcIndicators]);
  loadOlderRef.current = loadOlder;

  /** "All" date range: keep loading older pages until 2005 / the oldest data available. */
  const loadAllHistory = useCallback(async () => {
    const gen = history.current.gen;
    for (let i = 0; i < 40 && !history.current.done && gen === history.current.gen; i++) {
      const n = await loadOlder();
      if (!n) break;
    }
    if (gen === history.current.gen) chartRef.current?.timeScale().fitContent();
  }, [loadOlder]);
  loadAllHistoryRef.current = loadAllHistory;

  // ---------- actions ----------

  const resetPriceScale = useCallback(() => {
    setSettings((st) => (st.lockRatio ? { ...st, lockRatio: false } : st));
    chartRef.current?.priceScale('right', 0).setAutoScale(true);
  }, []);

  const resetView = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    setSettings((st) => (st.lockRatio ? { ...st, lockRatio: false } : st));
    chart.priceScale('right', 0).applyOptions({ autoScale: true });
    chart.timeScale().resetTimeScale();
    showRecent();
    setActiveRange(null);
  }, [showRecent]);

  const lastPrice = () => {
    const d = dataRef.current;
    return d.length ? d[d.length - 1].close : null;
  };

  const createAlert = useCallback(
    (price) => {
      const p = price ?? lastPrice();
      if (p == null) return;
      onCreateAlert?.({ symbol, display, price: Number(fmt(p)) });
    },
    [onCreateAlert, symbol, display, fmt],
  );

  const onRange = (r) => {
    setActiveRange(r.id);
    pendingRange.current = r;
    if (tf !== r.tf) onTfChange?.(r.tf);
    else setRetry((n) => n + 1); // same interval: reload & zoom
  };

  const snapshot = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const shot = chart.takeScreenshot();
    const scale = shot.width / containerRef.current.clientWidth;
    const out = document.createElement('canvas');
    out.width = shot.width;
    out.height = shot.height;
    const ctx = out.getContext('2d');
    ctx.drawImage(shot, 0, 0);
    const draw = wrapRef.current.querySelector('.draw-canvas');
    if (draw) ctx.drawImage(draw, 0, 0, draw.clientWidth * scale, draw.clientHeight * scale);
    ctx.font = `${14 * scale}px -apple-system, Segoe UI, Roboto, sans-serif`;
    ctx.fillStyle = '#d1d4dc';
    ctx.fillText(`${display} · ${TF_LABEL[tf]} · ${exchangeLabel(symbol, info)} — ${new Date().toLocaleString()}`, 12 * scale, 22 * scale);
    out.toBlob((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${display.replace(/[^\w]+/g, '_')}_${TF_LABEL[tf]}_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else (wrapRef.current?.closest('.main') || wrapRef.current)?.requestFullscreen?.();
  };

  const saveTemplate = (name) => {
    const t = { name, chartType, indicators: indicators.map(({ type, params, colors }) => ({ type, params, colors })) };
    setTemplates((list) => [...list.filter((x) => x.name !== name), t]);
  };
  const applyTemplate = (t) => {
    setChartType(t.chartType || 'candles');
    onIndicatorsReplace?.(t.indicators.map((i, k) => ({ ...i, id: `${i.type}-${Date.now().toString(36)}${k}`, hidden: false })));
  };

  // Keyboard shortcuts (same as TradingView): Alt+R reset view, Alt+A add alert
  useEffect(() => {
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !e.altKey || !activeRef.current) return;
      const k = e.key.toLowerCase();
      if (k === 'r') {
        e.preventDefault();
        resetView();
      } else if (k === 'l' || k === 'p') {
        // Alt+L logarithmic, Alt+P percent (press again for regular)
        e.preventDefault();
        const mode = k === 'l' ? 'log' : 'percent';
        setSettings((st) => ({ ...st, scaleMode: st.scaleMode === mode ? 'normal' : mode }));
      } else if (k === 'i') {
        e.preventDefault();
        setSettings((st) => ({ ...st, invertScale: !st.invertScale }));
      } else if (k === 'a') {
        e.preventDefault();
        createAlert(lastMouse.current?.price ?? null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [resetView, createAlert]);

  // ---------- right-click menus ----------

  const onContextMenu = useCallback((m) => {
    lastMouse.current = m;
    if (!guard('the chart menu')) return;
    setMenu(m);
  }, []);

  const priceMenu = () => {
    const ps = chartRef.current?.priceScale('right', 0);
    const auto = ps ? ps.options().autoScale : true;
    const mode = (m) => () => setSettings((st) => ({ ...st, scaleMode: m, ...(m === 'log' ? { lockRatio: false } : {}) }));
    const flip = (k) => () => setSettings((st) => ({ ...st, [k]: !st[k] }));
    return [
      { label: 'Auto (fits data to screen)', check: auto && !settings.lockRatio, onClick: () => (auto ? ps?.setAutoScale(false) : resetPriceScale()) },
      { label: 'Lock price to bar ratio', check: Boolean(settings.lockRatio), disabled: settings.scaleMode === 'log', onClick: flip('lockRatio') },
      { divider: true },
      { label: 'Regular', check: settings.scaleMode === 'normal', onClick: mode('normal') },
      { label: 'Percent', check: settings.scaleMode === 'percent', shortcut: 'Alt + P', onClick: mode('percent') },
      { label: 'Indexed to 100', check: settings.scaleMode === 'indexed', onClick: mode('indexed') },
      { label: 'Logarithmic', check: settings.scaleMode === 'log', shortcut: 'Alt + L', onClick: mode('log') },
      { divider: true },
      { label: 'Invert scale', check: Boolean(settings.invertScale), shortcut: 'Alt + I', onClick: flip('invertScale') },
      { divider: true },
      { header: 'Labels' },
      { label: 'Last price line', check: settings.lastPriceLine !== false, onClick: flip('lastPriceLine') },
      { label: 'Countdown to bar close', check: settings.countdown !== false, onClick: flip('countdown') },
      { divider: true },
      { label: 'Reset price scale', icon: 'reset', onClick: resetPriceScale },
    ];
  };

  const timeMenu = () => {
    const ts = chartRef.current?.timeScale();
    return [
      { label: 'Reset time scale', icon: 'reset', shortcut: 'Alt + R', onClick: resetView },
      { label: 'Scroll to the most recent bar', icon: 'chevron', onClick: () => ts?.scrollToRealTime() },
      { label: 'Fit all loaded data', icon: 'fullscreen', onClick: () => ts?.fitContent() },
      { divider: true },
      { label: 'Load all history (back to 2005)', icon: 'table', onClick: () => loadAllHistoryRef.current?.() },
    ];
  };

  const buildMenu = () => {
    if (menu.area === 'price') return priceMenu();
    if (menu.area === 'time') return timeMenu();
    const D = drawRef.current;
    if (menu.drawingId && D) {
      const d = D.list().find((x) => x.id === menu.drawingId);
      if (d) {
        return [
          { header: d.name },
          { label: 'Clone', icon: 'clone', onClick: () => D.clone(d.id) },
          { label: 'Copy', icon: 'copy', shortcut: 'Ctrl + C', onClick: () => D.copy(d.id) },
          { divider: true },
          { label: d.hidden ? 'Show' : 'Hide', icon: d.hidden ? 'show' : 'hide', onClick: () => D.setHidden(d.id, !d.hidden) },
          { label: d.locked ? 'Unlock' : 'Lock', icon: d.locked ? 'unlock' : 'lock', onClick: () => D.setLocked(d.id, !d.locked) },
          { label: 'Remove', icon: 'trash', shortcut: 'Del', danger: true, onClick: () => D.remove(d.id) },
          { divider: true },
          { label: 'Settings…', icon: 'settings', onClick: () => D.select(d.id) },
        ];
      }
    }
    const price = menu.price;
    const nDraw = D?.count() || 0;
    const vline = D?.getVLine();
    return [
      { label: 'Reset chart view', icon: 'reset', shortcut: 'Alt + R', onClick: resetView },
      { divider: true },
      {
        label: `Copy price ${fmt(price)}`,
        icon: 'copy',
        disabled: price == null,
        onClick: () => navigator.clipboard?.writeText(fmt(price)).catch(() => {}),
      },
      { label: 'Paste', icon: 'paste', shortcut: 'Ctrl + V', disabled: !D?.canPaste(), onClick: () => D.paste({ time: menu.time, price: menu.price }) },
      { divider: true },
      { label: `Add alert on ${display} at ${fmt(price)}…`, icon: 'alert', shortcut: 'Alt + A', disabled: price == null, onClick: () => createAlert(price) },
      { divider: true },
      vline != null
        ? { label: 'Unlock vertical cursor line', icon: 'vline', onClick: () => D.setVLine(null) }
        : { label: 'Lock vertical cursor line by time', icon: 'vline', disabled: menu.time == null, onClick: () => D.setVLine(menu.time) },
      { divider: true },
      { label: 'Table view', icon: 'table', onClick: () => setDialog('table') },
      { label: 'Object tree', icon: 'tree', onClick: () => setDialog('tree') },
      {
        label: 'Chart template',
        icon: 'template',
        submenu: [
          { label: 'Save chart template…', icon: 'plus', onClick: () => setDialog('saveTemplate') },
          ...(templates.length ? [{ divider: true }, { header: 'Load template' }] : []),
          ...templates.map((t) => ({ label: t.name, onClick: () => applyTemplate(t) })),
          ...(templates.length ? [{ divider: true }, { label: 'Delete all templates', icon: 'trash', danger: true, onClick: () => setTemplates([]) }] : []),
        ],
      },
      { divider: true },
      ...(nDraw ? [{ label: `Remove ${nDraw} drawing${nDraw > 1 ? 's' : ''}`, icon: 'trash', onClick: () => D.removeAll() }] : []),
      ...(indicators.length
        ? [{ label: `Remove ${indicators.length} indicator${indicators.length > 1 ? 's' : ''}`, icon: 'trash', onClick: () => onIndicatorsReplace?.([]) }]
        : []),
      ...(nDraw || indicators.length ? [{ divider: true }] : []),
      { label: 'Settings…', icon: 'settings', onClick: () => setDialog('settings') },
    ];
  };

  // ---------- render ----------

  const bar = legend?.bar;
  const chg = bar && legend.prevClose != null ? bar.close - legend.prevClose : null;
  const chgPct = chg != null && legend.prevClose ? (chg / legend.prevClose) * 100 : null;
  const dir = chg == null ? '' : chg >= 0 ? 'up' : 'down';
  const title = info.description && info.description !== display ? info.description : display;

  const portal = (node, host) => (active && host ? createPortal(node, host) : null);

  return (
    <div className={`chart-wrap tvstyle ${multi ? 'pane' : ''} ${multi && active ? 'pane-active' : ''}`} ref={wrapRef} onMouseDownCapture={() => onActivate?.()}>
      {portal(
      <ChartToolbar
        symbolLabel={display}
        tf={tf}
        onTf={(t) => {
          setActiveRange(null);
          onTfChange?.(t);
        }}
        chartType={chartType}
        onChartType={setChartType}
        indicatorCount={indicators.length}
        onIndicators={onOpenIndicators}
        onAlert={() => createAlert(null)}
        onSettings={() => setDialog('settings')}
        onSnapshot={snapshot}
        onFullscreen={toggleFullscreen}
        onSymbolClick={() => document.querySelector('.toolbar .search input')?.focus()}
        compareCount={compares.length}
        onCompare={() => guard('compare symbols') && setDialog('compare')}
        replayOn={Boolean(replay)}
        onReplay={() => guard('bar replay') && toggleReplay()}
      />,
        hosts.top,
      )}
      <div className="chart-body">
        <DrawingLayer
          ref={drawRef}
          api={chartApi}
          symbol={symbol}
          tfSec={TF_SECONDS[tf]}
          fmt={fmt}
          onContextMenu={onContextMenu}
          active={active}
          toolbarHost={active ? hosts.left : null}
        >
          <div className="legend tv-legend">
            <div className="lg-line">
              <span className={`wl-dot m-${info.market || 'crypto'}`} />
              <span className="lg-title">{title}</span>
              <span className="lg-meta">
                · {TF_LABEL[tf]} · {exchangeLabel(symbol, info)}
              </span>
              {settings.showOHLC && bar && (
                <span className={`lg-ohlc ${dir}`}>
                  O<b>{fmt(bar.open)}</b> H<b>{fmt(bar.high)}</b> L<b>{fmt(bar.low)}</b> C<b>{fmt(bar.close)}</b>
                  {chg != null && (
                    <b>
                      {chg >= 0 ? '+' : ''}
                      {fmt(chg)} ({chg >= 0 ? '+' : ''}
                      {chgPct.toFixed(2)}%)
                    </b>
                  )}
                </span>
              )}
            </div>
            {settings.showVolume && bar && (
              <div className="lg-line lg-vol">
                Vol <b className={dir}>{Math.round(bar.volume || 0).toLocaleString()}</b>
              </div>
            )}
            {compares.map((c) => {
              const v = cmpValues[c.symbol.symbol];
              return (
                <div key={c.symbol.symbol} className={`lg-line lg-cmp ${c.hidden ? 'off' : ''}`}>
                  <span className="lg-cmp-dot" style={{ background: c.color }} />
                  <span className="lg-cmp-name">{c.symbol.display}</span>
                  <b style={{ color: c.color }}>{typeof v === 'number' ? v.toFixed(precisionFor(v)) : v ?? '…'}</b>
                  <span className="lg-cmp-btns">
                    <button title={c.hidden ? 'Show' : 'Hide'} onClick={() => toggleCompare(c.symbol.symbol)}>
                      <MenuIcon name={c.hidden ? 'show' : 'hide'} size={14} />
                    </button>
                    <button title="Remove" onClick={() => removeCompare(c.symbol.symbol)}>
                      <MenuIcon name="exit" size={14} />
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
          <IndicatorLegend
            instances={indicators}
            values={indValues}
            paneTops={paneTops}
            precision={precision}
            onChange={onIndicatorChange}
            onRemove={onIndicatorRemove}
          />
          {state.loading && (
            <div className="overlay">
              Loading…{symbol.startsWith('TD:') ? ' (Twelve Data free plan: 8 requests/minute, this can take a few seconds)' : ''}
            </div>
          )}
          {!state.loading && state.error?.startsWith('PAID_PLAN') && (
            <div className="paid-panel">
              <div className="paid-lock">🔒</div>
              <h3>{symbol.replace(/^TD:/, '')} needs a paid Twelve Data plan</h3>
              <p>
                Your free Twelve Data plan includes major forex pairs, US stocks, gold (XAU/USD) and silver (XAG/USD). This symbol
                starts with their Grow plan.
              </p>
              <div className="paid-alts">
                {FREE_ALTERNATIVES.filter((a) => a.symbol !== symbol).map((a) => (
                  <button key={a.symbol} onClick={() => onSuggest?.(a)}>
                    Open {a.display}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!state.loading && state.error && !state.error.startsWith('PAID_PLAN') && (
            <div className="overlay error">
              {state.error}
              {/limit|credits/i.test(state.error) ? ' — retrying in 20s' : ''}
            </div>
          )}
          {historyState && (
            <div className={`history-badge ${historyState}`}>
              {historyState === 'loading' ? 'Loading older data…' : 'Start of available data'}
            </div>
          )}
          <div ref={containerRef} className="chart" />
          {replay?.phase === 'select' && (
            <>
              <div className="rp-hint">Click or tap a bar to start the replay from there · ✕ or Esc to cancel</div>
              {replayHover != null && (
                <div className="rp-select" style={{ left: replayHover, right: chartRef.current?.priceScale('right', 0).width() || 60 }} />
              )}
            </>
          )}
          {replay && (
            <div className="rp-bar" onMouseDown={(e) => e.stopPropagation()}>
              <button title="Select bar" className={replay.phase === 'select' ? 'on' : ''} onClick={selectAgain}>
                <MenuIcon name="replay" size={16} /> <span className="rp-label">Select bar</span>
              </button>
              <span className="rp-sep" />
              <button title="Back one bar" disabled={replay.phase !== 'play'} onClick={() => stepReplay(-1)}>
                <MenuIcon name="back" size={16} />
              </button>
              <button
                title={replay.playing ? 'Pause (Shift+↓)' : 'Play (Shift+↓)'}
                disabled={replay.phase !== 'play' || replay.end}
                onClick={() => setReplay((rp) => ({ ...rp, playing: !rp.playing }))}
              >
                <MenuIcon name={replay.playing ? 'pause' : 'play'} size={16} />
              </button>
              <button title="Forward one bar (Shift+→)" disabled={replay.phase !== 'play' || replay.end} onClick={() => stepReplay(1)}>
                <MenuIcon name="step" size={16} />
              </button>
              <select title="Speed" value={replay.speed} onChange={(e) => setReplay((rp) => ({ ...rp, speed: Number(e.target.value) }))}>
                {[0.5, 1, 3, 10].map((v) => (
                  <option key={v} value={v}>
                    {v}x
                  </option>
                ))}
              </select>
              <span className="rp-sep" />
              {replay.phase === 'play' && fullRef.current && (
                <span className="rp-pos">
                  {new Date((fullRef.current[replay.index].time - LOCAL_OFFSET) * 1000).toLocaleString(undefined, { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
              <button title="Jump to real-time" onClick={exitReplay}>
                <span className="rp-label">Jump to real-time</span>
                <span className="rp-short">Live</span>
              </button>
              <button title="Exit replay" className="rp-x" onClick={exitReplay}>
                <MenuIcon name="exit" size={14} />
              </button>
            </div>
          )}
          {countdown && (
            <div className="countdown" style={{ top: countdown.top, width: countdown.width, background: countdown.up ? settings.upColor : settings.downColor }}>
              {countdown.text}
            </div>
          )}
          {menu && <ContextMenu x={menu.x} y={menu.y} items={buildMenu()} onClose={() => setMenu(null)} />}
        </DrawingLayer>
      </div>
      {portal(<ChartBottomBar activeRange={activeRange} onRange={onRange} />, hosts.bottom)}

      {dialog === 'settings' && <SettingsDialog settings={settings} onApply={setSettings} onClose={() => setDialog(null)} />}
      {dialog === 'table' && <TableViewDialog title={`${display} · ${TF_LABEL[tf]}`} bars={dataRef.current} fmt={fmt} onClose={() => setDialog(null)} />}
      {dialog === 'tree' && (
        <ObjectTreeDialog
          drawingsApi={drawRef.current}
          indicators={indicators}
          onIndicatorChange={onIndicatorChange}
          onIndicatorRemove={onIndicatorRemove}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'compare' && (
        <Modal title="Compare symbol" onClose={() => setDialog(null)} width={620} className="cmp-dialog">
          <SymbolSearch market="all" onSelect={addCompare} />
          <div className="cmp-list">
            {compares.length === 0 && <div className="cmp-empty">Search for a symbol to draw it on this chart. Prices switch to % change so you can compare them.</div>}
            {compares.map((c) => (
              <div key={c.symbol.symbol} className="cmp-row">
                <span className="lg-cmp-dot" style={{ background: c.color }} />
                <b>{c.symbol.display}</b>
                <span className="cmp-desc">{c.symbol.description}</span>
                <button className="md-btn ghost" onClick={() => removeCompare(c.symbol.symbol)}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {dialog === 'saveTemplate' && <SaveTemplateDialog onSave={saveTemplate} onClose={() => setDialog(null)} />}
    </div>
  );
}
