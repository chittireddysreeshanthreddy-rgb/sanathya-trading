import { useEffect, useRef, useState } from 'react';
import MenuIcon from './MenuIcons.jsx';
import { CHART_TYPES } from './chartTypes.js';

// TradingView shows intervals as 1m 3m 5m 15m 30m 1h 4h D W
export const TF_LABEL = { '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1d': 'D', '1w': 'W' };
const TF_GROUPS = [
  { title: 'Minutes', items: [['1m', '1 minute'], ['3m', '3 minutes'], ['5m', '5 minutes'], ['15m', '15 minutes'], ['30m', '30 minutes']] },
  { title: 'Hours', items: [['1h', '1 hour'], ['4h', '4 hours']] },
  { title: 'Days', items: [['1d', '1 day'], ['1w', '1 week']] },
];

function Dropdown({ open, onClose, children, align = 'left' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.parentElement?.contains(e.target) && onClose();
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div ref={ref} className={`ct-dropdown ${align}`}>
      {children}
    </div>
  );
}

export default function ChartToolbar({
  symbolLabel,
  tf,
  onTf,
  chartType,
  onChartType,
  indicatorCount,
  onIndicators,
  onAlert,
  onSettings,
  onSnapshot,
  onFullscreen,
  onSymbolClick,
  compareCount = 0,
  onCompare,
  replayOn = false,
  onReplay,
}) {
  const [menu, setMenu] = useState(null); // 'tf' | 'type'
  const close = () => setMenu(null);

  return (
    <div className="ct-bar">
      <button className="ct-symbol" title="Symbol search" onClick={onSymbolClick}>
        <MenuIcon name="search" size={16} />
        <span>{symbolLabel}</span>
      </button>
      <button className={`ct-btn ct-icon ${compareCount ? 'active' : ''}`} title="Compare or add symbol" onClick={onCompare}>
        <MenuIcon name="compare" size={18} />
        {compareCount ? <span className="ct-badge">{compareCount}</span> : null}
      </button>
      <div className="ct-sep" />

      <div className="ct-intervals">
        {Object.keys(TF_LABEL).map((t) => (
          <button key={t} className={`ct-btn ${t === tf ? 'active' : ''}`} onClick={() => onTf(t)} title={TF_GROUPS.flatMap((g) => g.items).find((i) => i[0] === t)?.[1]}>
            {TF_LABEL[t]}
          </button>
        ))}
        <div className="ct-dd-wrap">
          <button className={`ct-btn ct-chev ${menu === 'tf' ? 'open' : ''}`} title="All intervals" onClick={() => setMenu(menu === 'tf' ? null : 'tf')}>
            <MenuIcon name="chevron" size={14} />
          </button>
          <Dropdown open={menu === 'tf'} onClose={close}>
            {TF_GROUPS.map((g) => (
              <div key={g.title}>
                <div className="ct-dd-title">{g.title.toUpperCase()}</div>
                {g.items.map(([id, name]) => (
                  <button
                    key={id}
                    className={`ct-dd-item ${id === tf ? 'active' : ''}`}
                    onClick={() => {
                      onTf(id);
                      close();
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>
            ))}
          </Dropdown>
        </div>
      </div>
      <div className="ct-sep" />

      <div className="ct-dd-wrap">
        <button className={`ct-btn ct-icon ${menu === 'type' ? 'open' : ''}`} title={CHART_TYPES.find((c) => c.id === chartType)?.name} onClick={() => setMenu(menu === 'type' ? null : 'type')}>
          <MenuIcon name={chartType} size={20} />
          <MenuIcon name="chevron" size={12} />
        </button>
        <Dropdown open={menu === 'type'} onClose={close}>
          {CHART_TYPES.map((c) => (
            <button
              key={c.id}
              className={`ct-dd-item with-icon ${c.id === chartType ? 'active' : ''}`}
              onClick={() => {
                onChartType(c.id);
                close();
              }}
            >
              <MenuIcon name={c.id} size={18} /> {c.name}
            </button>
          ))}
        </Dropdown>
      </div>
      <div className="ct-sep" />

      <button className="ct-btn ct-text" onClick={onIndicators} title="Indicators">
        <span className="fx">ƒx</span> <span className="ct-label">Indicators</span>{indicatorCount ? <span className="ct-badge">{indicatorCount}</span> : null}
      </button>
      <button className="ct-btn ct-text" onClick={onAlert} title="Create alert (Alt+A)">
        <MenuIcon name="alert" size={17} /> <span className="ct-label">Alert</span>
      </button>
      <button className={`ct-btn ct-text ${replayOn ? 'active' : ''}`} onClick={onReplay} title="Bar replay">
        <MenuIcon name="replay" size={17} /> <span className="ct-label">Replay</span>
      </button>

      <div className="ct-spacer" />
      <button className="ct-btn ct-icon" title="Chart settings" onClick={onSettings}>
        <MenuIcon name="settings" size={18} />
      </button>
      <button className="ct-btn ct-icon" title="Fullscreen" data-desktop-only onClick={onFullscreen}>
        <MenuIcon name="fullscreen" size={18} />
      </button>
      <button className="ct-btn ct-icon" title="Take a snapshot" onClick={onSnapshot}>
        <MenuIcon name="camera" size={19} />
      </button>
    </div>
  );
}
