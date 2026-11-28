import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PriceChart from './components/PriceChart.jsx';
import SymbolSearch from './components/SymbolSearch.jsx';
import Watchlist from './components/Watchlist.jsx';
import Hotlists from './components/Hotlists.jsx';
import IndicatorDialog from './indicators/IndicatorDialog.jsx';
import { INDICATORS, OVERLAY_COLORS, defaultParams } from './indicators/definitions.js';
import useAlerts from './alerts/useAlerts.js';
import { AlertDialog, AlertsPanel, Toasts } from './alerts/AlertsUI.jsx';
import { api, socket, MARKETS } from './api.js';
import { AccountButton } from './auth/AccountUI.jsx';
import { guard } from './auth/session.js';
import LayoutMenu from './layouts/LayoutMenu.jsx';
import GridMenu from './layouts/GridMenu.jsx';
import InstallApp from './components/InstallApp.jsx';
import { MobileHeader, SymbolSheet, MobileMenu, DrawSheet, DrawFab } from './components/MobileUI.jsx';
import { CHARTS_KEY } from './layouts/layouts.js';
import { GRIDS, MAX_CHARTS, DEFAULT_SYNC, gridStyle, cellStyle, createBus } from './layouts/grid.js';

// older single-chart keys (read once to migrate into chartdesk:charts)
const IND_KEY = 'chartdesk:indicators';
const TF_KEY = 'chartdesk:timeframe';
const SYMBOL_KEY = 'chartdesk:symbol';
const WL_KEY = 'chartdesk:watchlist';
const PANEL_KEY = 'chartdesk:right-panel';

const DEFAULT_WATCHLIST = [
  { symbol: 'BINANCE:BTCUSDT', display: 'BTC/USDT', description: 'Bitcoin / Tether', market: 'crypto' },
  { symbol: 'BINANCE:ETHUSDT', display: 'ETH/USDT', description: 'Ethereum / Tether', market: 'crypto' },
  { symbol: 'BINANCE:SOLUSDT', display: 'SOL/USDT', description: 'Solana / Tether', market: 'crypto' },
  { symbol: 'BINANCE:BNBUSDT', display: 'BNB/USDT', description: 'BNB / Tether', market: 'crypto' },
  { symbol: 'BINANCE:XRPUSDT', display: 'XRP/USDT', description: 'XRP / Tether', market: 'crypto' },
  { symbol: 'TD:EUR/USD', display: 'EUR/USD', description: 'Euro / US Dollar', market: 'forex' },
  { symbol: 'TD:XAU/USD', display: 'XAU/USD', description: 'Gold Spot / US Dollar', market: 'commodities' },
  { symbol: 'NSE:RELIANCE', display: 'RELIANCE', description: 'Reliance Industries', market: 'india' },
  { symbol: 'NSE:NIFTY 50', display: 'NIFTY 50', description: 'Nifty 50 Index', market: 'india' },
];

const TIMEFRAME_IDS = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'];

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

const validSymbol = (s) => s && typeof s.symbol === 'string' && s.symbol.includes(':');
const cleanIndicators = (list) => (Array.isArray(list) ? list.filter((i) => i && INDICATORS[i.type]) : []);
const symbolOnly = ({ symbol, display, description, market, exchange }) => ({ symbol, display, description, market, ...(exchange ? { exchange } : {}) });

/** true on phone-sized screens (the layout switches to one chart + bottom navigation) */
function useIsMobile(width = 768) {
  // phones in portrait, and phones turned sideways (short screen + touch)
  const query = `(max-width: ${width}px), (max-height: 500px) and (pointer: coarse)`;
  const [m, setM] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return m;
}

function loadWatchlist() {
  const list = loadJson(WL_KEY, DEFAULT_WATCHLIST);
  return Array.isArray(list) ? list.filter(validSymbol) : DEFAULT_WATCHLIST;
}

/** Add charts until there are `count`, using watchlist symbols that aren't on screen yet */
function fillPanes(panes, count, candidates) {
  const out = [...panes];
  const used = new Set(out.slice(0, count).map((p) => p.symbol.symbol));
  const pool = [...candidates, ...MARKETS.slice(1).map((m) => m.default)];
  while (out.length < count) {
    const next = pool.find((c) => !used.has(c.symbol)) || out[0]?.symbol || MARKETS[1].default;
    used.add(next.symbol);
    out.push({ symbol: symbolOnly(next), tf: out[0]?.tf || '1h', indicators: [] });
  }
  return out;
}

/** The multi-chart state: grid, which chart is selected, sync options and each chart's symbol/timeframe/indicators */
export function loadCharts() {
  const c = loadJson(CHARTS_KEY, null);
  let panes;
  if (c && Array.isArray(c.panes) && c.panes.length) {
    panes = c.panes
      .filter((p) => p && validSymbol(p.symbol))
      .slice(0, MAX_CHARTS)
      .map((p) => ({
        symbol: symbolOnly(p.symbol),
        tf: TIMEFRAME_IDS.includes(p.tf) ? p.tf : '1h',
        indicators: cleanIndicators(p.indicators),
        compare: Array.isArray(p.compare) ? p.compare.filter((c) => c && validSymbol(c.symbol)).slice(0, 8) : [],
      }));
  }
  if (!panes?.length) {
    // first run after the update: take the single chart's saved symbol/timeframe/indicators
    const sym = loadJson(SYMBOL_KEY, null);
    const tf = loadJson(TF_KEY, '1h');
    panes = [{ symbol: symbolOnly(validSymbol(sym) ? sym : MARKETS[1].default), tf: TIMEFRAME_IDS.includes(tf) ? tf : '1h', indicators: cleanIndicators(loadJson(IND_KEY, [])) }];
  }
  const grid = GRIDS[c?.grid] ? String(c.grid) : '1';
  const count = GRIDS[grid].count;
  panes = fillPanes(panes, count, loadWatchlist());
  const active = Number.isInteger(c?.active) && c.active >= 0 && c.active < count ? c.active : 0;
  return { grid, active, sync: { ...DEFAULT_SYNC, ...(c?.sync || {}) }, panes };
}

export default function App() {
  const [charts, setCharts] = useState(loadCharts);
  const [chartEpoch, setChartEpoch] = useState(0); // bumped when a saved layout is opened, to re-mount the charts
  const isMobile = useIsMobile();
  const [mobileView, setMobileView] = useState('chart'); // phones: chart | watchlist | hotlists | alerts | menu
  const [mobileSheet, setMobileSheet] = useState(null); // phones: 'search' | 'draw'
  const [fullChart, setFullChart] = useState(false); // phones: chart only, no header / bottom bar
  const count = GRIDS[charts.grid].count;
  const active = Math.min(charts.active, count - 1);
  const pane = charts.panes[active];
  const selected = pane.symbol;
  const indicators = pane.indicators;
  // phones show only the selected chart (the saved grid is kept for bigger screens)
  const multi = count > 1 && !isMobile;

  const [marketId, setMarketId] = useState(() => (MARKETS.some((m) => m.id === selected.market && m.id !== 'all') ? selected.market : 'crypto'));
  const [providers, setProviders] = useState([]);
  const [quote, setQuote] = useState(null);
  const prices = useRef({}); // last price of every chart
  const activeRef = useRef(active);
  activeRef.current = active;
  const [showIndicators, setShowIndicators] = useState(false);
  const [watchlist, setWatchlist] = useState(loadWatchlist);
  // right-hand panel, like TradingView's right toolbar: 'watchlist' | 'alerts' | null
  const [panel, setPanel] = useState(() => {
    const p = loadJson(PANEL_KEY, 'watchlist');
    return ['watchlist', 'alerts', 'hotlists', null].includes(p) ? p : 'watchlist';
  });
  const { alerts, add: addAlert, update: updateAlert, remove: removeAlert, toasts, dismissToast } = useAlerts();
  const [alertDraft, setAlertDraft] = useState(null);
  const bus = useMemo(createBus, []);
  // the active chart renders its toolbars into these (top: chart toolbar, left: drawing tools, bottom: date ranges)
  const [hosts, setHosts] = useState({});
  const hostRef = (k) => (el) => el && setHosts((h) => (h[k] === el ? h : { ...h, [k]: el }));

  const loadStatus = useCallback(() => {
    api.status().then((d) => setProviders(d.providers)).catch(() => setProviders([]));
  }, []);

  // ---------- chart state helpers ----------

  /** Set the symbol of chart `idx` (all charts when "Sync symbol" is on) */
  const setPaneSymbol = useCallback((idx, sym) => {
    setCharts((c) => {
      const n = GRIDS[c.grid].count;
      return { ...c, panes: c.panes.map((p, i) => (i === idx || (c.sync.symbol && i < n) ? { ...p, symbol: symbolOnly(sym) } : p)) };
    });
  }, []);

  /** Set the timeframe of chart `idx` (all charts when "Sync interval" is on) */
  const setPaneTf = useCallback((idx, tf) => {
    setCharts((c) => {
      const n = GRIDS[c.grid].count;
      return { ...c, panes: c.panes.map((p, i) => (i === idx || (c.sync.interval && i < n) ? { ...p, tf } : p)) };
    });
  }, []);

  const setPaneIndicators = useCallback((idx, next) => {
    setCharts((c) => ({
      ...c,
      panes: c.panes.map((p, i) => (i === idx ? { ...p, indicators: typeof next === 'function' ? next(p.indicators) : next } : p)),
    }));
  }, []);

  const setSelected = useCallback((sym) => setPaneSymbol(activeRef.current, sym), [setPaneSymbol]);

  const activate = useCallback((idx) => {
    if (idx === activeRef.current) return;
    setCharts((c) => ({ ...c, active: idx }));
  }, []);

  // When the selected chart changes: show its price and switch the market tab to its market
  useEffect(() => {
    setQuote(prices.current[active] || null);
    const m = charts.panes[active].symbol.market;
    setMarketId((cur) => (cur === 'all' || !MARKETS.some((x) => x.id === m) ? cur : m));
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const changeGrid = useCallback(
    (grid) => {
      setCharts((c) => {
        const n = GRIDS[grid].count;
        return { ...c, grid, active: Math.min(c.active, n - 1), panes: fillPanes(c.panes, n, watchlist) };
      });
    },
    [watchlist],
  );

  const changeSync = useCallback((key, on) => {
    setCharts((c) => {
      const n = GRIDS[c.grid].count;
      const src = c.panes[Math.min(c.active, n - 1)];
      let panes = c.panes;
      // turning a sync on copies the selected chart's symbol / timeframe to the others
      if (on && key === 'symbol') panes = panes.map((p, i) => (i < n ? { ...p, symbol: src.symbol } : p));
      if (on && key === 'interval') panes = panes.map((p, i) => (i < n ? { ...p, tf: src.tf } : p));
      return { ...c, panes, sync: { ...c.sync, [key]: on } };
    });
  }, []);

  // Re-check providers whenever the backend (re)connects, so starting it later needs no F5
  useEffect(() => {
    socket.on('connect', loadStatus);
    socket.on('disconnect', loadStatus);
    return () => {
      socket.off('connect', loadStatus);
      socket.off('disconnect', loadStatus);
    };
  }, [loadStatus]);

  useEffect(() => {
    loadStatus();
    // Back from the Zerodha login page
    const params = new URLSearchParams(window.location.search);
    if (params.has('kite')) {
      if (params.get('kite') === 'connected') {
        setMarketId('india');
        setSelected(MARKETS.find((m) => m.id === 'india').default);
      }
      window.history.replaceState({}, '', '/');
    }
  }, [loadStatus, setSelected]);

  useEffect(() => saveJson(CHARTS_KEY, charts), [charts]);
  useEffect(() => saveJson(WL_KEY, watchlist), [watchlist]);
  useEffect(() => saveJson(PANEL_KEY, panel), [panel]);

  // Open a saved layout: its state is already written to storage; reload it and re-mount the charts
  const applyLayout = useCallback(() => {
    const c = loadCharts();
    prices.current = {};
    setQuote(null);
    setCharts(c);
    const m = c.panes[c.active].symbol.market;
    setMarketId((cur) => (cur === 'all' || !MARKETS.some((x) => x.id === m) ? cur : m));
    setChartEpoch((n) => n + 1);
  }, []);

  const providerReady = useCallback((p) => Boolean(p?.enabled && (p.id !== 'KITE' || p.loggedIn)), []);

  const isReady = useCallback(
    (mId) => {
      if (mId === 'all') return providers.some(providerReady);
      const m = MARKETS.find((x) => x.id === mId);
      return providerReady(m && providers.find((x) => x.id === m.provider));
    },
    [providers, providerReady],
  );

  const marketOf = (sym) => MARKETS.find((m) => m.id === sym.market) || MARKETS.find((m) => m.id === marketId) || MARKETS[1];
  const chartMarket = marketOf(selected);
  const searchReady = isReady(marketId);

  const switchMarket = (mId) => {
    if (mId === marketId || !guard('symbol selection')) return;
    setMarketId(mId);
    if (mId !== 'all') {
      setSelected(MARKETS.find((m) => m.id === mId).default);
      setQuote(null);
    }
  };

  const showSymbol = useCallback(
    (r) => {
      setSelected({ symbol: r.symbol, display: r.display, description: r.description, market: r.market, exchange: r.exchange });
      setQuote(null);
    },
    [setSelected],
  );

  const openSymbol = useCallback(
    (item) => {
      setMarketId((m) => (m === 'all' ? 'all' : item.market));
      showSymbol(item);
      setMobileView('chart');
    },
    [showSymbol],
  );

  const inWatchlist = watchlist.some((w) => w.symbol === selected.symbol);
  const toggleStar = () =>
    guard('the watchlist') &&
    setWatchlist((list) =>
      inWatchlist
        ? list.filter((w) => w.symbol !== selected.symbol)
        : [...list, { symbol: selected.symbol, display: selected.display, description: selected.description, market: chartMarket.id }],
    );

  // phones: swipe the header (or tap ‹ ›) to go through the watchlist
  const stepWatchlist = (dir) => {
    if (!watchlist.length || !guard('symbol selection')) return;
    const n = watchlist.length;
    const i = watchlist.findIndex((w) => w.symbol === selected.symbol);
    const next = i < 0 ? watchlist[dir > 0 ? 0 : n - 1] : watchlist[(i + dir + n) % n];
    openSymbol(next);
  };

  const onPaneprice = (idx) => (q) => {
    prices.current[idx] = q;
    if (idx === activeRef.current) setQuote(q);
  };

  // Indicators are added to the selected chart
  const addIndicator = useCallback(
    (type) => {
      setPaneIndicators(activeRef.current, (list) => {
        const def = INDICATORS[type];
        const colors = {};
        // give repeated overlays (e.g. EMA 20 + EMA 50) different colours
        if (def.overlay && def.outputs.length === 1) {
          const used = list.filter((i) => INDICATORS[i.type].overlay).length;
          colors[def.outputs[0].key] = OVERLAY_COLORS[used % OVERLAY_COLORS.length];
        }
        return [...list, { id: `${type}-${Date.now().toString(36)}`, type, params: defaultParams(type), colors, hidden: false }];
      });
    },
    [setPaneIndicators],
  );
  const closeIndicators = useCallback(() => setShowIndicators(false), []);
  const openIndicators = useCallback(() => guard('indicators') && setShowIndicators(true), []);

  const createAlert = useCallback((draft) => guard('alerts') && setAlertDraft(draft), []);
  const saveAlert = (a) => {
    if (alertDraft?.id) updateAlert(alertDraft.id, { ...a, active: true });
    else addAlert(a);
  };

  const openAlertSymbol = (a) => {
    const w = watchlist.find((x) => x.symbol === a.symbol);
    const prefix = a.symbol.split(':')[0];
    const market = w?.market || (prefix === 'BINANCE' ? 'crypto' : ['NSE', 'BSE', 'MCX'].includes(prefix) ? 'india' : selected.market || 'forex');
    openSymbol({ symbol: a.symbol, display: a.display, description: w?.description || a.display, market });
  };

  const renderPane = (p, i) => {
    const m = marketOf(p.symbol);
    const provider = providers.find((x) => x.id === m.provider);
    const isActive = i === active;
    if (!isReady(m.id)) {
      return (
        <div key={`${i}:${p.symbol.symbol}#${chartEpoch}`} className={`setup ${multi ? 'pane' : ''} ${multi && isActive ? 'pane-active' : ''}`} style={cellStyle(charts.grid, i)} onMouseDown={() => activate(i)}>
          <h2>{provider?.name || m.label} is not connected</h2>
          <p>{provider?.note || 'Backend not reachable — start it with `npm run dev` in /backend.'}</p>
          {provider?.id === 'KITE' && provider.enabled && !provider.loggedIn && (
            <a className="btn" href={provider.loginUrl}>
              Login with Zerodha
            </a>
          )}
          {provider && !provider.enabled && <p className="hint">After editing backend/.env, restart the backend.</p>}
        </div>
      );
    }
    return (
      <div key={`${i}:${p.symbol.symbol}#${chartEpoch}`} className={`mc-cell ${multi && isActive ? 'active' : ''}`} style={cellStyle(charts.grid, i)}>
        <PriceChart
          symbol={p.symbol.symbol}
          info={p.symbol}
          tf={p.tf}
          onTfChange={(t) => setPaneTf(i, t)}
          onPrice={onPaneprice(i)}
          indicators={p.indicators}
          onIndicatorChange={(inst) => setPaneIndicators(i, (list) => list.map((x) => (x.id === inst.id ? inst : x)))}
          onIndicatorRemove={(id) => setPaneIndicators(i, (list) => list.filter((x) => x.id !== id))}
          onIndicatorsReplace={(list) => setPaneIndicators(i, list)}
          compares={p.compare || []}
          onComparesChange={(list) => setCharts((c) => ({ ...c, panes: c.panes.map((x, k) => (k === i ? { ...x, compare: list } : x)) }))}
          onOpenIndicators={openIndicators}
          onSuggest={openSymbol}
          alerts={alerts.filter((a) => a.symbol === p.symbol.symbol)}
          onCreateAlert={createAlert}
          paneIndex={i}
          active={isActive}
          multi={multi}
          onActivate={() => activate(i)}
          hosts={hosts}
          bus={bus}
          sync={charts.sync}
        />
      </div>
    );
  };

  return (
    <div className={`app ${isMobile ? 'mobile' : ''} ${isMobile && fullChart ? 'chart-full' : ''}`}>
      <header className="topbar">
        <div className="brand">
          Sanathya<span className="brand-2"> Trading</span>
        </div>
        <nav className="tabs">
          {MARKETS.map((m) => (
            <button key={m.id} className={m.id === marketId ? 'active' : ''} onClick={() => switchMarket(m.id)}>
              {m.label}
            </button>
          ))}
        </nav>
        <div className="providers">
          {providers.map((p) => (
            <span key={p.id} className={`chip ${providerReady(p) ? 'ok' : 'off'}`} title={p.note}>
              {p.name}
            </span>
          ))}
        </div>
        <InstallApp />
        <LayoutMenu selected={selected} onApply={applyLayout} />
        <AccountButton />
      </header>

      <div className="toolbar">
        <SymbolSearch market={marketId} disabled={!searchReady} onSelect={showSymbol} />
        <div className="symbol-info">
          <button className={`star ${inWatchlist ? 'on' : ''}`} title={inWatchlist ? 'Remove from watchlist' : 'Add to watchlist'} onClick={toggleStar}>
            {inWatchlist ? '★' : '☆'}
          </button>
          <span className="sym">{selected.display}</span>
          <span className="desc">{selected.description}</span>
          {quote && (
            <span className={quote.change >= 0 ? 'up' : 'down'}>
              {quote.price.toFixed(quote.precision)} ({quote.change >= 0 ? '+' : ''}
              {quote.changePct.toFixed(2)}%)
            </span>
          )}
        </div>
        <GridMenu grid={charts.grid} sync={charts.sync} onGrid={(g) => guard('multi-chart layouts') && changeGrid(g)} onSync={(k, on) => guard('multi-chart layouts') && changeSync(k, on)} />
      </div>

      {isMobile && !fullChart && (
        <MobileHeader
          selected={selected}
          quote={quote}
          inWatchlist={inWatchlist}
          onStar={toggleStar}
          onSearch={() => guard('symbol search') && setMobileSheet('search')}
          onPrev={() => stepWatchlist(-1)}
          onNext={() => stepWatchlist(1)}
          full={fullChart}
          onFull={() => {
            setMobileView('chart');
            setFullChart(true);
          }}
        />
      )}
      {isMobile && mobileSheet === 'search' && (
        <SymbolSheet marketId={marketId} setMarketId={setMarketId} onSelect={showSymbol} onClose={() => setMobileSheet(null)} />
      )}
      {isMobile && mobileSheet === 'draw' && <DrawSheet onClose={() => setMobileSheet(null)} />}

      <div className="body">
        <main className="main mc">
          {isMobile && mobileView === 'chart' && <DrawFab onOpen={() => setMobileSheet('draw')} />}
          {isMobile && fullChart && (
            <button className="mfull-exit" onClick={() => setFullChart(false)} aria-label="Exit full screen">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
              </svg>
            </button>
          )}
          <div className="mc-top" ref={hostRef('top')} />
          <div className="mc-mid">
            <div className="mc-left" ref={hostRef('left')} />
            <div className={`mc-grid ${multi ? 'multi' : ''}`} style={gridStyle(isMobile ? '1' : charts.grid)}>
              {isMobile ? renderPane(charts.panes[active], active) : charts.panes.slice(0, count).map(renderPane)}
            </div>
          </div>
          <div className="mc-bottom" ref={hostRef('bottom')} />
        </main>

        {isMobile && mobileView === 'menu' && (
          <aside className="watchlist mmenu-wrap">
            <MobileMenu providers={providers} providerReady={providerReady} onIndicators={openIndicators} onClose={() => setMobileView('chart')} />
          </aside>
        )}
        {(isMobile ? mobileView === 'watchlist' : panel === 'watchlist') && (
          <Watchlist items={watchlist} setItems={setWatchlist} isReady={isReady} activeSymbol={selected.symbol} onOpen={openSymbol} />
        )}
        {(isMobile ? mobileView === 'hotlists' : panel === 'hotlists') && (
          <Hotlists
            activeSymbol={selected.symbol}
            watchlist={watchlist}
            onOpen={openSymbol}
            onAddToWatchlist={(r) =>
              setWatchlist((list) => (list.some((w) => w.symbol === r.symbol) ? list : [...list, { symbol: r.symbol, display: r.display, description: r.description, market: 'crypto' }]))
            }
          />
        )}
        {(isMobile ? mobileView === 'alerts' : panel === 'alerts') && (
          <AlertsPanel
            alerts={alerts}
            onCreate={() => quote && createAlert({ symbol: selected.symbol, display: selected.display, price: Number(quote.price.toFixed(quote.precision)) })}
            onEdit={(a) => setAlertDraft(a)}
            onToggle={(a) => updateAlert(a.id, { active: !a.active })}
            onRemove={removeAlert}
            onOpen={(a) => {
              openAlertSymbol(a);
              setMobileView('chart');
            }}
          />
        )}

        <div className="right-strip">
          <button className={panel === 'watchlist' ? 'active' : ''} title="Watchlist" onClick={() => setPanel((p) => (p === 'watchlist' ? null : 'watchlist'))}>
            <svg width="22" height="22" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d="M5 7h18M5 14h18M5 21h12" />
            </svg>
          </button>
          <button className={panel === 'hotlists' ? 'active' : ''} title="Hotlists (top gainers, losers, most active)" onClick={() => setPanel((p) => (p === 'hotlists' ? null : 'hotlists'))}>
            <svg width="22" height="22" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 4c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 1.5-5 3-6.5.3 2 1.2 3.2 2.5 3.5C13 10 12.5 7 14 4z" />
            </svg>
          </button>
          <button className={panel === 'alerts' ? 'active' : ''} title="Alerts" onClick={() => guard('alerts') && setPanel((p) => (p === 'alerts' ? null : 'alerts'))}>
            <svg width="22" height="22" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 5a6 6 0 0 1 6 6v4.5l2 3.5H6l2-3.5V11a6 6 0 0 1 6-6zM11.5 22a2.5 2.5 0 0 0 5 0" />
            </svg>
            {alerts.some((a) => a.active) && <span className="rs-badge">{alerts.filter((a) => a.active).length}</span>}
          </button>
        </div>
      </div>

      {isMobile && !fullChart && (
        <nav className="mnav">
          {[
            ['chart', 'Chart', 'M4 20V9M9 20V4M14 20v-8M19 20V7'],
            ['watchlist', 'Watchlist', 'M4 6h16M4 12h16M4 18h10'],
            ['hotlists', 'Hotlists', 'M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 1.5-5 3-6.5.3 2 1.2 3.2 2.5 3.5C11 9 10.5 6 12 3z'],
            ['alerts', 'Alerts', 'M12 4a5 5 0 0 1 5 5v4l2 3H5l2-3V9a5 5 0 0 1 5-5zM10 19a2 2 0 0 0 4 0'],
          ].map(([id, label, d]) => (
            <button
              key={id}
              className={mobileView === id ? 'active' : ''}
              onClick={() => (id === 'alerts' && !guard('alerts') ? null : setMobileView(id))}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d={d} />
              </svg>
              <span>{label}</span>
              {id === 'alerts' && alerts.some((a) => a.active) && <i className="mnav-badge">{alerts.filter((a) => a.active).length}</i>}
            </button>
          ))}
          <button className={mobileView === 'menu' ? 'active' : ''} onClick={() => setMobileView('menu')}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <circle cx="5" cy="12" r="1.4" />
              <circle cx="12" cy="12" r="1.4" />
              <circle cx="19" cy="12" r="1.4" />
            </svg>
            <span>Menu</span>
          </button>
        </nav>
      )}

      {showIndicators && <IndicatorDialog onAdd={addIndicator} onClose={closeIndicators} activeCount={indicators.length} />}
      {alertDraft && <AlertDialog draft={alertDraft} onSave={saveAlert} onClose={() => setAlertDraft(null)} />}
      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
