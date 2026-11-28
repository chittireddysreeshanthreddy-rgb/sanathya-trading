// Indicator maths + metadata.
// calc(bars, params) returns { outputKey: number[] } aligned with bars (NaN = no value yet).

// ---------- building blocks ----------

export function sma(src, n) {
  const out = new Array(src.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    sum += src[i];
    if (i >= n) sum -= src[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

export function ema(src, n) {
  const out = new Array(src.length).fill(NaN);
  const k = 2 / (n + 1);
  let prev = NaN;
  let start = 0;
  while (start < src.length && Number.isNaN(src[start])) start++;
  for (let i = start; i < src.length; i++) {
    if (i - start < n - 1) continue;
    if (i - start === n - 1) {
      let s = 0;
      for (let j = i - n + 1; j <= i; j++) s += src[j];
      prev = s / n;
    } else prev = src[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder's smoothing (RMA) — used by RSI, ATR, ADX. */
export function rma(src, n) {
  const out = new Array(src.length).fill(NaN);
  let prev = NaN;
  let start = 0;
  while (start < src.length && Number.isNaN(src[start])) start++;
  for (let i = start; i < src.length; i++) {
    if (i - start < n - 1) continue;
    if (i - start === n - 1) {
      let s = 0;
      for (let j = i - n + 1; j <= i; j++) s += src[j];
      prev = s / n;
    } else prev = (prev * (n - 1) + src[i]) / n;
    out[i] = prev;
  }
  return out;
}

export function wma(src, n) {
  const out = new Array(src.length).fill(NaN);
  const denom = (n * (n + 1)) / 2;
  for (let i = n - 1; i < src.length; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += src[i - j] * (n - j);
    out[i] = s / denom;
  }
  return out;
}

function stdev(src, n) {
  const m = sma(src, n);
  return src.map((_, i) => {
    if (i < n - 1) return NaN;
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += (src[j] - m[i]) ** 2;
    return Math.sqrt(s / n);
  });
}

const highest = (src, n) => src.map((_, i) => (i < n - 1 ? NaN : Math.max(...src.slice(i - n + 1, i + 1))));
const lowest = (src, n) => src.map((_, i) => (i < n - 1 ? NaN : Math.min(...src.slice(i - n + 1, i + 1))));

function trueRange(bars) {
  return bars.map((b, i) => (i === 0 ? b.high - b.low : Math.max(b.high - b.low, Math.abs(b.high - bars[i - 1].close), Math.abs(b.low - bars[i - 1].close))));
}

const SOURCES = {
  close: (b) => b.close,
  open: (b) => b.open,
  high: (b) => b.high,
  low: (b) => b.low,
  hl2: (b) => (b.high + b.low) / 2,
  hlc3: (b) => (b.high + b.low + b.close) / 3,
  ohlc4: (b) => (b.open + b.high + b.low + b.close) / 4,
};
const src = (bars, key = 'close') => bars.map(SOURCES[key] || SOURCES.close);
const SOURCE_PARAM = { key: 'source', label: 'Source', type: 'select', options: Object.keys(SOURCES), default: 'close' };

// NaN-tolerant helpers (for series that start with NaN, e.g. RSI)
function smaNaN(src, n) {
  return src.map((_, i) => {
    if (i < n - 1) return NaN;
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) {
      if (!Number.isFinite(src[j])) return NaN;
      s += src[j];
    }
    return s / n;
  });
}
const winNaN = (src, n, fn) =>
  src.map((_, i) => {
    if (i < n - 1) return NaN;
    const w = src.slice(i - n + 1, i + 1);
    return w.every(Number.isFinite) ? fn(...w) : NaN;
  });
const highestNaN = (src, n) => winNaN(src, n, Math.max);
const lowestNaN = (src, n) => winNaN(src, n, Math.min);

function rsiCalc(s, n) {
  const up = s.map((v, i) => (i ? Math.max(v - s[i - 1], 0) : NaN));
  const dn = s.map((v, i) => (i ? Math.max(s[i - 1] - v, 0) : NaN));
  const au = rma(up, n);
  const ad = rma(dn, n);
  return au.map((u, i) => (ad[i] === 0 ? 100 : u === 0 ? 0 : 100 - 100 / (1 + u / ad[i])));
}

// ---------- definitions ----------
// outputs: { key, label, kind: line | histogram | dots, color, width }
// levels: horizontal reference lines for pane indicators

export const INDICATORS = {
  // ===== overlays on the price chart =====
  sma: {
    name: 'Moving Average (SMA)',
    short: 'SMA',
    overlay: true,
    params: [{ key: 'length', label: 'Length', default: 20, min: 1 }, SOURCE_PARAM],
    outputs: [{ key: 'ma', label: 'SMA', color: '#2962ff' }],
    calc: (b, p) => ({ ma: sma(src(b, p.source), p.length) }),
  },
  ema: {
    name: 'Exponential Moving Average (EMA)',
    short: 'EMA',
    overlay: true,
    params: [{ key: 'length', label: 'Length', default: 50, min: 1 }, SOURCE_PARAM],
    outputs: [{ key: 'ma', label: 'EMA', color: '#ff9800' }],
    calc: (b, p) => ({ ma: ema(src(b, p.source), p.length) }),
  },
  wma: {
    name: 'Weighted Moving Average (WMA)',
    short: 'WMA',
    overlay: true,
    params: [{ key: 'length', label: 'Length', default: 20, min: 1 }, SOURCE_PARAM],
    outputs: [{ key: 'ma', label: 'WMA', color: '#9c27b0' }],
    calc: (b, p) => ({ ma: wma(src(b, p.source), p.length) }),
  },
  vwap: {
    name: 'VWAP (daily)',
    short: 'VWAP',
    overlay: true,
    params: [],
    outputs: [{ key: 'vwap', label: 'VWAP', color: '#2196f3' }],
    calc(b) {
      let day = null;
      let pv = 0;
      let vol = 0;
      return {
        vwap: b.map((k) => {
          const d = Math.floor(k.time / 86400);
          if (d !== day) {
            day = d;
            pv = 0;
            vol = 0;
          }
          const tp = (k.high + k.low + k.close) / 3;
          pv += tp * (k.volume || 0);
          vol += k.volume || 0;
          return vol ? pv / vol : tp;
        }),
      };
    },
  },
  bb: {
    name: 'Bollinger Bands',
    short: 'BB',
    overlay: true,
    params: [
      { key: 'length', label: 'Length', default: 20, min: 1 },
      { key: 'mult', label: 'StdDev', default: 2, min: 0.1, step: 0.1 },
      SOURCE_PARAM,
    ],
    outputs: [
      { key: 'upper', label: 'Upper', color: '#f23645' },
      { key: 'basis', label: 'Basis', color: '#2962ff' },
      { key: 'lower', label: 'Lower', color: '#089981' },
    ],
    fills: [{ from: 'upper', to: 'lower', color: '#2962ff', alpha: 0.08 }],
    calc(b, p) {
      const s = src(b, p.source);
      const basis = sma(s, p.length);
      const sd = stdev(s, p.length);
      return { basis, upper: basis.map((v, i) => v + p.mult * sd[i]), lower: basis.map((v, i) => v - p.mult * sd[i]) };
    },
  },
  keltner: {
    name: 'Keltner Channels',
    short: 'KC',
    overlay: true,
    params: [
      { key: 'length', label: 'Length', default: 20, min: 1 },
      { key: 'mult', label: 'Multiplier', default: 2, min: 0.1, step: 0.1 },
    ],
    outputs: [
      { key: 'upper', label: 'Upper', color: '#2962ff' },
      { key: 'basis', label: 'Basis', color: '#787b86' },
      { key: 'lower', label: 'Lower', color: '#2962ff' },
    ],
    fills: [{ from: 'upper', to: 'lower', color: '#2962ff', alpha: 0.08 }],
    calc(b, p) {
      const basis = ema(src(b), p.length);
      const atr = rma(trueRange(b), p.length);
      return { basis, upper: basis.map((v, i) => v + p.mult * atr[i]), lower: basis.map((v, i) => v - p.mult * atr[i]) };
    },
  },
  donchian: {
    name: 'Donchian Channels',
    short: 'DC',
    overlay: true,
    params: [{ key: 'length', label: 'Length', default: 20, min: 1 }],
    outputs: [
      { key: 'upper', label: 'Upper', color: '#2962ff' },
      { key: 'basis', label: 'Basis', color: '#ff6d00' },
      { key: 'lower', label: 'Lower', color: '#2962ff' },
    ],
    fills: [{ from: 'upper', to: 'lower', color: '#2962ff', alpha: 0.08 }],
    calc(b, p) {
      const upper = highest(b.map((k) => k.high), p.length);
      const lower = lowest(b.map((k) => k.low), p.length);
      return { upper, lower, basis: upper.map((u, i) => (u + lower[i]) / 2) };
    },
  },
  supertrend: {
    name: 'Supertrend',
    short: 'Supertrend',
    overlay: true,
    params: [
      { key: 'length', label: 'ATR Length', default: 10, min: 1 },
      { key: 'mult', label: 'Factor', default: 3, min: 0.1, step: 0.1 },
    ],
    outputs: [{ key: 'st', label: 'Supertrend', color: '#089981', colorDown: '#f23645', width: 2 }],
    calc(b, p) {
      const atr = rma(trueRange(b), p.length);
      const st = new Array(b.length).fill(NaN);
      const dir = new Array(b.length).fill(1);
      let up = NaN;
      let dn = NaN;
      for (let i = 0; i < b.length; i++) {
        if (Number.isNaN(atr[i])) continue;
        const hl2 = (b[i].high + b[i].low) / 2;
        let nu = hl2 - p.mult * atr[i];
        let nd = hl2 + p.mult * atr[i];
        const prevClose = i ? b[i - 1].close : b[i].close;
        if (!Number.isNaN(up) && prevClose > up) nu = Math.max(nu, up);
        if (!Number.isNaN(dn) && prevClose < dn) nd = Math.min(nd, dn);
        const prevDir = i ? dir[i - 1] : 1;
        let d = prevDir;
        if (prevDir === -1 && b[i].close > dn) d = 1;
        else if (prevDir === 1 && b[i].close < up) d = -1;
        dir[i] = d;
        up = nu;
        dn = nd;
        st[i] = d === 1 ? up : dn;
      }
      return { st, __dir: dir };
    },
  },
  psar: {
    name: 'Parabolic SAR',
    short: 'SAR',
    overlay: true,
    params: [
      { key: 'start', label: 'Start', default: 0.02, min: 0.001, step: 0.01 },
      { key: 'inc', label: 'Increment', default: 0.02, min: 0.001, step: 0.01 },
      { key: 'max', label: 'Max', default: 0.2, min: 0.01, step: 0.01 },
    ],
    outputs: [{ key: 'sar', label: 'SAR', kind: 'dots', color: '#2962ff' }],
    calc(b, p) {
      const out = new Array(b.length).fill(NaN);
      if (b.length < 2) return { sar: out };
      let up = b[1].close >= b[0].close;
      let sar = up ? b[0].low : b[0].high;
      let ep = up ? b[1].high : b[1].low;
      let af = p.start;
      for (let i = 1; i < b.length; i++) {
        sar += af * (ep - sar);
        if (up) {
          sar = Math.min(sar, b[i - 1].low, i > 1 ? b[i - 2].low : b[i - 1].low);
          if (b[i].low < sar) {
            up = false;
            sar = ep;
            ep = b[i].low;
            af = p.start;
          } else if (b[i].high > ep) {
            ep = b[i].high;
            af = Math.min(af + p.inc, p.max);
          }
        } else {
          sar = Math.max(sar, b[i - 1].high, i > 1 ? b[i - 2].high : b[i - 1].high);
          if (b[i].high > sar) {
            up = true;
            sar = ep;
            ep = b[i].high;
            af = p.start;
          } else if (b[i].low < ep) {
            ep = b[i].low;
            af = Math.min(af + p.inc, p.max);
          }
        }
        out[i] = sar;
      }
      return { sar: out };
    },
  },

  // ===== oscillators in their own pane =====
  rsi: {
    name: 'Relative Strength Index (RSI)',
    short: 'RSI',
    params: [{ key: 'length', label: 'Length', default: 14, min: 1 }, SOURCE_PARAM],
    outputs: [{ key: 'rsi', label: 'RSI', color: '#7e57c2' }],
    levels: [70, 50, 30],
    calc(b, p) {
      const s = src(b, p.source);
      const gain = s.map((v, i) => (i ? Math.max(v - s[i - 1], 0) : 0));
      const loss = s.map((v, i) => (i ? Math.max(s[i - 1] - v, 0) : 0));
      const ag = rma(gain.slice(1), p.length);
      const al = rma(loss.slice(1), p.length);
      return { rsi: [NaN, ...ag.map((g, i) => (al[i] === 0 ? 100 : 100 - 100 / (1 + g / al[i])))] };
    },
  },
  macd: {
    name: 'MACD',
    short: 'MACD',
    params: [
      { key: 'fast', label: 'Fast', default: 12, min: 1 },
      { key: 'slow', label: 'Slow', default: 26, min: 1 },
      { key: 'signal', label: 'Signal', default: 9, min: 1 },
      SOURCE_PARAM,
    ],
    outputs: [
      { key: 'hist', label: 'Histogram', kind: 'histogram', color: '#26a69a', colorDown: '#ef5350' },
      { key: 'macd', label: 'MACD', color: '#2962ff' },
      { key: 'signal', label: 'Signal', color: '#ff6d00' },
    ],
    levels: [0],
    calc(b, p) {
      const s = src(b, p.source);
      const f = ema(s, p.fast);
      const sl = ema(s, p.slow);
      const macd = f.map((v, i) => v - sl[i]);
      const signal = ema(macd, p.signal);
      return { macd, signal, hist: macd.map((v, i) => v - signal[i]) };
    },
  },
  stoch: {
    name: 'Stochastic',
    short: 'Stoch',
    params: [
      { key: 'k', label: '%K Length', default: 14, min: 1 },
      { key: 'smooth', label: '%K Smoothing', default: 1, min: 1 },
      { key: 'd', label: '%D Smoothing', default: 3, min: 1 },
    ],
    outputs: [
      { key: 'k', label: '%K', color: '#2962ff' },
      { key: 'd', label: '%D', color: '#ff6d00' },
    ],
    levels: [80, 50, 20],
    calc(b, p) {
      const hh = highest(b.map((x) => x.high), p.k);
      const ll = lowest(b.map((x) => x.low), p.k);
      const raw = b.map((x, i) => (hh[i] === ll[i] ? 50 : ((x.close - ll[i]) / (hh[i] - ll[i])) * 100));
      const k = sma(raw.map((v) => (Number.isNaN(v) ? 0 : v)), p.smooth).map((v, i) => (Number.isNaN(raw[i]) ? NaN : v));
      return { k, d: sma(k.map((v) => (Number.isNaN(v) ? 0 : v)), p.d).map((v, i) => (i < p.k + p.smooth + p.d - 3 ? NaN : v)) };
    },
  },
  atr: {
    name: 'Average True Range (ATR)',
    short: 'ATR',
    params: [{ key: 'length', label: 'Length', default: 14, min: 1 }],
    outputs: [{ key: 'atr', label: 'ATR', color: '#f23645' }],
    calc: (b, p) => ({ atr: rma(trueRange(b), p.length) }),
  },
  cci: {
    name: 'Commodity Channel Index (CCI)',
    short: 'CCI',
    params: [{ key: 'length', label: 'Length', default: 20, min: 1 }],
    outputs: [{ key: 'cci', label: 'CCI', color: '#2196f3' }],
    levels: [100, 0, -100],
    calc(b, p) {
      const tp = src(b, 'hlc3');
      const m = sma(tp, p.length);
      return {
        cci: tp.map((v, i) => {
          if (i < p.length - 1) return NaN;
          let md = 0;
          for (let j = i - p.length + 1; j <= i; j++) md += Math.abs(tp[j] - m[i]);
          md /= p.length;
          return md ? (v - m[i]) / (0.015 * md) : 0;
        }),
      };
    },
  },
  adx: {
    name: 'ADX / DMI',
    short: 'ADX',
    params: [{ key: 'length', label: 'Length', default: 14, min: 1 }],
    outputs: [
      { key: 'adx', label: 'ADX', color: '#ff6d00', width: 2 },
      { key: 'plus', label: '+DI', color: '#089981' },
      { key: 'minus', label: '-DI', color: '#f23645' },
    ],
    levels: [25],
    calc(b, p) {
      const n = p.length;
      const plusDM = b.map((x, i) => {
        if (!i) return 0;
        const u = x.high - b[i - 1].high;
        const d = b[i - 1].low - x.low;
        return u > d && u > 0 ? u : 0;
      });
      const minusDM = b.map((x, i) => {
        if (!i) return 0;
        const u = x.high - b[i - 1].high;
        const d = b[i - 1].low - x.low;
        return d > u && d > 0 ? d : 0;
      });
      const tr = rma(trueRange(b), n);
      const plus = rma(plusDM, n).map((v, i) => (100 * v) / tr[i]);
      const minus = rma(minusDM, n).map((v, i) => (100 * v) / tr[i]);
      const dx = plus.map((v, i) => (v + minus[i] ? (100 * Math.abs(v - minus[i])) / (v + minus[i]) : 0));
      return { plus, minus, adx: rma(dx, n) };
    },
  },
  obv: {
    name: 'On Balance Volume (OBV)',
    short: 'OBV',
    params: [],
    outputs: [{ key: 'obv', label: 'OBV', color: '#2962ff' }],
    calc(b) {
      let v = 0;
      return { obv: b.map((x, i) => (i ? (v += x.close > b[i - 1].close ? x.volume : x.close < b[i - 1].close ? -x.volume : 0) : (v = 0))) };
    },
  },
  willr: {
    name: 'Williams %R',
    short: '%R',
    params: [{ key: 'length', label: 'Length', default: 14, min: 1 }],
    outputs: [{ key: 'r', label: '%R', color: '#7e57c2' }],
    levels: [-20, -50, -80],
    calc(b, p) {
      const hh = highest(b.map((x) => x.high), p.length);
      const ll = lowest(b.map((x) => x.low), p.length);
      return { r: b.map((x, i) => (hh[i] === ll[i] ? -50 : ((hh[i] - x.close) / (hh[i] - ll[i])) * -100)) };
    },
  },
  mfi: {
    name: 'Money Flow Index (MFI)',
    short: 'MFI',
    params: [{ key: 'length', label: 'Length', default: 14, min: 1 }],
    outputs: [{ key: 'mfi', label: 'MFI', color: '#7e57c2' }],
    levels: [80, 50, 20],
    calc(b, p) {
      const tp = src(b, 'hlc3');
      const n = p.length;
      return {
        mfi: tp.map((_, i) => {
          if (i < n) return NaN;
          let pos = 0;
          let neg = 0;
          for (let j = i - n + 1; j <= i; j++) {
            const flow = tp[j] * (b[j].volume || 0);
            if (tp[j] > tp[j - 1]) pos += flow;
            else if (tp[j] < tp[j - 1]) neg += flow;
          }
          return neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
        }),
      };
    },
  },
  roc: {
    name: 'Rate of Change (ROC)',
    short: 'ROC',
    params: [{ key: 'length', label: 'Length', default: 9, min: 1 }, SOURCE_PARAM],
    outputs: [{ key: 'roc', label: 'ROC', color: '#2196f3' }],
    levels: [0],
    calc(b, p) {
      const s = src(b, p.source);
      return { roc: s.map((v, i) => (i < p.length ? NaN : ((v - s[i - p.length]) / s[i - p.length]) * 100)) };
    },
  },

  // ===== more overlays =====
  hma: {
    name: 'Hull Moving Average',
    short: 'HMA',
    overlay: true,
    params: [{ key: 'length', label: 'Length', default: 9, min: 2 }, SOURCE_PARAM],
    outputs: [{ key: 'ma', label: 'HMA', color: '#00bcd4', width: 2 }],
    calc(b, p) {
      const s = src(b, p.source);
      const half = wma(s, Math.max(1, Math.round(p.length / 2)));
      const full = wma(s, p.length);
      return { ma: wma(half.map((v, i) => 2 * v - full[i]), Math.max(1, Math.round(Math.sqrt(p.length)))) };
    },
  },
  dema: {
    name: 'Double EMA (DEMA)',
    short: 'DEMA',
    overlay: true,
    params: [{ key: 'length', label: 'Length', default: 9, min: 1 }, SOURCE_PARAM],
    outputs: [{ key: 'ma', label: 'DEMA', color: '#43a047' }],
    calc(b, p) {
      const e1 = ema(src(b, p.source), p.length);
      const e2 = ema(e1, p.length);
      return { ma: e1.map((v, i) => 2 * v - e2[i]) };
    },
  },
  tema: {
    name: 'Triple EMA (TEMA)',
    short: 'TEMA',
    overlay: true,
    params: [{ key: 'length', label: 'Length', default: 9, min: 1 }, SOURCE_PARAM],
    outputs: [{ key: 'ma', label: 'TEMA', color: '#e91e63' }],
    calc(b, p) {
      const e1 = ema(src(b, p.source), p.length);
      const e2 = ema(e1, p.length);
      const e3 = ema(e2, p.length);
      return { ma: e1.map((v, i) => 3 * v - 3 * e2[i] + e3[i]) };
    },
  },
  vwma: {
    name: 'Volume Weighted MA (VWMA)',
    short: 'VWMA',
    overlay: true,
    params: [{ key: 'length', label: 'Length', default: 20, min: 1 }, SOURCE_PARAM],
    outputs: [{ key: 'ma', label: 'VWMA', color: '#795548' }],
    calc(b, p) {
      const s = src(b, p.source);
      const pv = sma(s.map((v, i) => v * (b[i].volume || 0)), p.length);
      const vv = sma(b.map((k) => k.volume || 0), p.length);
      return { ma: pv.map((v, i) => (vv[i] ? v / vv[i] : NaN)) };
    },
  },
  envelopes: {
    name: 'Envelopes',
    short: 'Env',
    overlay: true,
    params: [
      { key: 'length', label: 'Length', default: 20, min: 1 },
      { key: 'percent', label: 'Percent', default: 10, min: 0.1, step: 0.1 },
      SOURCE_PARAM,
    ],
    outputs: [
      { key: 'upper', label: 'Upper', color: '#f23645' },
      { key: 'basis', label: 'Basis', color: '#ff6d00' },
      { key: 'lower', label: 'Lower', color: '#2962ff' },
    ],
    fills: [{ from: 'upper', to: 'lower', color: '#2962ff', alpha: 0.06 }],
    calc(b, p) {
      const basis = sma(src(b, p.source), p.length);
      const k = p.percent / 100;
      return { basis, upper: basis.map((v) => v * (1 + k)), lower: basis.map((v) => v * (1 - k)) };
    },
  },
  ichimoku: {
    name: 'Ichimoku Cloud',
    short: 'Ichimoku',
    overlay: true,
    params: [
      { key: 'conversion', label: 'Conversion Line Length', default: 9, min: 1 },
      { key: 'base', label: 'Base Line Length', default: 26, min: 1 },
      { key: 'spanB', label: 'Leading Span B Length', default: 52, min: 1 },
      { key: 'displacement', label: 'Lagging Span (displacement)', default: 26, min: 1 },
    ],
    outputs: [
      { key: 'conv', label: 'Conversion', color: '#2962ff' },
      { key: 'base', label: 'Base', color: '#b71c1c' },
      { key: 'lag', label: 'Lagging Span', color: '#43a047', offset: -25 },
      { key: 'spanA', label: 'Lead 1', color: '#a5d6a7', offset: 25 },
      { key: 'spanB', label: 'Lead 2', color: '#ef9a9a', offset: 25 },
    ],
    fills: [{ from: 'spanA', to: 'spanB', color: '#43a047', colorDown: '#f23645', alpha: 0.12 }],
    calc(b, p) {
      const mid = (n) => {
        const hi = highest(b.map((k) => k.high), n);
        const lo = lowest(b.map((k) => k.low), n);
        return hi.map((v, i) => (v + lo[i]) / 2);
      };
      const conv = mid(p.conversion);
      const base = mid(p.base);
      return { conv, base, lag: b.map((k) => k.close), spanA: conv.map((v, i) => (v + base[i]) / 2), spanB: mid(p.spanB) };
    },
  },
  pivots: {
    name: 'Pivot Points Standard',
    short: 'Pivots',
    overlay: true,
    params: [{ key: 'period', label: 'Pivots Timeframe', type: 'select', options: ['Auto', 'Day', 'Week', 'Month', 'Year'], default: 'Auto' }],
    outputs: [
      { key: 'r3', label: 'R3', color: '#f23645' },
      { key: 'r2', label: 'R2', color: '#f23645' },
      { key: 'r1', label: 'R1', color: '#f23645' },
      { key: 'p', label: 'P', color: '#ff9800', width: 2 },
      { key: 's1', label: 'S1', color: '#089981' },
      { key: 's2', label: 'S2', color: '#089981' },
      { key: 's3', label: 'S3', color: '#089981' },
    ],
    calc(b, p) {
      const n = b.length;
      const keys = ['r3', 'r2', 'r1', 'p', 's1', 's2', 's3'];
      const out = Object.fromEntries(keys.map((k) => [k, new Array(n).fill(NaN)]));
      if (n < 2) return out;
      const step = b[n - 1].time - b[n - 2].time;
      let period = p.period;
      if (period === 'Auto') period = step < 86400 ? 'Day' : step < 604800 ? 'Month' : 'Year';
      // bar times are already shifted to local time, so the UTC getters give local dates
      const keyOf = (t) => {
        const d = new Date(t * 1000);
        if (period === 'Day') return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
        if (period === 'Week') return String(Math.floor((t / 86400 + 3) / 7)); // weeks start Monday
        if (period === 'Month') return `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
        return String(d.getUTCFullYear());
      };
      let curKey = null;
      let prev = null; // { h, l, c } of the previous period
      let acc = null;
      let lv = null;
      for (let i = 0; i < n; i++) {
        const k = keyOf(b[i].time);
        if (k !== curKey) {
          if (acc) prev = acc;
          acc = { h: b[i].high, l: b[i].low, c: b[i].close };
          curKey = k;
          if (prev) {
            const P = (prev.h + prev.l + prev.c) / 3;
            const r = prev.h - prev.l;
            lv = { p: P, r1: 2 * P - prev.l, s1: 2 * P - prev.h, r2: P + r, s2: P - r, r3: prev.h + 2 * (P - prev.l), s3: prev.l - 2 * (prev.h - P) };
          }
          continue; // gap at the start of each period, so the levels are drawn as separate steps
        }
        acc.h = Math.max(acc.h, b[i].high);
        acc.l = Math.min(acc.l, b[i].low);
        acc.c = b[i].close;
        if (lv) for (const key of keys) out[key][i] = lv[key];
      }
      return out;
    },
  },
  zigzag: {
    name: 'ZigZag',
    short: 'ZigZag',
    overlay: true,
    params: [
      { key: 'deviation', label: 'Price deviation %', default: 5, min: 0.1, step: 0.1 },
      { key: 'depth', label: 'Pivot legs (bars)', default: 10, min: 2 },
    ],
    outputs: [{ key: 'zz', label: 'ZigZag', color: '#2962ff', width: 2 }],
    calc(b, p) {
      const n = b.length;
      const out = new Array(n).fill(NaN);
      if (n < 3) return { zz: out };
      const piv = [{ i: 0, v: b[0].close, high: null }];
      let dir = 0; // 1 = up leg, -1 = down leg
      for (let i = 1; i < n; i++) {
        const last = piv[piv.length - 1];
        const hi = b[i].high;
        const lo = b[i].low;
        if (dir >= 0 && hi >= last.v && (dir === 1 || hi >= last.v * (1 + p.deviation / 100))) {
          if (dir === 1) Object.assign(last, { i, v: hi });
          else piv.push({ i, v: hi });
          dir = 1;
        } else if (dir <= 0 && lo <= last.v && (dir === -1 || lo <= last.v * (1 - p.deviation / 100))) {
          if (dir === -1) Object.assign(last, { i, v: lo });
          else piv.push({ i, v: lo });
          dir = -1;
        } else if (dir === 1 && lo <= last.v * (1 - p.deviation / 100) && i - last.i >= Math.min(p.depth, 2)) {
          piv.push({ i, v: lo });
          dir = -1;
        } else if (dir === -1 && hi >= last.v * (1 + p.deviation / 100) && i - last.i >= Math.min(p.depth, 2)) {
          piv.push({ i, v: hi });
          dir = 1;
        }
      }
      // straight lines between the pivots
      for (let k = 1; k < piv.length; k++) {
        const a = piv[k - 1];
        const c = piv[k];
        for (let i = a.i; i <= c.i; i++) out[i] = a.v + ((c.v - a.v) * (i - a.i)) / Math.max(1, c.i - a.i);
      }
      return { zz: out };
    },
  },

  // ===== more oscillators (own pane) =====
  stochrsi: {
    name: 'Stochastic RSI',
    short: 'Stoch RSI',
    params: [
      { key: 'k', label: 'K', default: 3, min: 1 },
      { key: 'd', label: 'D', default: 3, min: 1 },
      { key: 'rsi', label: 'RSI Length', default: 14, min: 1 },
      { key: 'stoch', label: 'Stochastic Length', default: 14, min: 1 },
      SOURCE_PARAM,
    ],
    outputs: [
      { key: 'k', label: 'K', color: '#2962ff' },
      { key: 'd', label: 'D', color: '#ff6d00' },
    ],
    levels: [80, 20],
    calc(b, p) {
      const r = rsiCalc(src(b, p.source), p.rsi);
      const hi = highestNaN(r, p.stoch);
      const lo = lowestNaN(r, p.stoch);
      const raw = r.map((v, i) => (hi[i] - lo[i] ? ((v - lo[i]) / (hi[i] - lo[i])) * 100 : NaN));
      const k = smaNaN(raw, p.k);
      return { k, d: smaNaN(k, p.d) };
    },
  },
  ao: {
    name: 'Awesome Oscillator',
    short: 'AO',
    params: [],
    outputs: [{ key: 'ao', label: 'AO', kind: 'histogram', color: '#089981', colorDown: '#f23645' }],
    levels: [0],
    calc(b) {
      const m = b.map((k) => (k.high + k.low) / 2);
      const f = sma(m, 5);
      const sl = sma(m, 34);
      const ao = f.map((v, i) => v - sl[i]);
      return { ao, __up: ao.map((v, i) => i > 0 && v >= ao[i - 1]) };
    },
  },
  momentum: {
    name: 'Momentum',
    short: 'Mom',
    params: [{ key: 'length', label: 'Length', default: 10, min: 1 }, SOURCE_PARAM],
    outputs: [{ key: 'mom', label: 'Momentum', color: '#2962ff' }],
    levels: [0],
    calc(b, p) {
      const s = src(b, p.source);
      return { mom: s.map((v, i) => (i < p.length ? NaN : v - s[i - p.length])) };
    },
  },
  trix: {
    name: 'TRIX',
    short: 'TRIX',
    params: [{ key: 'length', label: 'Length', default: 18, min: 1 }],
    outputs: [{ key: 'trix', label: 'TRIX', color: '#f23645' }],
    levels: [0],
    calc(b, p) {
      const l = b.map((k) => Math.log(k.close));
      const e = ema(ema(ema(l, p.length), p.length), p.length);
      return { trix: e.map((v, i) => (i ? (v - e[i - 1]) * 10000 : NaN)) };
    },
  },
  cmf: {
    name: 'Chaikin Money Flow',
    short: 'CMF',
    params: [{ key: 'length', label: 'Length', default: 20, min: 1 }],
    outputs: [{ key: 'cmf', label: 'CMF', color: '#43a047' }],
    levels: [0],
    calc(b, p) {
      const mfv = b.map((k) => (k.high === k.low ? 0 : ((k.close - k.low - (k.high - k.close)) / (k.high - k.low)) * (k.volume || 0)));
      const a = sma(mfv, p.length);
      const v = sma(b.map((k) => k.volume || 0), p.length);
      return { cmf: a.map((x, i) => (v[i] ? x / v[i] : NaN)) };
    },
  },
  aroon: {
    name: 'Aroon',
    short: 'Aroon',
    params: [{ key: 'length', label: 'Length', default: 14, min: 1 }],
    outputs: [
      { key: 'up', label: 'Aroon Up', color: '#ff6d00' },
      { key: 'down', label: 'Aroon Down', color: '#2962ff' },
    ],
    calc(b, p) {
      const n = p.length;
      const up = new Array(b.length).fill(NaN);
      const down = new Array(b.length).fill(NaN);
      for (let i = n; i < b.length; i++) {
        let hi = i;
        let lo = i;
        for (let j = i - n; j <= i; j++) {
          if (b[j].high >= b[hi].high) hi = j;
          if (b[j].low <= b[lo].low) lo = j;
        }
        up[i] = (100 * (n - (i - hi))) / n;
        down[i] = (100 * (n - (i - lo))) / n;
      }
      return { up, down };
    },
  },
  ad: {
    name: 'Accumulation/Distribution',
    short: 'A/D',
    params: [],
    outputs: [{ key: 'ad', label: 'A/D', color: '#9c27b0' }],
    calc(b) {
      let acc = 0;
      return {
        ad: b.map((k) => {
          acc += k.high === k.low ? 0 : ((k.close - k.low - (k.high - k.close)) / (k.high - k.low)) * (k.volume || 0);
          return acc;
        }),
      };
    },
  },
  uo: {
    name: 'Ultimate Oscillator',
    short: 'UO',
    params: [
      { key: 'fast', label: 'Fast', default: 7, min: 1 },
      { key: 'middle', label: 'Middle', default: 14, min: 1 },
      { key: 'slow', label: 'Slow', default: 28, min: 1 },
    ],
    outputs: [{ key: 'uo', label: 'UO', color: '#f23645' }],
    levels: [70, 30],
    calc(b, p) {
      const bp = b.map((k, i) => k.close - Math.min(k.low, i ? b[i - 1].close : k.low));
      const tr = trueRange(b);
      const avg = (n) => {
        const a = sma(bp, n);
        const t = sma(tr, n);
        return a.map((v, i) => (t[i] ? v / t[i] : NaN));
      };
      const f = avg(p.fast);
      const m = avg(p.middle);
      const s = avg(p.slow);
      return { uo: f.map((v, i) => (100 * (4 * v + 2 * m[i] + s[i])) / 7) };
    },
  },
  hv: {
    name: 'Historical Volatility',
    short: 'HV',
    params: [{ key: 'length', label: 'Length', default: 10, min: 2 }],
    outputs: [{ key: 'hv', label: 'HV', color: '#2962ff' }],
    calc(b, p) {
      const r = b.map((k, i) => (i ? Math.log(k.close / b[i - 1].close) : NaN));
      const n = b.length;
      const step = n > 1 ? b[n - 1].time - b[n - 2].time : 86400;
      // annualise: 365 periods a day-equivalent (crypto/24h markets), scaled by bar length
      const perYear = (365 * 86400) / Math.max(60, step);
      const out = new Array(n).fill(NaN);
      for (let i = p.length; i < n; i++) {
        const w = r.slice(i - p.length + 1, i + 1);
        const m = w.reduce((a, c) => a + c, 0) / w.length;
        const sd = Math.sqrt(w.reduce((a, c) => a + (c - m) ** 2, 0) / (w.length - 1));
        out[i] = 100 * sd * Math.sqrt(perYear);
      }
      return { hv: out };
    },
  },
  chop: {
    name: 'Choppiness Index',
    short: 'CHOP',
    params: [{ key: 'length', label: 'Length', default: 14, min: 2 }],
    outputs: [{ key: 'chop', label: 'CHOP', color: '#2962ff' }],
    levels: [61.8, 38.2],
    calc(b, p) {
      const tr = trueRange(b);
      const hi = highest(b.map((k) => k.high), p.length);
      const lo = lowest(b.map((k) => k.low), p.length);
      return {
        chop: b.map((_, i) => {
          if (i < p.length) return NaN;
          let s = 0;
          for (let j = i - p.length + 1; j <= i; j++) s += tr[j];
          return hi[i] - lo[i] ? (100 * Math.log10(s / (hi[i] - lo[i]))) / Math.log10(p.length) : NaN;
        }),
      };
    },
  },
  fisher: {
    name: 'Fisher Transform',
    short: 'Fisher',
    params: [{ key: 'length', label: 'Length', default: 9, min: 2 }],
    outputs: [
      { key: 'fisher', label: 'Fisher', color: '#2962ff' },
      { key: 'trigger', label: 'Trigger', color: '#ff6d00' },
    ],
    levels: [1.5, 0, -1.5],
    calc(b, p) {
      const hl = b.map((k) => (k.high + k.low) / 2);
      const hi = highest(hl, p.length);
      const lo = lowest(hl, p.length);
      const fisher = new Array(b.length).fill(NaN);
      let val = 0;
      let f = 0;
      for (let i = p.length - 1; i < b.length; i++) {
        const range = hi[i] - lo[i] || 1e-9;
        val = Math.max(-0.999, Math.min(0.999, 0.66 * ((hl[i] - lo[i]) / range - 0.5) + 0.67 * val));
        f = 0.5 * Math.log((1 + val) / (1 - val)) + 0.5 * f;
        fisher[i] = f;
      }
      return { fisher, trigger: fisher.map((v, i) => (i ? fisher[i - 1] : NaN)) };
    },
  },
  bop: {
    name: 'Balance of Power',
    short: 'BOP',
    params: [],
    outputs: [{ key: 'bop', label: 'BOP', kind: 'histogram', color: '#089981', colorDown: '#f23645' }],
    levels: [0],
    calc: (b) => ({ bop: b.map((k) => (k.high === k.low ? 0 : (k.close - k.open) / (k.high - k.low))) }),
  },
  efi: {
    name: 'Elder Force Index',
    short: 'EFI',
    params: [{ key: 'length', label: 'Length', default: 13, min: 1 }],
    outputs: [{ key: 'efi', label: 'EFI', color: '#f23645' }],
    levels: [0],
    calc: (b, p) => ({ efi: ema(b.map((k, i) => (i ? (k.close - b[i - 1].close) * (k.volume || 0) : NaN)), p.length) }),
  },
  cmo: {
    name: 'Chande Momentum Oscillator',
    short: 'CMO',
    params: [{ key: 'length', label: 'Length', default: 9, min: 1 }, SOURCE_PARAM],
    outputs: [{ key: 'cmo', label: 'CMO', color: '#2962ff' }],
    levels: [50, 0, -50],
    calc(b, p) {
      const s = src(b, p.source);
      return {
        cmo: s.map((_, i) => {
          if (i < p.length) return NaN;
          let up = 0;
          let dn = 0;
          for (let j = i - p.length + 1; j <= i; j++) {
            const d = s[j] - s[j - 1];
            if (d > 0) up += d;
            else dn -= d;
          }
          return up + dn ? (100 * (up - dn)) / (up + dn) : 0;
        }),
      };
    },
  },
};

export const OVERLAY_COLORS = ['#2962ff', '#ff9800', '#e91e63', '#00bcd4', '#9c27b0', '#4caf50', '#ffeb3b', '#f23645'];

export function defaultParams(type) {
  return Object.fromEntries(INDICATORS[type].params.map((p) => [p.key, p.default]));
}

export function instanceLabel(inst) {
  const def = INDICATORS[inst.type];
  const vals = def.params.map((p) => inst.params[p.key]).filter((v) => v !== 'close');
  return `${def.short}${vals.length ? ` ${vals.join(' ')}` : ''}`;
}
