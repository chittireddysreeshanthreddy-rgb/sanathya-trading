import { useEffect, useRef } from 'react';

// TradingView's official, free embeddable chart (data comes from TradingView, with its own
// drawing tools and indicators). https://www.tradingview.com/widget/advanced-chart/
const SCRIPT_SRC = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';

const TV_INTERVAL = { '1m': '1', '5m': '5', '15m': '15', '30m': '30', '1h': '60', '4h': '240', '1d': 'D' };

const MAJOR_CCY = new Set(['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF']);
const COMMODITY_MAP = {
  'XAU/USD': 'OANDA:XAUUSD',
  'XAG/USD': 'OANDA:XAGUSD',
  'XPT/USD': 'OANDA:XPTUSD',
  'XPD/USD': 'OANDA:XPDUSD',
  'WTI/USD': 'TVC:USOIL',
  'XBR/USD': 'TVC:UKOIL',
  'NG/USD': 'NYMEX:NG1!',
  'XCU/USD': 'COMEX:HG1!',
};
const INDEX_MAP = { 'NIFTY 50': 'NSE:NIFTY', 'NIFTY BANK': 'NSE:BANKNIFTY', 'NIFTY IT': 'NSE:CNXIT', SENSEX: 'BSE:SENSEX' };
const US_EXCHANGES = ['NASDAQ', 'NYSE', 'AMEX', 'ARCA', 'BATS', 'NYSE ARCA', 'NYSE MKT'];

/** Convert a ChartDesk symbol ("TD:EUR/USD", "NSE:RELIANCE", ...) to a TradingView symbol. */
export function toTradingViewSymbol(sel) {
  const [prefix, ...rest] = sel.symbol.split(':');
  const raw = rest.join(':');

  if (prefix === 'BINANCE') return `BINANCE:${raw}`;

  if (prefix === 'NSE' || prefix === 'BSE') return INDEX_MAP[raw] || `${prefix}:${raw}`;

  if (prefix === 'MCX') {
    // Kite futures look like GOLD25DECFUT -> continuous contract MCX:GOLD1!
    const m = raw.match(/^([A-Z]+?)\d{2}[A-Z]{3}FUT$/);
    return `MCX:${m ? m[1] : raw}1!`;
  }

  if (prefix === 'TD') {
    if (COMMODITY_MAP[raw]) return COMMODITY_MAP[raw];
    if (raw.includes('/')) {
      const [a, b] = raw.split('/');
      if (sel.market === 'commodities') return `OANDA:${a}${b}`;
      return MAJOR_CCY.has(a) && MAJOR_CCY.has(b) ? `FX:${a}${b}` : `FX_IDC:${a}${b}`;
    }
    // US stock: use the exchange from search when we know it
    const ex = (sel.exchange || '').toUpperCase();
    const tvEx = US_EXCHANGES.includes(ex) ? (ex.startsWith('NYSE') && ex !== 'NYSE' ? 'AMEX' : ex) : '';
    return tvEx ? `${tvEx}:${raw}` : raw;
  }

  return raw;
}

export default function TradingViewChart({ selected, tf }) {
  const hostRef = useRef(null);
  const tvSymbol = toTradingViewSymbol(selected);

  useEffect(() => {
    const host = hostRef.current;
    host.innerHTML = '';

    const container = document.createElement('div');
    container.className = 'tradingview-widget-container';
    container.style.height = '100%';
    container.style.width = '100%';

    const widget = document.createElement('div');
    widget.className = 'tradingview-widget-container__widget';
    widget.style.height = '100%';
    widget.style.width = '100%';
    container.appendChild(widget);

    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.type = 'text/javascript';
    script.async = true;
    script.innerHTML = JSON.stringify({
      autosize: true,
      symbol: tvSymbol,
      interval: TV_INTERVAL[tf] || '60',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Etc/UTC',
      theme: 'dark',
      style: '1',
      locale: 'en',
      backgroundColor: '#131722',
      gridColor: 'rgba(42, 46, 57, 0.6)',
      allow_symbol_change: true,
      hide_side_toolbar: false,
      withdateranges: true,
      save_image: true,
      calendar: false,
      support_host: 'https://www.tradingview.com',
    });
    container.appendChild(script);
    host.appendChild(container);

    return () => {
      host.innerHTML = '';
    };
  }, [tvSymbol, tf]);

  return (
    <div className="tv-wrap">
      <div ref={hostRef} className="tv-host" />
      <div className="tv-note">
        Chart & data by TradingView · symbol <b>{tvSymbol}</b> · stock data in widgets may be delayed
      </div>
    </div>
  );
}
