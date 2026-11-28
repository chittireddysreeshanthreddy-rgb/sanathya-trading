// Phone-only screens: chart header, symbol search sheet, Menu tab, drawing tools sheet.
import { useEffect, useRef, useState } from 'react';
import SymbolSearch from './SymbolSearch.jsx';
import Icon from '../drawing/icons.jsx';
import { GROUPS, TOOLS } from '../drawing/tools.js';
import { useSharedUi } from '../drawing/DrawingLayer.jsx';
import { useSession } from '../auth/AccountUI.jsx';
import { guard, signOut } from '../auth/session.js';
import { MARKETS } from '../api.js';

const fire = (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail }));

function useWindowInfo(event, key) {
  const [v, setV] = useState(() => window[key]);
  useEffect(() => {
    const on = () => setV(window[key]);
    window.addEventListener(event, on);
    return () => window.removeEventListener(event, on);
  }, [event, key]);
  return v;
}

const Chevron = ({ dir }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={dir === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
  </svg>
);

// ---------------- header above the chart ----------------

/** Symbol (tap = search, swipe or ‹ › = previous/next watchlist symbol), price, star, full screen. */
export function MobileHeader({ selected, quote, inWatchlist, onStar, onSearch, onPrev, onNext, full, onFull }) {
  const touch = useRef(null);
  const onTouchStart = (e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY });
  const onTouchEnd = (e) => {
    if (!touch.current) return;
    const dx = e.changedTouches[0].clientX - touch.current.x;
    const dy = e.changedTouches[0].clientY - touch.current.y;
    touch.current = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? onNext : onPrev)();
  };
  const up = quote && quote.change >= 0;
  return (
    <header className="mhead" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <button className="mhead-nav" onClick={onPrev} aria-label="Previous watchlist symbol">
        <Chevron dir="left" />
      </button>
      <button className="mhead-sym" onClick={onSearch}>
        <span className="mhead-name">
          {selected.display}
          <svg width="12" height="12" viewBox="0 0 12 12">
            <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </span>
        <span className="mhead-desc">{selected.description}</span>
      </button>
      <button className="mhead-nav" onClick={onNext} aria-label="Next watchlist symbol">
        <Chevron dir="right" />
      </button>
      <div className="mhead-quote">
        {quote ? (
          <>
            <b>{quote.price.toFixed(quote.precision)}</b>
            <span className={up ? 'up' : 'down'}>
              {up ? '+' : ''}
              {quote.changePct.toFixed(2)}%
            </span>
          </>
        ) : (
          <span className="mhead-wait">…</span>
        )}
      </div>
      <button className={`mhead-icon ${inWatchlist ? 'starred' : ''}`} onClick={onStar} aria-label="Watchlist">
        {inWatchlist ? '★' : '☆'}
      </button>
      <button className="mhead-icon" onClick={onFull} aria-label={full ? 'Exit full screen' : 'Full screen chart'}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          {full ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
        </svg>
      </button>
    </header>
  );
}

// ---------------- full-screen symbol search ----------------

export function SymbolSheet({ marketId, setMarketId, onSelect, onClose }) {
  useEffect(() => {
    const t = setTimeout(() => document.querySelector('.msheet-search .search input')?.focus(), 80);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="mfull">
      <div className="mfull-head">
        <button className="mfull-back" onClick={onClose} aria-label="Close">
          <Chevron dir="left" />
        </button>
        <h2>Symbol search</h2>
      </div>
      <div className="mchips">
        {MARKETS.map((m) => (
          <button key={m.id} className={m.id === marketId ? 'active' : ''} onClick={() => guard('symbol selection') && setMarketId(m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      <div className="msheet-search">
        <SymbolSearch
          market={marketId}
          onSelect={(r) => {
            onSelect(r);
            onClose();
          }}
        />
      </div>
    </div>
  );
}

// ---------------- Menu tab ----------------

export function MobileMenu({ providers, providerReady, onIndicators, onClose }) {
  const s = useSession();
  const layout = useWindowInfo('sanathya:layoutinfo', '__layoutInfo') || { name: 'Unnamed', autosave: true, count: 0 };
  const canInstall = useWindowInfo('sanathya:installinfo', '__canInstall');
  const item = (label, sub, onClick, icon, danger) => (
    <button className={`mmenu-item ${danger ? 'danger' : ''}`} onClick={onClick}>
      <span className="mmenu-ic">{icon}</span>
      <span className="mmenu-txt">
        {label}
        {sub && <small>{sub}</small>}
      </span>
      <Chevron dir="right" />
    </button>
  );
  const after = (fn) => () => {
    onClose();
    setTimeout(fn, 50);
  };
  const initial = (s.user?.name || s.user?.email || '?').trim()[0].toUpperCase();
  return (
    <div className="mmenu">
      <div className="mmenu-account">
        {s.user ? (
          <>
            <div className="acct-big">{initial}</div>
            <div className="mmenu-who">
              <b>{s.user.name || 'Trader'}</b>
              <span>{s.user.email}</span>
            </div>
          </>
        ) : (
          <>
            <div className="mmenu-who">
              <b>Welcome to Sanathya Trading</b>
              <span>Sign in to save your charts, drawings, layouts and alerts.</span>
            </div>
            <button className="acct-signin" onClick={() => fire('sanathya:account', 'signin')}>
              Sign in
            </button>
          </>
        )}
      </div>

      {canInstall && <div className="mmenu-group">{item('Install app', 'Add Sanathya Trading to your home screen', () => fire('sanathya:install'), '⬇')}</div>}

      <div className="mmenu-title">LAYOUT</div>
      <div className="mmenu-group">
        {item('Save layout', `Now: ${layout.name}`, after(() => fire('sanathya:layout', 'save')), '☁')}
        {item('Open layout…', `${layout.count} saved`, after(() => fire('sanathya:layout', 'open')), '▤')}
        {item('Create new layout…', null, after(() => fire('sanathya:layout', 'new')), '＋')}
        {layout.hasActive && item('Rename layout…', null, after(() => fire('sanathya:layout', 'rename')), '✎')}
        <label className="mmenu-item">
          <span className="mmenu-ic">⟳</span>
          <span className="mmenu-txt">
            Autosave
            <small>Save changes to the open layout automatically</small>
          </span>
          <input type="checkbox" checked={layout.autosave} onChange={() => fire('sanathya:layout', 'autosave')} />
          <span className="lo-switch" />
        </label>
      </div>

      <div className="mmenu-title">CHART</div>
      <div className="mmenu-group">
        {item('Indicators', null, after(onIndicators), 'ƒx')}
        {item('Chart settings', 'Colours, scales, labels', after(() => fire('sanathya:chart', 'settings')), '⚙')}
      </div>

      {s.user && (
        <>
          <div className="mmenu-title">ACCOUNT</div>
          <div className="mmenu-group">
            {item('Profile & settings', 'Name, password, security', after(() => fire('sanathya:account', 'profile')), '👤')}
            {item('Sign out', null, () => signOut(), '⎋', true)}
          </div>
        </>
      )}

      <div className="mmenu-title">DATA</div>
      <div className="mmenu-chips">
        {providers.map((p) => (
          <span key={p.id} className={`chip ${providerReady(p) ? 'ok' : 'off'}`}>
            {p.name}
          </span>
        ))}
      </div>
      <p className="mmenu-foot">Sanathya Trading · charts for analysis only, no trading.</p>
    </div>
  );
}

// ---------------- drawing tools (bottom sheet) ----------------

const CURSORS = [
  ['cross', 'Cross'],
  ['pointer', 'Arrow'],
  ['eraser', 'Eraser'],
];

export function DrawSheet({ onClose }) {
  const [ui, setUi] = useSharedUi();
  const [group, setGroup] = useState(() => GROUPS.find((g) => g.sections.some((sec) => sec.tools.includes(ui.tool)))?.id || GROUPS[0].id);
  const pick = (tool) => {
    if (tool !== 'cross' && tool !== 'pointer' && !guard('drawing tools')) return onClose();
    setUi((u) => ({ ...u, tool }));
    onClose();
  };
  const toggle = (k) => guard('drawing tools') && setUi((u) => ({ ...u, [k]: !u[k] }));
  const g = GROUPS.find((x) => x.id === group);
  return (
    <div className="msheet-backdrop" onClick={onClose}>
      <div className="msheet" onClick={(e) => e.stopPropagation()}>
        <div className="msheet-grip" />
        <div className="msheet-title">Drawing tools</div>
        <div className="mdraw-cursors">
          {CURSORS.map(([id, name]) => (
            <button key={id} className={ui.tool === id ? 'active' : ''} onClick={() => pick(id)}>
              <Icon name={id} size={22} />
              <span>{name}</span>
            </button>
          ))}
        </div>
        <div className="mchips mdraw-groups">
          {GROUPS.map((x) => (
            <button key={x.id} className={x.id === group ? 'active' : ''} onClick={() => setGroup(x.id)}>
              <Icon name={x.sections[0].tools[0]} size={18} />
              {x.title.replace(/ tools$/, '')}
            </button>
          ))}
        </div>
        <div className="mdraw-list">
          {g.sections.map((sec) => (
            <div key={sec.title}>
              <div className="mdraw-sec">{sec.title}</div>
              <div className="mdraw-grid">
                {sec.tools.map((t) => (
                  <button key={t} className={ui.tool === t ? 'active' : ''} onClick={() => pick(t)}>
                    <Icon name={t} size={26} />
                    <span>{TOOLS[t].name}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mdraw-bar">
          <button className={ui.magnet ? 'on' : ''} onClick={() => toggle('magnet')}>
            <Icon name="magnet" size={20} />
            Magnet
          </button>
          <button className={ui.stay ? 'on' : ''} onClick={() => toggle('stay')}>
            <Icon name="stay" size={20} />
            Keep tool
          </button>
          <button className={ui.locked ? 'on' : ''} onClick={() => toggle('locked')}>
            <Icon name={ui.locked ? 'lock' : 'unlock'} size={20} />
            Lock
          </button>
          <button className={ui.hidden ? 'on' : ''} onClick={() => toggle('hidden')}>
            <Icon name={ui.hidden ? 'eyeoff' : 'eye'} size={20} />
            Hide
          </button>
          <button onClick={() => guard('drawing tools') && fire('sanathya:draw', 'undo')}>
            <Icon name="undo" size={20} />
            Undo
          </button>
          <button
            className="danger"
            onClick={() => {
              if (guard('drawing tools')) fire('sanathya:draw', 'removeAll');
              onClose();
            }}
          >
            <Icon name="trash" size={20} />
            Clear
          </button>
        </div>
      </div>
    </div>
  );
}

/** Floating pencil on the chart + a hint while a tool is waiting for taps */
export function DrawFab({ onOpen }) {
  const [ui, setUi] = useSharedUi();
  const drawing = ui.tool && !['cross', 'pointer'].includes(ui.tool);
  const def = TOOLS[ui.tool];
  return (
    <>
      {drawing && (
        <div className="mdraw-hint">
          <Icon name={ui.tool} size={18} />
          <span>
            {ui.tool === 'eraser'
              ? 'Tap a drawing to erase it'
              : `${def?.name || 'Drawing'} · tap ${def?.points > 1 ? `${def.points} points` : 'the chart'}`}
          </span>
          <button onClick={() => setUi((u) => ({ ...u, tool: 'cross' }))}>Done</button>
        </div>
      )}
      <button className={`mdraw-fab ${drawing ? 'on' : ''}`} onClick={onOpen} aria-label="Drawing tools">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3" />
        </svg>
      </button>
    </>
  );
}
