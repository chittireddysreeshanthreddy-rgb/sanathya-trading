import { CandlestickSeries, BarSeries, LineSeries, AreaSeries, BaselineSeries } from 'lightweight-charts';

// Same chart styles (and order) as TradingView's chart-type menu
export const CHART_TYPES = [
  { id: 'bars', name: 'Bars' },
  { id: 'candles', name: 'Candles' },
  { id: 'hollow', name: 'Hollow candles' },
  { id: 'heikin', name: 'Heikin Ashi' },
  { id: 'line', name: 'Line' },
  { id: 'area', name: 'Area' },
  { id: 'baseline', name: 'Baseline' },
];

export const DEFAULT_SETTINGS = {
  upColor: '#26a69a',
  downColor: '#ef5350',
  background: '#131722',
  grid: true,
  magnet: false,
  showVolume: true,
  showOHLC: true,
  scaleMode: 'normal', // normal | log | percent | indexed
  invertScale: false,
  lockRatio: false, // lock price to bar ratio
  lastPriceLine: true,
  countdown: true, // countdown to bar close under the last price
};

const priceFormat = (precision) => ({ priceFormat: { type: 'price', precision, minMove: 1 / 10 ** precision } });

export function createMainSeries(chart, type, s, precision) {
  const pf = priceFormat(precision);
  switch (type) {
    case 'bars':
      return chart.addSeries(BarSeries, { upColor: s.upColor, downColor: s.downColor, thinBars: false, ...pf }, 0);
    case 'hollow':
      return chart.addSeries(
        CandlestickSeries,
        {
          upColor: 'rgba(0,0,0,0)',
          downColor: s.downColor,
          borderVisible: true,
          borderUpColor: s.upColor,
          borderDownColor: s.downColor,
          wickUpColor: s.upColor,
          wickDownColor: s.downColor,
          ...pf,
        },
        0,
      );
    case 'line':
      return chart.addSeries(LineSeries, { color: '#2962ff', lineWidth: 2, ...pf }, 0);
    case 'area':
      return chart.addSeries(
        AreaSeries,
        { lineColor: '#2962ff', topColor: 'rgba(41,98,255,0.35)', bottomColor: 'rgba(41,98,255,0.02)', lineWidth: 2, ...pf },
        0,
      );
    case 'baseline':
      return chart.addSeries(
        BaselineSeries,
        {
          topLineColor: s.upColor,
          topFillColor1: `${s.upColor}55`,
          topFillColor2: `${s.upColor}08`,
          bottomLineColor: s.downColor,
          bottomFillColor1: `${s.downColor}08`,
          bottomFillColor2: `${s.downColor}55`,
          lineWidth: 2,
          ...pf,
        },
        0,
      );
    default: // candles, heikin
      return chart.addSeries(
        CandlestickSeries,
        { upColor: s.upColor, downColor: s.downColor, borderVisible: false, wickUpColor: s.upColor, wickDownColor: s.downColor, ...pf },
        0,
      );
  }
}

export function heikinAshi(bars) {
  const out = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const close = (b.open + b.high + b.low + b.close) / 4;
    const open = i === 0 ? (b.open + b.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
    out.push({ time: b.time, open, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close), close, volume: b.volume });
  }
  return out;
}

const isValueType = (type) => type === 'line' || type === 'area' || type === 'baseline';

/** Bars -> data in the shape the chosen series type needs. */
export function toSeriesData(type, bars) {
  if (isValueType(type)) return bars.map((b) => ({ time: b.time, value: b.close }));
  if (type === 'heikin') return heikinAshi(bars);
  return bars;
}

/** The last point to pass to series.update() after a live tick. */
export function lastSeriesPoint(type, bars) {
  if (!bars.length) return null;
  if (type === 'heikin') {
    const tail = heikinAshi(bars.slice(-300));
    return tail[tail.length - 1];
  }
  const last = bars[bars.length - 1];
  return isValueType(type) ? { time: last.time, value: last.close } : last;
}
