import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import MenuIcon from './MenuIcons.jsx';
import { DEFAULT_SETTINGS } from './chartTypes.js';
import { INDICATORS, instanceLabel } from '../indicators/definitions.js';

export function Modal({ title, onClose, children, footer, width = 480, className = '' }) {
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  // rendered at the end of <body> so a dialog shows even when the button that opened it is hidden
  return createPortal(
    <div className="md-backdrop" onMouseDown={onClose}>
      <div className={`md-dialog ${className}`} style={{ width }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="md-head">
          <h3>{title}</h3>
          <button className="md-close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="md-body">{children}</div>
        {footer && <div className="md-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------------- Settings ----------------

const TABS = ['Symbol', 'Status line', 'Scales', 'Canvas'];

export function SettingsDialog({ settings, onApply, onClose }) {
  const [tab, setTab] = useState('Symbol');
  const [draft, setDraft] = useState(settings);
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));

  const row = (label, control) => (
    <label className="st-row">
      <span>{label}</span>
      {control}
    </label>
  );
  const color = (key) => <input type="color" value={draft[key]} onChange={(e) => set({ [key]: e.target.value })} />;
  const check = (key) => <input type="checkbox" checked={!!draft[key]} onChange={(e) => set({ [key]: e.target.checked })} />;

  return (
    <Modal
      title="Settings"
      onClose={onClose}
      width={560}
      className="st-dialog"
      footer={
        <>
          <button className="md-btn ghost" onClick={() => setDraft(DEFAULT_SETTINGS)}>
            Reset to defaults
          </button>
          <span className="md-grow" />
          <button className="md-btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="md-btn primary"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
          >
            Ok
          </button>
        </>
      }
    >
      <div className="st-layout">
        <div className="st-tabs">
          {TABS.map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>
        <div className="st-panel">
          {tab === 'Symbol' && (
            <>
              <div className="st-title">CANDLES</div>
              {row('Up color (body, border, wick)', color('upColor'))}
              {row('Down color (body, border, wick)', color('downColor'))}
            </>
          )}
          {tab === 'Status line' && (
            <>
              <div className="st-title">SYMBOL</div>
              {row('OHLC values', check('showOHLC'))}
              <div className="st-title">VOLUME</div>
              {row('Show volume', check('showVolume'))}
            </>
          )}
          {tab === 'Scales' && (
            <>
              <div className="st-title">PRICE SCALE</div>
              {[
                ['normal', 'Regular'],
                ['percent', 'Percent'],
                ['indexed', 'Indexed to 100'],
                ['log', 'Logarithmic'],
              ].map(([v, l]) => (
                <label key={v} className="st-row">
                  <span>{l}</span>
                  <input type="radio" name="scale" checked={draft.scaleMode === v} onChange={() => set({ scaleMode: v })} />
                </label>
              ))}
              {row('Invert scale', check('invertScale'))}
              {row('Lock price to bar ratio', check('lockRatio'))}
              <div className="st-title">LABELS</div>
              {row('Last price line', check('lastPriceLine'))}
              {row('Countdown to bar close', check('countdown'))}
            </>
          )}
          {tab === 'Canvas' && (
            <>
              <div className="st-title">CHART BASIC STYLES</div>
              {row('Background', color('background'))}
              {row('Grid lines', check('grid'))}
              {row('Crosshair magnet (snap to OHLC)', check('magnet'))}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Table view ----------------

const iso = (t) => new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16); // times are already local

export function TableViewDialog({ title, bars, fmt, onClose }) {
  const rows = bars.slice(-500).reverse();
  return (
    <Modal title={`Table view — ${title}`} onClose={onClose} width={760}>
      <div className="tv-table-wrap">
        <table className="tv-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Open</th>
              <th>High</th>
              <th>Low</th>
              <th>Close</th>
              <th>Change</th>
              <th>Volume</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b, i) => {
              const prev = rows[i + 1]?.close ?? b.open;
              const pct = ((b.close - prev) / prev) * 100;
              return (
                <tr key={b.time}>
                  <td>{iso(b.time)}</td>
                  <td>{fmt(b.open)}</td>
                  <td>{fmt(b.high)}</td>
                  <td>{fmt(b.low)}</td>
                  <td>{fmt(b.close)}</td>
                  <td className={pct >= 0 ? 'up' : 'down'}>
                    {pct >= 0 ? '+' : ''}
                    {pct.toFixed(2)}%
                  </td>
                  <td>{Math.round(b.volume || 0).toLocaleString()}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

// ---------------- Object tree ----------------

export function ObjectTreeDialog({ drawingsApi, indicators, onIndicatorChange, onIndicatorRemove, onClose }) {
  const [, setTick] = useState(0);
  const refresh = () => setTick((n) => n + 1);
  const drawings = drawingsApi?.list() || [];
  const act = (fn) => () => {
    fn();
    refresh();
  };

  return (
    <Modal title="Object tree" onClose={onClose} width={420}>
      <div className="ot-section">Indicators ({indicators.length})</div>
      {!indicators.length && <div className="ot-empty">No indicators</div>}
      {indicators.map((inst) => (
        <div key={inst.id} className={`ot-row ${inst.hidden ? 'hidden' : ''}`}>
          <span className="ot-dot" style={{ background: Object.values(inst.colors || {})[0] || INDICATORS[inst.type]?.outputs[0].color }} />
          <span className="ot-name">{instanceLabel(inst)}</span>
          <button title={inst.hidden ? 'Show' : 'Hide'} onClick={() => onIndicatorChange({ ...inst, hidden: !inst.hidden })}>
            <MenuIcon name={inst.hidden ? 'hide' : 'show'} size={16} />
          </button>
          <button title="Remove" onClick={() => onIndicatorRemove(inst.id)}>
            <MenuIcon name="trash" size={16} />
          </button>
        </div>
      ))}

      <div className="ot-section">Drawings ({drawings.length})</div>
      {!drawings.length && <div className="ot-empty">No drawings</div>}
      {drawings.map((d) => (
        <div key={d.id} className={`ot-row ${d.hidden ? 'hidden' : ''}`}>
          <span className="ot-dot" style={{ background: d.color }} />
          <button className="ot-name link" title="Select" onClick={act(() => drawingsApi.select(d.id))}>
            {d.name}
          </button>
          <button title={d.hidden ? 'Show' : 'Hide'} onClick={act(() => drawingsApi.setHidden(d.id, !d.hidden))}>
            <MenuIcon name={d.hidden ? 'hide' : 'show'} size={16} />
          </button>
          <button title={d.locked ? 'Unlock' : 'Lock'} onClick={act(() => drawingsApi.setLocked(d.id, !d.locked))}>
            <MenuIcon name={d.locked ? 'lock' : 'unlock'} size={16} />
          </button>
          <button title="Remove" onClick={act(() => drawingsApi.remove(d.id))}>
            <MenuIcon name="trash" size={16} />
          </button>
        </div>
      ))}
    </Modal>
  );
}

// ---------------- Save chart template ----------------

export function SaveTemplateDialog({ onSave, onClose }) {
  const [name, setName] = useState('');
  const ref = useRef(null);
  useEffect(() => ref.current?.focus(), []);
  const ok = name.trim().length > 0;
  return (
    <Modal
      title="Save chart template"
      onClose={onClose}
      width={380}
      footer={
        <>
          <span className="md-grow" />
          <button className="md-btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="md-btn primary"
            disabled={!ok}
            onClick={() => {
              onSave(name.trim());
              onClose();
            }}
          >
            Save
          </button>
        </>
      }
    >
      <label className="st-row col">
        <span>Template name</span>
        <input ref={ref} className="md-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Scalping setup" onKeyDown={(e) => e.key === 'Enter' && ok && (onSave(name.trim()), onClose())} />
      </label>
      <p className="md-hint">Saves your current indicators (with their settings) and chart style.</p>
    </Modal>
  );
}
