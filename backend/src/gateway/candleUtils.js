// Unified timeframes used everywhere in the app.
export const TIMEFRAMES = {
  '1m': 60,
  '3m': 180,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
  '1w': 604800,
};

const WEEK = 604800;
// Unix time 0 was a Thursday; shifting by 3 days makes weekly candles start on Monday (like TradingView)
const MONDAY_SHIFT = 3 * 86400;

export function isValidTimeframe(tf) {
  return Object.prototype.hasOwnProperty.call(TIMEFRAMES, tf);
}

/**
 * Start of the candle bucket that contains `ts` (unix seconds).
 * `offsetSec` shifts the day boundary, e.g. 19800 for IST midnight (NSE/MCX daily candles).
 */
export function bucketStart(ts, tfSec, offsetSec = 0) {
  const off = tfSec === WEEK ? offsetSec + MONDAY_SHIFT : offsetSec;
  return Math.floor((ts + off) / tfSec) * tfSec - off;
}

/** Merge smaller candles into bigger ones (used e.g. for 4h on Kite, which has no 4h interval). */
export function aggregateCandles(candles, tfSec, offsetSec = 0) {
  const out = [];
  for (const c of candles) {
    const t = bucketStart(c.time, tfSec, offsetSec);
    const last = out[out.length - 1];
    if (last && last.time === t) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
      last.volume += c.volume;
    } else {
      out.push({ ...c, time: t });
    }
  }
  return out;
}

/**
 * Builds live candles from individual price ticks (Twelve Data + Kite send ticks, not candles).
 * Seed it with the last historical candle so the live candle continues correctly.
 */
export class TickAggregator {
  constructor(tfSec, offsetSec = 0) {
    this.tfSec = tfSec;
    this.offsetSec = offsetSec;
    this.current = null;
  }

  seed(candle) {
    if (candle) this.current = { ...candle };
  }

  /** Returns the updated candle. */
  push(price, tsSec, volumeDelta = 0) {
    const t = bucketStart(tsSec, this.tfSec, this.offsetSec);
    if (!this.current || t > this.current.time) {
      const open = this.current ? this.current.close : price;
      this.current = {
        time: t,
        open,
        high: Math.max(open, price),
        low: Math.min(open, price),
        close: price,
        volume: volumeDelta,
      };
    } else if (t === this.current.time) {
      this.current.high = Math.max(this.current.high, price);
      this.current.low = Math.min(this.current.low, price);
      this.current.close = price;
      this.current.volume += volumeDelta;
    }
    // Ticks older than the current candle are ignored.
    return { ...this.current };
  }
}
