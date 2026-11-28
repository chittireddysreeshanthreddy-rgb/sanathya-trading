import { useEffect, useState } from 'react';

// Like TradingView's date-range bar: each range picks a fitting interval and zooms to that period
export const RANGES = [
  { id: '1D', tf: '3m', secs: 86400 },
  { id: '5D', tf: '15m', secs: 5 * 86400 },
  { id: '1M', tf: '1h', secs: 30 * 86400 },
  { id: '3M', tf: '4h', secs: 91 * 86400 },
  { id: '6M', tf: '1d', secs: 182 * 86400 },
  { id: 'YTD', tf: '1d', ytd: true },
  { id: '1Y', tf: '1d', secs: 365 * 86400 },
  { id: '5Y', tf: '1w', secs: 5 * 365 * 86400 },
  { id: 'All', tf: '1w', all: true },
];

function tzLabel() {
  const off = -new Date().getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const h = Math.floor(Math.abs(off) / 60);
  const m = Math.abs(off) % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

export default function ChartBottomBar({ activeRange, onRange }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="cb-bar">
      <div className="cb-ranges">
        {RANGES.map((r) => (
          <button key={r.id} className={`cb-btn ${activeRange === r.id ? 'active' : ''}`} onClick={() => onRange(r)} title={`Show ${r.id === 'All' ? 'all data' : r.id}`}>
            {r.id}
          </button>
        ))}
      </div>
      <div className="cb-clock" title="Chart time zone (your computer's)">
        {now.toLocaleTimeString('en-GB')} {tzLabel()}
      </div>
    </div>
  );
}
