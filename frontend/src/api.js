import { io } from 'socket.io-client';

async function getJson(url) {
  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const api = {
  status: () => getJson('/api/status'),
  hotlists: (market = 'crypto') => getJson(`/api/hotlists?market=${market}`),
  symbols: (q, market) => getJson(`/api/symbols?q=${encodeURIComponent(q)}&market=${market}`),
  candles: (symbol, tf, limit = 1000, before) =>
    getJson(`/api/candles?symbol=${encodeURIComponent(symbol)}&tf=${tf}&limit=${limit}${before ? `&before=${before}` : ''}`),
};

// One shared socket for the whole app (same origin -> Vite proxies it to the backend).
export const socket = io({ transports: ['websocket'] });

// ---------- shared live-candle subscriptions ----------
// The chart and the watchlist can watch the same symbol/timeframe; the server is told to
// subscribe once and unsubscribe only when the last listener goes away.

const listeners = new Map(); // "symbol|tf" -> Set<{ onCandle, onError }>
const splitKey = (key) => {
  const i = key.lastIndexOf('|');
  return { symbol: key.slice(0, i), tf: key.slice(i + 1) };
};

socket.on('candle', (msg) => {
  const set = listeners.get(`${msg.symbol}|${msg.tf}`);
  if (set) for (const l of set) l.onCandle(msg.candle);
});
socket.on('stream-error', (msg) => {
  const set = listeners.get(`${msg.symbol}|${msg.tf}`);
  if (set) for (const l of set) l.onError?.(msg.message);
});
socket.on('connect', () => {
  // re-subscribe everything after a reconnect / backend restart
  for (const key of listeners.keys()) socket.emit('subscribe', splitKey(key));
});

export function subscribeCandles(symbol, tf, onCandle, onError) {
  const key = `${symbol}|${tf}`;
  const entry = { onCandle, onError };
  if (!listeners.has(key)) {
    listeners.set(key, new Set());
    if (socket.connected) socket.emit('subscribe', { symbol, tf });
  }
  listeners.get(key).add(entry);
  return () => {
    const set = listeners.get(key);
    if (!set) return;
    set.delete(entry);
    if (set.size === 0) {
      listeners.delete(key);
      socket.emit('unsubscribe', { symbol, tf });
    }
  };
}

export const MARKETS = [
  { id: 'all', label: 'All', provider: null, default: { symbol: 'BINANCE:BTCUSDT', display: 'BTC/USDT', description: 'Bitcoin / Tether', market: 'crypto' } },
  { id: 'crypto', label: 'Crypto', provider: 'BINANCE', default: { symbol: 'BINANCE:BTCUSDT', display: 'BTC/USDT', description: 'Bitcoin / Tether', market: 'crypto' } },
  { id: 'forex', label: 'Forex', provider: 'TD', default: { symbol: 'TD:EUR/USD', display: 'EUR/USD', description: 'Euro / US Dollar', market: 'forex' } },
  { id: 'stocks', label: 'US Stocks', provider: 'TD', default: { symbol: 'TD:AAPL', display: 'AAPL', description: 'Apple Inc', market: 'stocks' } },
  { id: 'commodities', label: 'Commodities', provider: 'TD', default: { symbol: 'TD:XAU/USD', display: 'XAU/USD', description: 'Gold Spot / US Dollar', market: 'commodities' } },
  { id: 'india', label: 'India (NSE/MCX)', provider: 'KITE', default: { symbol: 'NSE:RELIANCE', display: 'RELIANCE', description: 'Reliance Industries', market: 'india' } },
];

export const MARKET_LABELS = { crypto: 'Crypto', forex: 'Forex', stocks: 'Stock', commodities: 'Commodity', india: 'India' };

export const TIMEFRAMES = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'];

export function precisionFor(price) {
  const p = Math.abs(price);
  if (p < 1) return 5;
  if (p < 20) return 4;
  return 2;
}
