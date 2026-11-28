import { isValidTimeframe } from './candleUtils.js';

/**
 * Routes every request to the right data provider based on the symbol prefix:
 *   BINANCE:BTCUSDT  -> Binance
 *   TD:EUR/USD       -> Twelve Data (forex, US stocks, commodities)
 *   NSE:RELIANCE     -> Zerodha Kite (also BSE:, MCX:)
 * and shares one upstream feed between all browser tabs watching the same chart.
 */
export class MarketGateway {
  constructor(adapters) {
    this.adapters = adapters;
    this.byPrefix = new Map();
    for (const a of adapters) for (const p of a.prefixes || [a.id]) this.byPrefix.set(p, a);
    this.upstreams = new Map(); // "symbol|tf" -> { unsubscribe, count }
  }

  resolve(symbol) {
    if (typeof symbol !== 'string' || !symbol.includes(':')) throw new Error(`Invalid symbol "${symbol}"`);
    const idx = symbol.indexOf(':');
    const prefix = symbol.slice(0, idx).toUpperCase();
    const raw = symbol.slice(idx + 1);
    const adapter = this.byPrefix.get(prefix);
    if (!adapter) throw new Error(`No data provider for "${prefix}"`);
    if (!adapter.isEnabled()) throw new Error(`${adapter.name} is not configured`);
    return { adapter, arg: adapter.passFullSymbol ? `${prefix}:${raw}` : raw };
  }

  status() {
    return this.adapters.map((a) => a.status());
  }

  async search(query = '', market) {
    const all = !market || market === 'all';
    const adapters = this.adapters.filter(
      (a) => a.isEnabled() && (all ? a.isLoggedIn?.() ?? true : a.markets.includes(market)),
    );
    const results = await Promise.allSettled(adapters.map((a) => a.searchSymbols(query, all ? 'all' : market)));
    let out = [];
    const errors = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') out.push(...r.value);
      else if (!all) errors.push(`${adapters[i].name}: ${r.reason.message}`);
    });

    if (all) {
      // Best matches first: exact symbol, then prefix, then anywhere; ties keep market order
      const q = query.trim().toUpperCase().replace('/', '');
      const order = ['crypto', 'stocks', 'forex', 'commodities', 'india'];
      const score = (r) => {
        const sym = r.display.toUpperCase().replace('/', '');
        const desc = (r.description || '').toUpperCase();
        const base = !q ? 0 : sym === q ? 0 : sym.startsWith(q) ? 1 : sym.includes(q) ? 2 : desc.includes(q) ? 2.5 : 3;
        return base * 10 + Math.max(0, order.indexOf(r.market));
      };
      const seen = new Set();
      out = out
        .filter((r) => !seen.has(r.symbol) && seen.add(r.symbol))
        .sort((a, b) => score(a) - score(b))
        .slice(0, 60);
    }
    return { results: out, errors };
  }

  async getCandles(symbol, tf, limit, before) {
    if (!isValidTimeframe(tf)) throw new Error(`Invalid timeframe "${tf}"`);
    const { adapter, arg } = this.resolve(symbol);
    return adapter.getCandles(arg, tf, limit, before);
  }

  attachSocket(io) {
    this.io = io;
    io.on('connection', (socket) => {
      const mine = new Set();

      socket.on('subscribe', ({ symbol, tf } = {}) => {
        try {
          if (!isValidTimeframe(tf)) throw new Error(`Invalid timeframe "${tf}"`);
          const key = `${symbol}|${tf}`;
          if (mine.has(key)) return;
          this.retain(io, symbol, tf);
          mine.add(key);
          socket.join(key);
        } catch (err) {
          socket.emit('stream-error', { symbol, tf, message: err.message });
        }
      });

      socket.on('unsubscribe', ({ symbol, tf } = {}) => {
        const key = `${symbol}|${tf}`;
        if (!mine.delete(key)) return;
        socket.leave(key);
        this.release(key);
      });

      socket.on('disconnect', () => {
        for (const key of mine) this.release(key);
        mine.clear();
      });
    });
  }

  retain(io, symbol, tf) {
    const key = `${symbol}|${tf}`;
    const existing = this.upstreams.get(key);
    if (existing) {
      existing.count += 1;
      return existing;
    }
    const { adapter, arg } = this.resolve(symbol);
    const up = { unsubscribe: null, count: 1, listeners: new Set() };
    this.upstreams.set(key, up);
    try {
      up.unsubscribe = adapter.subscribe(arg, tf, (candle) => {
        io?.to(key).emit('candle', { symbol, tf, candle });
        for (const fn of up.listeners) fn(candle);
      });
    } catch (err) {
      this.upstreams.delete(key);
      throw err;
    }
    console.log(`[gateway] streaming ${key}`);
    return up;
  }

  /** Server-side price watching (used by email alerts); shares the stream with browsers. Returns a stop function. */
  watch(symbol, tf, fn) {
    const key = `${symbol}|${tf}`;
    const up = this.retain(this.io, symbol, tf);
    up.listeners.add(fn);
    return () => {
      up.listeners.delete(fn);
      this.release(key);
    };
  }

  release(key) {
    const up = this.upstreams.get(key);
    if (!up) return;
    up.count -= 1;
    if (up.count <= 0) {
      up.unsubscribe?.();
      this.upstreams.delete(key);
      console.log(`[gateway] stopped ${key}`);
    }
  }
}
