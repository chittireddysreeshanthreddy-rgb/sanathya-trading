import { useEffect, useRef, useState } from 'react';
import { INDICATORS } from './definitions.js';

// Categories shown on the left, like TradingView's "Indicators, metrics, and strategies" dialog
const CATEGORIES = [
  { id: 'all', name: 'All indicators', ids: Object.keys(INDICATORS).sort((a, b) => INDICATORS[a].name.localeCompare(INDICATORS[b].name)) },
  { id: 'ma', name: 'Moving averages', ids: ['sma', 'ema', 'wma', 'hma', 'dema', 'tema', 'vwma', 'vwap', 'envelopes'] },
  { id: 'trend', name: 'Trend', ids: ['supertrend', 'psar', 'adx', 'ichimoku', 'aroon', 'zigzag', 'chop'] },
  { id: 'osc', name: 'Oscillators', ids: ['rsi', 'stochrsi', 'macd', 'stoch', 'cci', 'willr', 'roc', 'momentum', 'ao', 'uo', 'trix', 'cmo', 'fisher', 'mfi'] },
  { id: 'vol', name: 'Volatility', ids: ['bb', 'keltner', 'donchian', 'atr', 'hv'] },
  { id: 'volume', name: 'Volume', ids: ['obv', 'ad', 'cmf', 'efi', 'mfi', 'vwap', 'vwma', 'bop'] },
  { id: 'levels', name: 'Support & resistance', ids: ['pivots', 'zigzag', 'donchian'] },
];

/** Clicking an indicator adds it to the chart; the dialog stays open (like TradingView). */
export default function IndicatorDialog({ onAdd, onClose, activeCount }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [flash, setFlash] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const s = q.trim().toLowerCase();
  const ids = (s ? CATEGORIES[0] : CATEGORIES.find((c) => c.id === cat)).ids.filter((id) => {
    const d = INDICATORS[id];
    return d && (!s || d.name.toLowerCase().includes(s) || d.short.toLowerCase().includes(s) || id.includes(s));
  });

  const add = (id) => {
    onAdd(id);
    setFlash(id);
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 700);
  };

  return (
    <div className="id-backdrop" onMouseDown={onClose}>
      <div className="id-dialog tv" onMouseDown={(e) => e.stopPropagation()}>
        <div className="id-head">
          <h3>Indicators</h3>
          <span className="id-count">{activeCount} on chart</span>
          <button className="id-close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="id-searchbar">
          <span className="id-searchicon">⌕</span>
          <input ref={inputRef} className="id-search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="id-body">
          <div className="id-cats">
            <div className="id-cats-title">TECHNICALS</div>
            {CATEGORIES.map((c) => (
              <button key={c.id} className={`id-cat ${!s && cat === c.id ? 'active' : ''}`} onClick={() => (setQ(''), setCat(c.id))}>
                {c.name}
              </button>
            ))}
          </div>
          <div className="id-list">
            <div className="id-section">{s ? 'Search results' : 'Script name'}</div>
            {ids.map((id) => (
              <button key={id} className={`id-item ${flash === id ? 'flash' : ''}`} onClick={() => add(id)}>
                <span>{INDICATORS[id].name}</span>
                <span className="id-tag">{flash === id ? 'Added ✓' : INDICATORS[id].overlay ? 'on price' : 'new pane'}</span>
              </button>
            ))}
            {!ids.length && <div className="id-empty">No indicators match “{q}”</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
