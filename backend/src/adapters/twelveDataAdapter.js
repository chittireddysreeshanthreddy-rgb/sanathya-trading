import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { TIMEFRAMES, TickAggregator, aggregateCandles } from '../gateway/candleUtils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Symbols Twelve Data refused because they need a paid plan (learned automatically, kept between restarts)
const PAID_FILE = path.resolve(__dirname, '../../.td-paid-symbols.json');

const REST = 'https://api.twelvedata.com';
const WS = 'wss://ws.twelvedata.com/v1/quotes/price';

// Twelve Data has no 3-minute interval: 3m candles are built from 1-minute data
const TF_MAP = { '1m': '1min', '3m': '1min', '5m': '5min', '15m': '15min', '30m': '30min', '1h': '1h', '4h': '4h', '1d': '1day', '1w': '1week' };

// How long history is cached per timeframe (saves API credits when switching charts)
const HISTORY_TTL = { '1m': 30e3, '3m': 45e3, '1w': 1800e3, '5m': 60e3, '15m': 120e3, '30m': 180e3, '1h': 300e3, '4h': 600e3, '1d': 900e3 };
const SEARCH_TTL = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Credits kept free for things the user clicks (chart loads, searches) — live polling never uses these.
const RESERVED_FOR_USER = 3;

const POPULAR = {
  forex: ['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/INR', 'AUD/USD', 'USD/CAD', 'USD/CHF', 'EUR/INR', 'GBP/INR', 'EUR/GBP'],
  stocks: ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'META', 'TSLA', 'NFLX', 'AMD', 'JPM'],
};

// Used if the /commodities reference endpoint is not available on your plan.
const FALLBACK_COMMODITIES = [
  { symbol: 'XAU/USD', name: 'Gold Spot / US Dollar' },
  { symbol: 'XAG/USD', name: 'Silver Spot / US Dollar' },
  { symbol: 'XPT/USD', name: 'Platinum Spot / US Dollar' },
  { symbol: 'XPD/USD', name: 'Palladium Spot / US Dollar' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Twelve Data fills weekends / closed markets with flat bars (open = high = low = close, all equal).
 * Those draw long flat lines across the chart, so runs of 3+ identical flat bars are removed.
 */
/**
 * Forex and metals (EUR/USD, XAU/USD, ...) trade from Sunday ~21:00 UTC to Friday ~22:00 UTC.
 * Twelve Data still returns quotes while the market is closed, which draw a slowly creeping
 * "staircase" across the weekend. TradingView shows no candles there, so we drop them.
 */
const FX_CLOSE = 5 * 86400 + 22 * 3600; // Friday 22:00 UTC, as seconds since Sunday 00:00
const FX_OPEN = 21 * 3600; // Sunday 21:00 UTC
const isFxLike = (rawSymbol) => rawSymbol.includes('/');

function secondsIntoWeek(ts) {
  const d = new Date(ts * 1000);
  return d.getUTCDay() * 86400 + d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
}
/** true while the forex/metals market is closed for the weekend */
export function fxWeekendClosed(ts) {
  const w = secondsIntoWeek(ts);
  return w >= FX_CLOSE || w < FX_OPEN;
}

function dropClosedMarket(candles, tf) {
  if (tf === '1w') return candles;
  if (tf === '1d') {
    // daily candles: no Saturday / Sunday bars (TradingView shows Monday–Friday)
    return candles.filter((c) => {
      const day = new Date(c.time * 1000).getUTCDay();
      return day !== 0 && day !== 6;
    });
  }
  const len = TIMEFRAMES[tf] || 60;
  // drop a candle only if its whole period is inside the weekend closure
  return candles.filter((c) => !(fxWeekendClosed(c.time) && fxWeekendClosed(c.time + len - 1) && c.time + len - 1 - c.time < 2 * 86400));
}

function dropFlatRuns(candles) {
  const flat = (c) => c.open === c.high && c.high === c.low && c.low === c.close;
  const out = [];
  let i = 0;
  while (i < candles.length) {
    if (!flat(candles[i])) {
      out.push(candles[i]);
      i += 1;
      continue;
    }
    let j = i;
    while (j < candles.length && flat(candles[j]) && candles[j].close === candles[i].close) j += 1;
    if (j - i < 3) for (let k = i; k < j; k++) out.push(candles[k]);
    i = j;
  }
  return out;
}

/**
 * Sliding-window credit budget: never more than `perMin` requests in any 60 seconds.
 * High priority requests wait for a free slot; low priority ones are skipped instead.
 */
class CreditLimiter {
  constructor(perMin) {
    this.perMin = perMin;
    this.stamps = [];
  }

  prune() {
    const cutoff = Date.now() - 60e3;
    while (this.stamps.length && this.stamps[0] <= cutoff) this.stamps.shift();
  }

  available() {
    this.prune();
    return this.perMin - this.stamps.length;
  }

  /** Returns false (without using a credit) if a low-priority request should be skipped. */
  async acquire(priority = 'high') {
    if (priority === 'low') {
      if (this.available() <= RESERVED_FOR_USER) return false;
      this.stamps.push(Date.now());
      return true;
    }
    for (;;) {
      if (this.available() > 0) {
        this.stamps.push(Date.now());
        return true;
      }
      await sleep(this.stamps[0] + 60e3 - Date.now() + 100);
    }
  }

  /** Twelve Data said we're out of credits (e.g. key also used elsewhere): treat this minute as full. */
  markExhausted() {
    const now = Date.now();
    this.prune();
    while (this.stamps.length < this.perMin) this.stamps.push(now);
  }
}

const isRateLimitError = (msg = '') => /api credits|rate limit|too many requests/i.test(msg);
const isPlanError = (msg = '') => /available starting with|upgrade|not available (on|with|for) your (current )?plan|pro plan|grow plan|venture plan/i.test(msg);

export class TwelveDataAdapter {
  constructor({ apiKey, pollMs, useWebSocket, creditsPerMin }) {
    this.id = 'TD';
    this.name = 'Twelve Data';
    this.markets = ['forex', 'stocks', 'commodities'];
    this.apiKey = apiKey;
    this.useWebSocket = useWebSocket;
    this.limiter = new CreditLimiter(creditsPerMin);
    // one poll every N ms, rotating through all live symbols
    this.pollEveryMs = Math.max(pollMs, Math.ceil(60e3 / Math.max(1, creditsPerMin - RESERVED_FOR_USER)));

    this.historyCache = new Map(); // key -> { at, candles }
    this.inflight = new Map(); // key -> Promise (dedupe identical concurrent requests)
    this.refCache = new Map(); // forex/commodities lists -> { at, list }
    this.searchCache = new Map(); // query -> { at, results }
    this.paidOnly = new Set();
    try {
      if (fs.existsSync(PAID_FILE)) JSON.parse(fs.readFileSync(PAID_FILE, 'utf8')).forEach((x) => this.paidOnly.add(x));
    } catch {
      /* ignore broken file */
    }

    // live price plumbing
    this.listeners = new Map(); // rawSymbol -> Set<(price, tsSec) => void>
    this.pollSymbols = []; // symbols served by REST polling (round-robin)
    this.pollIdx = 0;
    this.pollTimer = null;
    this.wsSymbols = new Set();
    this.wsConfirmed = new Set(); // symbols the websocket accepted
    this.ws = null;
    this.wsReady = false;
    this.heartbeat = null;
  }

  isEnabled() {
    return Boolean(this.apiKey);
  }

  status() {
    return {
      id: this.id,
      name: this.name,
      enabled: this.isEnabled(),
      markets: this.markets,
      note: this.isEnabled() ? 'Forex, US stocks, commodities' : 'Add TWELVE_DATA_API_KEY to backend/.env',
    };
  }

  async request(path, params = {}, priority = 'high') {
    const ok = await this.limiter.acquire(priority);
    if (!ok) return null; // skipped (low priority, budget busy)
    const qs = new URLSearchParams({ ...params, apikey: this.apiKey });
    const res = await fetch(`${REST}${path}?${qs}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.status === 'error') {
      const msg = data.message || `HTTP ${res.status}`;
      if (isRateLimitError(msg) || res.status === 429) {
        this.limiter.markExhausted();
        if (priority === 'high') {
          // wait for the next free slot and try once more
          const again = await this.limiter.acquire('high');
          if (again) {
            const r2 = await fetch(`${REST}${path}?${qs}`);
            const d2 = await r2.json().catch(() => ({}));
            if (r2.ok && d2.status !== 'error') return d2;
          }
        }
        throw new Error('Twelve Data free-plan limit reached (8 requests/minute). Retrying shortly…');
      }
      if (isPlanError(msg) && params.symbol) {
        this.markPaid(params.symbol);
        throw new Error(`PAID_PLAN: ${params.symbol} is only available on a paid Twelve Data plan (Grow or higher).`);
      }
      throw new Error(`Twelve Data: ${msg}`);
    }
    return data;
  }

  markPaid(symbol) {
    if (this.paidOnly.has(symbol)) return;
    this.paidOnly.add(symbol);
    this.searchCache.clear();
    try {
      fs.writeFileSync(PAID_FILE, JSON.stringify([...this.paidOnly]));
    } catch {
      /* ignore */
    }
  }

  // ---------- symbol search ----------

  async cachedRef(key, loader) {
    const hit = this.refCache.get(key);
    if (hit && Date.now() - hit.at < DAY_MS) return hit.list;
    const list = await loader();
    this.refCache.set(key, { at: Date.now(), list });
    return list;
  }

  toResult(rawSymbol, description, market, exchange) {
    return { symbol: `${this.id}:${rawSymbol}`, display: rawSymbol, description, market, exchange, paid: this.paidOnly.has(rawSymbol) };
  }

  async searchSymbols(query, market) {
    const q = query.trim().toUpperCase();

    if (market === 'all') {
      // Stock search costs an API credit, so only run it once at least 2 letters are typed
      const parts = await Promise.allSettled([
        this.searchSymbols(query, 'forex').then((r) => r.slice(0, q ? 12 : 4)),
        this.searchSymbols(query, 'commodities').then((r) => r.slice(0, q ? 12 : 4)),
        // skip the stock lookup (instead of waiting) when this minute's credits are used up
        (q.length >= 2 || !q) && (!q || this.searchCache.has(q) || this.limiter.available() > 0)
          ? this.searchSymbols(query, 'stocks').then((r) =>
              r.filter((s) => !q || s.display.toUpperCase().includes(q) || s.description.toUpperCase().includes(q)).slice(0, q ? 15 : 5),
            )
          : Promise.resolve([]),
      ]);
      return parts.flatMap((p) => (p.status === 'fulfilled' ? p.value : []));
    }

    if (market === 'forex') {
      const list = await this.cachedRef('forex', async () => (await this.request('/forex_pairs')).data);
      const pick = q
        ? list.filter((p) => p.symbol.replace('/', '').includes(q.replace('/', '')))
        : POPULAR.forex.map((s) => list.find((p) => p.symbol === s)).filter(Boolean);
      return pick
        .slice(0, 30)
        .map((p) => this.toResult(p.symbol, `${p.currency_base} / ${p.currency_quote}`, 'forex', 'Forex'));
    }

    if (market === 'commodities') {
      const list = await this.cachedRef('commodities', async () => {
        try {
          const data = (await this.request('/commodities')).data;
          return data?.length ? data : FALLBACK_COMMODITIES;
        } catch {
          return FALLBACK_COMMODITIES;
        }
      });
      const pick = q
        ? list.filter((c) => c.symbol.includes(q) || (c.name || '').toUpperCase().includes(q))
        : list;
      return pick.slice(0, 30).map((c) => this.toResult(c.symbol, c.name || c.description || c.symbol, 'commodities', 'Commodity'));
    }

    if (market === 'stocks') {
      if (!q) return POPULAR.stocks.map((s) => this.toResult(s, s, 'stocks', 'US'));
      const hit = this.searchCache.get(q);
      if (hit && Date.now() - hit.at < SEARCH_TTL) return hit.results;
      const data = (await this.request('/symbol_search', { symbol: q, outputsize: 30 })).data || [];
      const results = data
        .filter((s) => s.country === 'United States')
        .map((s) => this.toResult(s.symbol, s.instrument_name, 'stocks', s.exchange));
      this.searchCache.set(q, { at: Date.now(), results });
      return results;
    }

    return [];
  }

  // ---------- history ----------

  async getCandles(rawSymbol, tf, limit = 500, before) {
    if (this.paidOnly.has(rawSymbol)) {
      throw new Error(`PAID_PLAN: ${rawSymbol} is only available on a paid Twelve Data plan (Grow or higher).`);
    }
    const key = `${rawSymbol}|${tf}|${limit}|${before || ''}`;
    const hit = this.historyCache.get(key);
    // older pages never change, so they are cached for a long time
    const ttl = before ? 6 * 3600e3 : HISTORY_TTL[tf] || 60e3;
    if (hit && Date.now() - hit.at < ttl) return hit.candles;
    if (this.inflight.has(key)) return this.inflight.get(key);

    const p = (async () => {
      const data = await this.request('/time_series', {
        symbol: rawSymbol,
        interval: TF_MAP[tf],
        // pages of older data use the maximum size: every request costs one credit regardless of size
        outputsize: before ? 5000 : Math.min(tf === '3m' ? limit * 3 : limit, 5000),
        timezone: 'UTC',
        order: 'asc',
        ...(before ? { end_date: new Date((before - 1) * 1000).toISOString().slice(0, 19).replace('T', ' ') } : {}),
      });
      const candles = (data.values || []).map((v) => ({
        // datetime is "YYYY-MM-DD HH:MM:SS" or "YYYY-MM-DD" in UTC
        time: Math.floor(Date.parse(`${v.datetime.replace(' ', 'T')}${v.datetime.length > 10 ? '' : 'T00:00:00'}Z`) / 1000),
        open: Number(v.open),
        high: Number(v.high),
        low: Number(v.low),
        close: Number(v.close),
        volume: Number(v.volume || 0),
      }));
      candles.sort((a, b) => a.time - b.time);
      let clean = dropFlatRuns(isFxLike(rawSymbol) ? dropClosedMarket(candles, tf === '3m' ? '1m' : tf) : candles);
      if (tf === '3m') clean = aggregateCandles(clean, TIMEFRAMES['3m']);
      if (before) clean = clean.filter((c) => c.time < before);
      this.historyCache.set(key, { at: Date.now(), candles: clean });
      return clean;
    })();

    this.inflight.set(key, p);
    try {
      return await p;
    } finally {
      this.inflight.delete(key);
    }
  }

  // ---------- live ----------

  subscribe(rawSymbol, tf, onCandle) {
    if (this.paidOnly.has(rawSymbol)) return () => {};
    const agg = new TickAggregator(TIMEFRAMES[tf]);
    let active = true;

    // Seed with the latest historical candle so the live bar continues from it (uses cache when possible).
    this.getCandles(rawSymbol, tf, tf === '1d' ? 2 : 500)
      .then((c) => active && agg.seed(c[c.length - 1]))
      .catch(() => {});

    const listener = (price, tsSec) => {
      // no live candles while forex/metals are closed for the weekend
      if (isFxLike(rawSymbol) && tf !== '1w' && fxWeekendClosed(tsSec)) return;
      if (active) onCandle(agg.push(price, tsSec));
    };

    if (!this.listeners.has(rawSymbol)) this.listeners.set(rawSymbol, new Set());
    const set = this.listeners.get(rawSymbol);
    set.add(listener);
    if (set.size === 1) this.startUpstream(rawSymbol);

    return () => {
      active = false;
      set.delete(listener);
      if (set.size === 0) {
        this.listeners.delete(rawSymbol);
        this.stopUpstream(rawSymbol);
      }
    };
  }

  emitPrice(rawSymbol, price, tsSec) {
    const set = this.listeners.get(rawSymbol);
    if (!set || !Number.isFinite(price)) return;
    for (const fn of set) fn(price, tsSec);
  }

  startUpstream(rawSymbol) {
    if (this.useWebSocket) {
      this.wsSymbols.add(rawSymbol);
      this.ensureWs();
      if (this.wsReady) this.wsSend({ action: 'subscribe', params: { symbols: rawSymbol } });
      // If the websocket can't confirm this symbol within 10s (blocked, plan limits…), poll it instead.
      setTimeout(() => {
        if (this.listeners.has(rawSymbol) && this.wsSymbols.has(rawSymbol) && !this.wsConfirmed.has(rawSymbol)) {
          this.wsSymbols.delete(rawSymbol);
          this.addPolling(rawSymbol);
          if (this.wsSymbols.size === 0) this.closeWs();
        }
      }, 10000);
    } else {
      this.addPolling(rawSymbol);
    }
  }

  stopUpstream(rawSymbol) {
    this.wsConfirmed.delete(rawSymbol);
    if (this.wsSymbols.delete(rawSymbol) && this.wsReady) {
      this.wsSend({ action: 'unsubscribe', params: { symbols: rawSymbol } });
    }
    this.removePolling(rawSymbol);
    if (this.wsSymbols.size === 0) this.closeWs();
  }

  // --- websocket (works on paid plans / trial symbols) ---

  ensureWs() {
    if (this.ws) return;
    const ws = new WebSocket(`${WS}?apikey=${this.apiKey}`);
    this.ws = ws;

    ws.on('open', () => {
      this.wsReady = true;
      if (this.wsSymbols.size) {
        this.wsSend({ action: 'subscribe', params: { symbols: [...this.wsSymbols].join(',') } });
      }
      this.heartbeat = setInterval(() => this.wsSend({ action: 'heartbeat' }), 10000);
    });

    ws.on('message', (buf) => {
      let msg;
      try {
        msg = JSON.parse(buf.toString());
      } catch {
        return;
      }
      if (msg.event === 'price') {
        this.emitPrice(msg.symbol, Number(msg.price), Number(msg.timestamp) || Math.floor(Date.now() / 1000));
      } else if (msg.event === 'subscribe-status') {
        for (const ok of msg.success || []) this.wsConfirmed.add(ok.symbol);
        // Symbols your plan can't stream fall back to REST polling.
        for (const f of msg.fails || []) {
          const sym = f.symbol;
          this.wsSymbols.delete(sym);
          if (this.listeners.has(sym)) this.addPolling(sym);
        }
      }
    });

    ws.on('error', (err) => console.error('[TwelveData] ws error:', err.message));

    ws.on('close', () => {
      clearInterval(this.heartbeat);
      this.ws = null;
      this.wsReady = false;
      if (this.wsSymbols.size) setTimeout(() => this.wsSymbols.size && this.ensureWs(), 5000);
    });
  }

  wsSend(obj) {
    if (this.ws && this.wsReady) this.ws.send(JSON.stringify(obj));
  }

  closeWs() {
    if (!this.ws) return;
    clearInterval(this.heartbeat);
    const ws = this.ws;
    this.ws = null;
    this.wsReady = false;
    try {
      ws.close();
    } catch {
      /* ignore */
    }
  }

  // --- REST polling: one request per tick, rotating through symbols, within the credit budget ---

  addPolling(rawSymbol) {
    if (!this.pollSymbols.includes(rawSymbol)) {
      this.pollSymbols.push(rawSymbol);
      console.log(`[TwelveData] polling ${rawSymbol} (one request every ${this.pollEveryMs / 1000}s shared by ${this.pollSymbols.length} symbol(s))`);
    }
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => this.pollTick(), this.pollEveryMs);
      this.pollTick();
    }
  }

  removePolling(rawSymbol) {
    this.pollSymbols = this.pollSymbols.filter((s) => s !== rawSymbol);
    if (!this.pollSymbols.length && this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async pollTick() {
    if (!this.pollSymbols.length) return;
    const sym = this.pollSymbols[this.pollIdx % this.pollSymbols.length];
    this.pollIdx += 1;
    try {
      const data = await this.request('/price', { symbol: sym }, 'low');
      if (data) this.emitPrice(sym, Number(data.price), Math.floor(Date.now() / 1000));
    } catch (err) {
      if (!isRateLimitError(err.message)) console.error(`[TwelveData] poll ${sym}:`, err.message);
    }
  }
}
