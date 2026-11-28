import { useCallback, useEffect, useState } from 'react';
import { api, precisionFor } from '../api.js';
import { guard } from '../auth/session.js';

const TABS = [
  ['gainers', 'Gainers'],
  ['losers', 'Losers'],
  ['active', 'Most active'],
];

const money = (v) => (v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : `${Math.round(v / 1e3)}K`);

/**
 * Right-panel market overview (TradingView "Hotlists"): top 24h gainers, losers and most traded.
 * Crypto comes free from Binance; other markets need a paid data plan.
 */
export default function Hotlists({ activeSymbol, watchlist, onOpen, onAddToWatchlist }) {
  const [tab, setTab] = useState('gainers');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    api
      .hotlists('crypto')
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((err) => setError(err.status === 0 || /fetch/i.test(err.message) ? 'Cannot reach the backend.' : err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const rows = data?.[tab] || [];
  const inWl = new Set(watchlist.map((w) => w.symbol));

  return (
    <aside className="watchlist hotlists">
      <div className="wl-head">
        <span className="wl-title">Hotlists</span>
        <span className="hl-src" title="24-hour change, USDT pairs on Binance">Crypto · 24h</span>
        <button className="wl-add" title="Refresh" onClick={load}>
          <svg width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M14.5 9a5.5 5.5 0 1 1-1.6-3.9M13 2.5v3h-3" />
          </svg>
        </button>
      </div>
      <div className="hl-tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="wl-cols hl-cols">
        <span>Symbol</span>
        <span>Last</span>
        <span>{tab === 'active' ? 'Vol (USDT)' : 'Chg%'}</span>
      </div>
      <div className="wl-list">
        {error && <div className="wl-empty">{error}</div>}
        {!error && !data && loading && <div className="wl-empty">Loading…</div>}
        {rows.map((r, i) => {
          const dir = r.changePct >= 0 ? 'up' : 'down';
          return (
            <div
              key={r.symbol}
              className={`wl-row hl-row ${r.symbol === activeSymbol ? 'active' : ''}`}
              onClick={() => guard('symbol selection') && onOpen(r)}
              title={`${r.description} · 24h volume ${money(r.volume)} USDT`}
            >
              <span className="wl-sym">
                <span className="hl-rank">{i + 1}</span>
                {r.base}
              </span>
              <span className="wl-num">{r.last.toFixed(precisionFor(r.last))}</span>
              <span className={`wl-num ${tab === 'active' ? '' : dir}`}>
                {tab === 'active' ? money(r.volume) : `${r.changePct >= 0 ? '+' : ''}${r.changePct.toFixed(2)}%`}
              </span>
              {!inWl.has(r.symbol) && (
                <button
                  className="hl-add"
                  title="Add to watchlist"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (guard('the watchlist')) onAddToWatchlist(r);
                  }}
                >
                  +
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className="hl-foot">
        Forex, stocks and commodities hotlists need a paid Twelve Data plan.
        {data?.updatedAt && <span> Updated {new Date(data.updatedAt).toLocaleTimeString()}.</span>}
      </div>
    </aside>
  );
}
