import { useEffect, useRef, useState } from 'react';
import { GRIDS, GRID_ROWS, gridStyle, cellStyle } from './grid.js';

function GridIcon({ id, size = 22 }) {
  const n = GRIDS[id].count;
  return (
    <span className="gm-icon" style={{ ...gridStyle(id), width: size, height: size * 0.8 }}>
      {Array.from({ length: n }, (_, i) => (
        <i key={i} style={cellStyle(id, i)} />
      ))}
    </span>
  );
}

const SYNC_ITEMS = [
  ['symbol', 'Symbol', 'All charts show the same symbol'],
  ['interval', 'Interval', 'All charts use the same timeframe'],
  ['crosshair', 'Crosshair', 'The crosshair moves on all charts together'],
  ['time', 'Time', 'Scrolling or zooming one chart moves the others to the same dates'],
];

/** "Select layout" button: number of charts on screen + what is synced between them */
export default function GridMenu({ grid, sync, onGrid, onSync }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div className="gm" ref={ref}>
      <button className={`gm-btn ${open ? 'open' : ''}`} title="Select layout (number of charts)" onClick={() => setOpen((o) => !o)}>
        <GridIcon id={grid} size={20} />
        <svg width="10" height="10" viewBox="0 0 10 10">
          <path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      {open && (
        <div className="gm-menu">
          <div className="gm-title">LAYOUT</div>
          {GRID_ROWS.map((row) => (
            <div className="gm-row" key={row[0]}>
              <span className="gm-num">{GRIDS[row[0]].count}</span>
              {row.map((id) => (
                <button key={id} className={`gm-opt ${id === grid ? 'active' : ''}`} title={`${GRIDS[id].count} chart${GRIDS[id].count > 1 ? 's' : ''}`} onClick={() => onGrid(id)}>
                  <GridIcon id={id} />
                </button>
              ))}
            </div>
          ))}
          <div className="gm-sep" />
          <div className="gm-title">SYNC IN LAYOUT</div>
          {SYNC_ITEMS.map(([key, label, hint]) => (
            <label key={key} className="gm-sync" title={hint}>
              <span>{label}</span>
              <input type="checkbox" checked={Boolean(sync[key])} onChange={(e) => onSync(key, e.target.checked)} />
              <span className="lo-switch" />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
