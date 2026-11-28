import WebSocket from 'ws';

// Binance refuses many cloud servers (HTTP 451 "restricted location"). Its official public
// market-data mirror (data-api.binance.vision) works from anywhere, so we switch to it when that happens.
const MIRROR_REST = 'https://data-api.binance.vision/api/v3';
const MIRROR_WS = 'wss://data-stream.binance.vision/ws';
let REST = process.env.BINANCE_REST || 'https://api.binance.com/api/v3';
let WS = process.env.BINANCE_WS || 'wss://stream.binance.com:9443/ws';

async function bfetch(path) {
  let res = await fetch(`${REST}${path}`);
  if ((res.status === 451 || res.status === 403) && REST !== MIRROR_REST) {
    console.log(`[Binance] ${res.status} from ${new URL(REST).host} — switching to the public data mirror`);
    REST = MIRROR_REST;
    WS = MIRROR_WS;
    res = await fetch(`${REST}${path}`);
  }
  return res;
}

// Binance uses the same timeframe names as the app.
const TF_MAP = { '1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', '1d': '1d', '1w': '1w' };

export class BinanceAdapter {
  constructor() {
    this.id = 'BINANCE';
    this.name = 'Binance';
    this.markets = ['crypto'];
    this.symbolCache = null;
    this.symbolCacheAt = 0;
  }

  isEnabled() {
    return true; // public data, no key needed
  }

  status() {
    return { id: this.id, name: this.name, enabled: true, markets: this.markets, note: 'Free real-time crypto' };
  }

  async loadSymbols() {
    const DAY = 24 * 60 * 60 * 1000;
    if (this.symbolCache && Date.now() - this.symbolCacheAt < DAY) return this.symbolCache;
    const res = await bfetch('/exchangeInfo?permissions=SPOT');
    if (!res.ok) throw new Error(`Binance exchangeInfo failed: ${res.status}`);
    const data = await res.json();
    this.symbolCache = data.symbols
      .filter((s) => s.status === 'TRADING')
      .map((s) => ({
        symbol: `${this.id}:${s.symbol}`,
        display: `${s.baseAsset}/${s.quoteAsset}`,
        description: `${s.baseAsset} / ${s.quoteAsset}`,
        market: 'crypto',
        exchange: 'Binance',
      }));
    this.symbolCacheAt = Date.now();
    return this.symbolCache;
  }

  /** Top gainers / losers / most active USDT pairs over 24h (one request, cached 30s) */
  async hotlists(limit = 25) {
    if (this.hotCache && Date.now() - this.hotCacheAt < 30e3) return this.hotCache;
    const res = await bfetch('/ticker/24hr?type=MINI');
    if (!res.ok) throw new Error(`Binance 24h ticker failed: ${res.status}`);
    const rows = await res.json();
    const STABLE = new Set(['USDC', 'FDUSD', 'TUSD', 'USDP', 'DAI', 'BUSD', 'EUR', 'TRY', 'BRL', 'USD1', 'USDE', 'XUSD', 'EURI', 'AEUR', 'PAXG']);
    const list = rows
      .filter((r) => r.symbol.endsWith('USDT'))
      .map((r) => {
        const base = r.symbol.slice(0, -4);
        const last = Number(r.lastPrice);
        const open = Number(r.openPrice);
        return {
          symbol: `${this.id}:${r.symbol}`,
          display: `${base}/USDT`,
          description: `${base} / Tether`,
          market: 'crypto',
          base,
          last,
          change: last - open,
          changePct: open ? ((last - open) / open) * 100 : 0,
          volume: Number(r.quoteVolume), // in USDT
        };
      })
      // skip stablecoins, leveraged tokens and pairs with too little trading to mean anything
      .filter((r) => r.last > 0 && !STABLE.has(r.base) && !/(UP|DOWN|BULL|BEAR)$/.test(r.base) && r.volume >= 1_000_000);
    const by = (fn) => [...list].sort(fn).slice(0, limit);
    this.hotCache = {
      gainers: by((a, b) => b.changePct - a.changePct),
      losers: by((a, b) => a.changePct - b.changePct),
      active: by((a, b) => b.volume - a.volume),
      updatedAt: Date.now(),
    };
    this.hotCacheAt = Date.now();
    return this.hotCache;
  }

  async searchSymbols(query, market) {
    const all = await this.loadSymbols();
    const q = query.trim().toUpperCase().replace('/', '');
    if (!q) {
      const popular = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'TRXUSDT'];
      const list = popular.map((p) => all.find((s) => s.symbol === `${this.id}:${p}`)).filter(Boolean);
      return market === 'all' ? list.slice(0, 5) : list;
    }
    return all
      .filter((s) => s.symbol.includes(q))
      .sort((a, b) => {
        // exact/prefix matches first, USDT pairs first
        const aRaw = a.symbol.split(':')[1];
        const bRaw = b.symbol.split(':')[1];
        const score = (raw) => (raw === q ? 0 : raw.startsWith(q) ? 1 : 2) + (raw.endsWith('USDT') ? 0 : 0.5);
        return score(aRaw) - score(bRaw);
      })
      .slice(0, market === 'all' ? 15 : 30);
  }

  async getCandles(rawSymbol, tf, limit = 500, before) {
    const end = before ? `&endTime=${before * 1000 - 1}` : '';
    const res = await bfetch(`/klines?symbol=${encodeURIComponent(rawSymbol)}&interval=${TF_MAP[tf]}&limit=${Math.min(limit, 1000)}${end}`);
    if (!res.ok) throw new Error(`Binance klines failed (${res.status}): ${await res.text()}`);
    const rows = await res.json();
    return rows.map((k) => ({
      time: Math.floor(k[0] / 1000),
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
    }));
  }

  /** Binance streams full candles directly, so no tick aggregation needed. Returns an unsubscribe function. */
  subscribe(rawSymbol, tf, onCandle) {
    let ws;
    let closedByUs = false;
    let retryTimer;

    const connect = () => {
      ws = new WebSocket(`${WS}/${rawSymbol.toLowerCase()}@kline_${TF_MAP[tf]}`);
      ws.on('message', (buf) => {
        try {
          const msg = JSON.parse(buf.toString());
          if (msg.e !== 'kline') return;
          const k = msg.k;
          onCandle({
            time: Math.floor(k.t / 1000),
            open: Number(k.o),
            high: Number(k.h),
            low: Number(k.l),
            close: Number(k.c),
            volume: Number(k.v),
          });
        } catch (err) {
          console.error('[Binance] bad message', err.message);
        }
      });
      ws.on('error', (err) => console.error(`[Binance] ${rawSymbol} ws error:`, err.message));
      ws.on('close', () => {
        if (!closedByUs) retryTimer = setTimeout(connect, 3000);
      });
    };

    connect();

    return () => {
      closedByUs = true;
      clearTimeout(retryTimer);
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    };
  }
}
