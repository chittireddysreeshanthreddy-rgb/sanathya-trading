import { useEffect, useRef, useState } from 'react';
import SymbolSearch from './SymbolSearch.jsx';
import { api, subscribeCandles, precisionFor, MARKETS } from '../api.js';
import { guard } from '../auth/session.js';

// All rows stream through the backend. Twelve Data symbols are polled by the backend in rotation,
// inside the free plan's 8 requests/minute budget.

function WatchRow({ item, ready, active, onOpen, onRemove, dragProps }) {
  const [q, setQ] = useState({ price: null, prevClose: null, error: '' });
  const [flash, setFlash] = useState('');
  const lastPrice = useRef(null);

  useEffect(() => {
    if (!ready) return undefined;
    let cancelled = false;

    const setPrice = (price) => {
      if (lastPrice.current != null && price !== lastPrice.current) {
        setFlash(price > lastPrice.current ? 'flash-up' : 'flash-down');
        setTimeout(() => setFlash(''), 450);
      }
      lastPrice.current = price;
      setQ((s) => ({ ...s, price, error: '' }));
    };

    const load = () =>
      api
        .candles(item.symbol, '1d', 2)
        .then(({ candles }) => {
          if (cancelled || !candles.length) return;
          const last = candles[candles.length - 1];
          const prev = candles.length > 1 ? candles[candles.length - 2].close : last.open;
          setQ((s) => ({ ...s, prevClose: prev }));
          setPrice(last.close);
        })
        .catch((err) => !cancelled && setQ((s) => ({ ...s, error: err.message })));

    load();
    const unsubscribe = subscribeCandles(item.symbol, '1d', (c) => !cancelled && setPrice(c.close));
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [item.symbol, ready]);

  const has = ready && q.price != null;
  const chg = has && q.prevClose != null ? q.price - q.prevClose : null;
  const pct = chg != null && q.prevClose ? (chg / q.prevClose) * 100 : null;
  const dir = chg == null ? '' : chg >= 0 ? 'up' : 'down';
  const prec = has ? precisionFor(q.price) : 2;
  const paid = q.error.startsWith('PAID_PLAN');
  const title = !ready
    ? `${MARKETS.find((m) => m.id === item.market)?.label || 'Provider'} not connected`
    : paid
      ? 'Needs a paid Twelve Data plan'
      : q.error || item.description;

  return (
    <div className={`wl-row ${active ? 'active' : ''} ${!ready || q.error ? 'muted' : ''}`} title={title} onClick={() => guard('the watchlist') && onOpen(item)} {...dragProps}>
      <span className="wl-sym">
        <span className={`wl-dot m-${item.market}`} />
        {item.display}
      </span>
      <span className={`wl-num ${flash}`}>{paid ? <span className="mk paid">Paid</span> : has ? q.price.toFixed(prec) : '—'}</span>
      <span className={`wl-num ${dir}`}>{chg != null ? `${chg >= 0 ? '+' : ''}${chg.toFixed(prec)}` : ''}</span>
      <span className={`wl-num ${dir}`}>{pct != null ? `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` : ''}</span>
      <button
        className="wl-remove"
        title="Remove from watchlist"
        onClick={(e) => {
          e.stopPropagation();
          if (guard('the watchlist')) onRemove(item.symbol);
        }}
      >
        ✕
      </button>
    </div>
  );
}

export default function Watchlist({ items, setItems, isReady, activeSymbol, onOpen }) {
  const [adding, setAdding] = useState(false);
  const readyMarkets = MARKETS.filter((m) => isReady(m.id));
  const [addMarket, setAddMarket] = useState(readyMarkets[0]?.id || 'crypto');
  const [dragIdx, setDragIdx] = useState(null);
  const [overIdx, setOverIdx] = useState(null);

  useEffect(() => {
    if (!isReady(addMarket) && readyMarkets[0]) setAddMarket(readyMarkets[0].id);
  }, [addMarket, isReady, readyMarkets]);

  const add = (r) => {
    setItems((list) => (list.some((i) => i.symbol === r.symbol) ? list : [...list, { symbol: r.symbol, display: r.display, description: r.description, market: r.market }]));
  };
  const remove = (symbol) => setItems((list) => list.filter((i) => i.symbol !== symbol));

  const drop = (to) => {
    if (dragIdx == null || dragIdx === to) return;
    setItems((list) => {
      const next = [...list];
      const [moved] = next.splice(dragIdx, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  return (
    <aside className="watchlist">
      <div className="wl-head">
        <span className="wl-title">Watchlist</span>
        <button className={`wl-add ${adding ? 'on' : ''}`} title="Add symbol" onClick={() => guard('the watchlist') && setAdding((a) => !a)}>
          {adding ? '✕' : '+'}
        </button>
      </div>

      {adding && (
        <div className="wl-adder">
          <div className="wl-markets">
            {readyMarkets.map((m) => (
              <button key={m.id} className={addMarket === m.id ? 'active' : ''} onClick={() => setAddMarket(m.id)}>
                {m.label}
              </button>
            ))}
          </div>
          <SymbolSearch key={addMarket} market={addMarket} disabled={!isReady(addMarket)} onSelect={add} />
        </div>
      )}

      <div className="wl-cols">
        <span>Symbol</span>
        <span>Last</span>
        <span>Chg</span>
        <span>Chg%</span>
      </div>

      <div className="wl-list">
        {items.map((item, idx) => (
          <WatchRow
            key={item.symbol}
            item={item}
            ready={isReady(item.market)}
            active={item.symbol === activeSymbol}
            onOpen={onOpen}
            onRemove={remove}
            dragProps={{
              draggable: true,
              onDragStart: (e) => {
                if (!guard('the watchlist')) return e.preventDefault();
                setDragIdx(idx);
              },
              onDragOver: (e) => {
                e.preventDefault();
                setOverIdx(idx);
              },
              onDrop: () => drop(idx),
              onDragEnd: () => {
                setDragIdx(null);
                setOverIdx(null);
              },
              'data-over': overIdx === idx && dragIdx !== idx ? 'true' : undefined,
            }}
          />
        ))}
        {!items.length && <div className="wl-empty">Your watchlist is empty. Click + to add symbols.</div>}
      </div>
    </aside>
  );
}
