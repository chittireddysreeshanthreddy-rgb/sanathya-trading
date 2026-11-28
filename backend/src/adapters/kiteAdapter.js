import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import kite from 'kiteconnect';
import { TIMEFRAMES, TickAggregator, aggregateCandles } from '../gateway/candleUtils.js';

const { KiteConnect, KiteTicker } = kite;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SESSION_FILE = path.resolve(__dirname, '../../.kite-session.json');

const IST_OFFSET = 19800; // +05:30 in seconds — NSE/MCX daily candles start at IST midnight

// app timeframe -> [kite interval, days of history to request]
// Kite limits per request: minute 60d, 3-30minute 100-200d, 60minute 400d, day 2000d
const TF_MAP = {
  '1m': ['minute', 5],
  '3m': ['3minute', 12],
  '5m': ['5minute', 20],
  '15m': ['15minute', 60],
  '30m': ['30minute', 100],
  '1h': ['60minute', 200],
  '4h': ['60minute', 380], // Kite has no 4h — aggregated from 60minute
  '1d': ['day', 1500],
  '1w': ['day', 1990], // Kite has no weekly interval — aggregated from daily candles
};

// Largest date range Kite returns per request, by interval (used when loading older pages)
const PAGE_DAYS = { minute: 55, '3minute': 95, '5minute': 95, '15minute': 190, '30minute': 190, '60minute': 390, day: 1990 };

const POPULAR_NSE = ['RELIANCE', 'TCS', 'HDFCBANK', 'INFY', 'ICICIBANK', 'SBIN', 'NIFTY 50', 'NIFTY BANK'];
const POPULAR_MCX = ['GOLD', 'GOLDM', 'SILVER', 'SILVERM', 'CRUDEOIL', 'NATURALGAS', 'COPPER'];

function toDate(v) {
  if (v instanceof Date) return v;
  // "2015-02-10T00:00:00+0530" -> "+05:30" so every JS engine parses it
  return new Date(String(v).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
}

/** Kite access tokens expire at 6:00 AM IST the next day. */
function lastExpiryCutoff() {
  const nowIst = new Date(Date.now() + IST_OFFSET * 1000);
  const cutoff = new Date(Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate(), 6, 0, 0));
  if (nowIst < cutoff) cutoff.setUTCDate(cutoff.getUTCDate() - 1);
  return cutoff.getTime() - IST_OFFSET * 1000; // back to real UTC ms
}

export class KiteAdapter {
  constructor({ apiKey, apiSecret }) {
    this.id = 'KITE';
    this.name = 'Zerodha Kite';
    this.prefixes = ['NSE', 'BSE', 'MCX'];
    this.passFullSymbol = true; // Kite keys instruments by "EXCHANGE:SYMBOL"
    this.markets = ['india'];
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;

    this.kc = apiKey ? new KiteConnect({ api_key: apiKey }) : null;
    this.accessToken = null;
    this.instruments = null; // Map "NSE:RELIANCE" -> instrument
    this.ticker = null;
    this.tickerConnected = false;
    this.listeners = new Map(); // token -> Set<(tick) => void>

    this.restoreSession();
  }

  isEnabled() {
    return Boolean(this.apiKey && this.apiSecret);
  }

  isLoggedIn() {
    return Boolean(this.accessToken);
  }

  status() {
    let note = 'Indian stocks (NSE/BSE) + MCX gold, silver, crude';
    if (!this.isEnabled()) note = 'Add KITE_API_KEY and KITE_API_SECRET to backend/.env';
    else if (!this.isLoggedIn()) note = 'Login required (daily)';
    return {
      id: this.id,
      name: this.name,
      enabled: this.isEnabled(),
      loggedIn: this.isLoggedIn(),
      loginUrl: this.isEnabled() ? '/api/kite/login' : null,
      markets: this.markets,
      note,
    };
  }

  // ---------- auth ----------

  restoreSession() {
    if (!this.kc || !fs.existsSync(SESSION_FILE)) return;
    try {
      const saved = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
      if (saved.accessToken && saved.savedAt > lastExpiryCutoff()) {
        this.setAccessToken(saved.accessToken);
        console.log('[Kite] restored today\'s session');
      }
    } catch {
      /* ignore broken file */
    }
  }

  getLoginUrl() {
    if (!this.kc) throw new Error('Kite is not configured');
    return this.kc.getLoginURL();
  }

  async completeLogin(requestToken) {
    const session = await this.kc.generateSession(requestToken, this.apiSecret);
    this.setAccessToken(session.access_token);
    fs.writeFileSync(SESSION_FILE, JSON.stringify({ accessToken: session.access_token, savedAt: Date.now() }));
    this.instruments = null; // reload with the new session
  }

  setAccessToken(token) {
    this.accessToken = token;
    this.kc.setAccessToken(token);
    if (this.ticker) {
      // reconnect the live feed with the new token
      try {
        this.ticker.disconnect();
      } catch {
        /* ignore */
      }
      this.ticker = null;
      this.tickerConnected = false;
      if (this.listeners.size) this.ensureTicker();
    }
  }

  requireLogin() {
    if (!this.isEnabled()) throw new Error('Kite is not configured. Add KITE_API_KEY and KITE_API_SECRET to backend/.env');
    if (!this.isLoggedIn()) throw new Error('Kite login required. Open /api/kite/login');
  }

  // ---------- instruments ----------

  async loadInstruments() {
    if (this.instruments) return this.instruments;
    this.requireLogin();
    const [nse, bse, mcx] = await Promise.all([
      this.kc.getInstruments('NSE'),
      this.kc.getInstruments('BSE'),
      this.kc.getInstruments('MCX'),
    ]);
    const map = new Map();
    const add = (i) => map.set(`${i.exchange}:${i.tradingsymbol}`, i);
    nse.filter((i) => i.instrument_type === 'EQ').forEach(add); // includes NSE indices (segment INDICES)
    bse.filter((i) => i.instrument_type === 'EQ').forEach(add);
    mcx.filter((i) => i.instrument_type === 'FUT').forEach(add);
    this.instruments = map;
    console.log(`[Kite] loaded ${map.size} instruments`);
    return map;
  }

  toResult(i) {
    const isFut = i.instrument_type === 'FUT';
    const expiry = isFut && i.expiry ? ` · exp ${toDate(i.expiry).toISOString().slice(0, 10)}` : '';
    return {
      symbol: `${i.exchange}:${i.tradingsymbol}`,
      display: i.tradingsymbol,
      description: `${i.name || i.tradingsymbol}${expiry}`,
      market: 'india',
      exchange: i.exchange,
    };
  }

  /** Nearest-expiry MCX future for a commodity name like "GOLD". */
  nearestFuture(map, name) {
    const now = Date.now();
    let best = null;
    for (const i of map.values()) {
      if (i.exchange !== 'MCX' || i.name !== name) continue;
      const exp = toDate(i.expiry).getTime();
      if (exp < now - 86400000) continue;
      if (!best || exp < toDate(best.expiry).getTime()) best = i;
    }
    return best;
  }

  async searchSymbols(query, market) {
    const map = await this.loadInstruments();
    const q = query.trim().toUpperCase();
    if (!q) {
      const nse = POPULAR_NSE.map((s) => map.get(`NSE:${s}`)).filter(Boolean);
      const mcx = POPULAR_MCX.map((n) => this.nearestFuture(map, n)).filter(Boolean);
      const list = [...nse, ...mcx].map((i) => this.toResult(i));
      return market === 'all' ? list.slice(0, 5) : list;
    }
    const out = [];
    for (const i of map.values()) {
      if (i.tradingsymbol.includes(q) || (i.name || '').toUpperCase().includes(q)) out.push(i);
    }
    const score = (i) =>
      (i.tradingsymbol === q ? 0 : i.tradingsymbol.startsWith(q) ? 1 : 2) + (i.exchange === 'NSE' ? 0 : i.exchange === 'MCX' ? 0.3 : 0.6);
    return out.sort((a, b) => score(a) - score(b)).slice(0, market === 'all' ? 15 : 30).map((i) => this.toResult(i));
  }

  async getInstrument(unifiedSymbol) {
    const map = await this.loadInstruments();
    const inst = map.get(unifiedSymbol);
    if (!inst) throw new Error(`Unknown Kite instrument: ${unifiedSymbol}`);
    return inst;
  }

  // ---------- history ----------

  /** `unifiedSymbol` is the full "NSE:RELIANCE" form (the exchange is part of the Kite key). */
  async getCandles(unifiedSymbol, tf, limit, before) {
    this.requireLogin();
    const inst = await this.getInstrument(unifiedSymbol);
    const [interval, days] = TF_MAP[tf];
    // pages of older data use the largest window Kite allows for that interval
    const span = before ? PAGE_DAYS[interval] : days;
    const to = before ? new Date((before - 1) * 1000) : new Date();
    const from = new Date(to.getTime() - span * 86400000);
    const rows = await this.kc.getHistoricalData(inst.instrument_token, interval, from, to, false, false);
    let candles = rows.map((r) => ({
      time: Math.floor(toDate(r.date).getTime() / 1000),
      open: r.open,
      high: r.high,
      low: r.low,
      close: r.close,
      volume: r.volume || 0,
    }));
    if (tf === '4h' || tf === '1w') candles = aggregateCandles(candles, TIMEFRAMES[tf], IST_OFFSET);
    if (before) candles = candles.filter((c) => c.time < before);
    return candles;
  }

  // ---------- live ----------

  ensureTicker() {
    if (this.ticker || !this.accessToken) return;
    const ticker = new KiteTicker({ api_key: this.apiKey, access_token: this.accessToken });
    this.ticker = ticker;
    ticker.autoReconnect(true, 50, 5);

    ticker.on('connect', () => {
      this.tickerConnected = true;
      const tokens = [...this.listeners.keys()];
      if (tokens.length) {
        ticker.subscribe(tokens);
        ticker.setMode(ticker.modeFull, tokens);
      }
      console.log('[Kite] ticker connected');
    });
    ticker.on('ticks', (ticks) => {
      for (const t of ticks) {
        const set = this.listeners.get(t.instrument_token);
        if (set) for (const fn of set) fn(t);
      }
    });
    ticker.on('disconnect', () => {
      this.tickerConnected = false;
    });
    ticker.on('error', (err) => console.error('[Kite] ticker error:', err?.message || err));
    ticker.connect();
  }

  subscribe(unifiedSymbol, tf, onCandle) {
    const agg = new TickAggregator(TIMEFRAMES[tf], IST_OFFSET);
    let active = true;
    let token = null;
    let lastCumVolume = null;

    const listener = (tick) => {
      if (!active) return;
      const ts = Math.floor(toDate(tick.exchange_timestamp || tick.last_trade_time || new Date()).getTime() / 1000);
      let volDelta = 0;
      if (typeof tick.volume_traded === 'number') {
        if (lastCumVolume !== null && tick.volume_traded >= lastCumVolume) volDelta = tick.volume_traded - lastCumVolume;
        lastCumVolume = tick.volume_traded;
      }
      onCandle(agg.push(tick.last_price, ts, volDelta));
    };

    (async () => {
      try {
        const inst = await this.getInstrument(unifiedSymbol);
        if (!active) return;
        token = Number(inst.instrument_token);
        const candles = await this.getCandles(unifiedSymbol, tf);
        if (!active) return;
        agg.seed(candles[candles.length - 1]);

        if (!this.listeners.has(token)) this.listeners.set(token, new Set());
        const set = this.listeners.get(token);
        set.add(listener);
        this.ensureTicker();
        if (set.size === 1 && this.tickerConnected) {
          this.ticker.subscribe([token]);
          this.ticker.setMode(this.ticker.modeFull, [token]);
        }
      } catch (err) {
        console.error(`[Kite] subscribe ${unifiedSymbol}:`, err.message);
      }
    })();

    return () => {
      active = false;
      if (token === null) return;
      const set = this.listeners.get(token);
      if (!set) return;
      set.delete(listener);
      if (set.size === 0) {
        this.listeners.delete(token);
        if (this.tickerConnected) this.ticker.unsubscribe([token]);
      }
    };
  }
}
