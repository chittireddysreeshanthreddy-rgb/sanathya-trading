import { useEffect, useRef, useState } from 'react';
import { api, MARKET_LABELS } from '../api.js';
import { guard } from '../auth/session.js';
import { useSession } from '../auth/AccountUI.jsx';

/** Bold the part of `text` that matches the query. */
function Highlight({ text, query }) {
  const q = query.trim().replace('/', '');
  if (!q) return text;
  const plain = text.replace('/', '');
  const idx = plain.toUpperCase().indexOf(q.toUpperCase());
  if (idx < 0) return text;
  // map index in "plain" back to "text" (which may contain one "/")
  const slash = text.indexOf('/');
  const start = slash >= 0 && idx >= slash ? idx + 1 : idx;
  let end = start + q.length;
  if (slash >= 0 && start <= slash && end > slash) end += 1;
  return (
    <>
      {text.slice(0, start)}
      <mark>{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

export default function SymbolSearch({ market, disabled, onSelect, fallback }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const signedIn = Boolean(useSession().user);

  // Debounced search
  useEffect(() => {
    if (!open || disabled) return undefined;
    const t = setTimeout(() => {
      setLoading(true);
      api
        .symbols(query, market)
        .then((data) => {
          const extra = fallback ? fallback(query).filter((x) => !data.results.some((r) => r.symbol === x.symbol)) : [];
          setResults([...data.results, ...extra]);
          setError(data.errors?.join(' · ') || '');
          setActive(0);
        })
        .catch((err) => setError(err.message))
        .finally(() => setLoading(false));
    }, market === 'all' ? 400 : 250);
    return () => clearTimeout(t);
  }, [query, market, open, disabled, fallback]);

  // Close when clicking outside
  useEffect(() => {
    const onClick = (e) => !boxRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  // Keep the highlighted row in view
  useEffect(() => {
    listRef.current?.querySelector('.search-item.kb')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (r) => {
    onSelect(r);
    setOpen(false);
    setQuery('');
    inputRef.current?.blur();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && results[active]) {
      e.preventDefault();
      choose(results[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  return (
    <div className={`search ${open ? 'open' : ''}`} ref={boxRef}>
      <span className="search-icon">⌕</span>
      <input
        ref={inputRef}
        value={query}
        disabled={disabled}
        placeholder={
          disabled ? 'Provider not connected' : !signedIn ? 'Sign in to search symbols' : market === 'all' ? 'Search all markets…' : 'Search symbol…'
        }
        onMouseDown={(e) => {
          // symbol search needs an account: show sign-in instead of focusing
          if (!signedIn && !guard('symbol search')) e.preventDefault();
        }}
        onFocus={(e) => {
          if (!signedIn && !guard('symbol search')) return e.target.blur();
          setOpen(true);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {query && !disabled && (
        <button
          className="search-clear"
          title="Clear"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setQuery('');
            inputRef.current?.focus();
          }}
        >
          ✕
        </button>
      )}
      {open && !disabled && (
        <div className="search-results">
          <div className="search-head">
            <span>Symbol</span>
            <span>Description</span>
            <span>{market === 'all' ? 'Market · Exchange' : 'Exchange'}</span>
          </div>
          <div className="search-list" ref={listRef}>
            {loading && !results.length && <div className="search-msg">Searching…</div>}
            {!loading && error && <div className="search-msg error">{error}</div>}
            {!loading && !error && results.length === 0 && <div className="search-msg">No symbols match “{query}”</div>}
            {results.map((r, i) => (
              <button
                key={r.symbol}
                className={`search-item ${i === active ? 'kb' : ''} ${r.paid ? 'paid' : ''}`}
                title={r.paid ? 'Needs a paid Twelve Data plan' : undefined}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(r)}
              >
                <span className="sym">
                  <Highlight text={r.display} query={query} />
                </span>
                <span className="desc" title={r.description}>
                  {r.description}
                </span>
                <span className="exch">
                  {r.paid && <span className="mk paid">Paid plan</span>}
                  {market === 'all' && <span className={`mk m-${r.market}`}>{MARKET_LABELS[r.market] || r.market}</span>}
                  {r.exchange}
                </span>
              </button>
            ))}
          </div>
          {results.length > 0 && <div className="search-foot">↑ ↓ to move · Enter to open · Esc to close</div>}
        </div>
      )}
    </div>
  );
}
