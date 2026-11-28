import { LineSeries, HistogramSeries, LineStyle, PriceScaleMode } from 'lightweight-charts';
import { INDICATORS, defaultParams } from './definitions.js';
import { BandFill, withAlpha } from './bandFill.js';

/** Typical spacing between bars (seconds) — used to place values shifted into the future (Ichimoku cloud). */
function barStep(bars) {
  const n = bars.length;
  if (n < 3) return 60;
  const d = [];
  for (let i = Math.max(1, n - 30); i < n; i++) d.push(bars[i].time - bars[i - 1].time);
  d.sort((a, b) => a - b);
  return d[Math.floor(d.length / 2)] || 60;
}

/**
 * Owns the chart series for all active indicators.
 * Overlays go on pane 0 (price chart); every oscillator gets its own pane below.
 */
export class IndicatorManager {
  constructor(chart) {
    this.chart = chart;
    this.items = []; // { inst, def, series: { key: ISeriesApi }, paneIndex, last: { key: value } }
    this.precision = 2;
  }

  setPrecision(p) {
    this.precision = p;
    for (const it of this.items) {
      if (!it.def.overlay) continue;
      for (const s of Object.values(it.series)) s.applyOptions({ priceFormat: { type: 'price', precision: p, minMove: 1 / 10 ** p } });
    }
  }

  setInstances(list) {
    for (const it of this.items) for (const s of Object.values(it.series)) this.chart.removeSeries(s);
    this.items = [];
    while (this.chart.panes().length > 1) this.chart.removePane(this.chart.panes().length - 1);

    let pane = 0;
    for (const inst of list) {
      const def = INDICATORS[inst.type];
      if (!def) continue;
      const paneIndex = def.overlay ? 0 : ++pane;
      const series = {};
      for (const o of def.outputs) {
        const common = {
          color: inst.colors?.[o.key] || o.color,
          visible: !inst.hidden,
          priceLineVisible: false,
          lastValueVisible: !inst.hidden,
          title: '',
          ...(def.overlay ? { priceFormat: { type: 'price', precision: this.precision, minMove: 1 / 10 ** this.precision } } : {}),
        };
        if (o.kind === 'histogram') {
          series[o.key] = this.chart.addSeries(HistogramSeries, common, paneIndex);
        } else {
          series[o.key] = this.chart.addSeries(
            LineSeries,
            {
              ...common,
              lineWidth: o.width || 1,
              lineVisible: o.kind !== 'dots',
              pointMarkersVisible: o.kind === 'dots',
              pointMarkersRadius: 1.5,
              crosshairMarkerVisible: o.kind !== 'dots',
            },
            paneIndex,
          );
        }
      }
      // shaded areas between two outputs (TradingView band backgrounds / Ichimoku cloud)
      const fills = (def.fills || []).map((f) => {
        const up = f.color || inst.colors?.[f.from] || def.outputs.find((o) => o.key === f.from)?.color || '#2962ff';
        const prim = new BandFill(withAlpha(up, f.alpha ?? 0.1), withAlpha(f.colorDown || up, f.alpha ?? 0.1));
        series[f.from].attachPrimitive(prim);
        return { ...f, prim };
      });
      if (def.levels && !inst.hidden) {
        const base = series[def.outputs[def.outputs.length - 1].key];
        for (const price of def.levels) {
          base.createPriceLine({ price, color: '#787b86', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
        }
      }
      this.items.push({ inst, def, series, paneIndex, fills, last: {} });
    }

    const panes = this.chart.panes();
    if (panes.length > 1) {
      panes[0].setStretchFactor(Math.max(2, panes.length));
      for (let i = 1; i < panes.length; i++) {
        panes[i].setStretchFactor(1);
        // oscillator panes always use a regular scale (log/percent is only for the price chart)
        this.chart.priceScale('right', i).applyOptions({ mode: PriceScaleMode.Normal });
      }
    }
  }

  recompute(bars) {
    if (!bars.length) return;
    for (const it of this.items) {
      let res;
      try {
        // missing settings (e.g. an indicator saved before a setting existed) fall back to their defaults
        res = it.def.calc(bars, { ...defaultParams(it.inst.type), ...(it.inst.params || {}) });
      } catch (err) {
        console.error('indicator failed', it.inst.type, err);
        continue;
      }
      const step = barStep(bars);
      const last = bars.length - 1;
      // time of bar index i (indexes past the last bar = future bars, for outputs shifted forward)
      const timeAt = (i) => (i <= last ? bars[Math.max(0, i)].time : bars[last].time + (i - last) * step);
      const shiftedAll = {};
      for (const o of it.def.outputs) {
        const vals = res[o.key] || [];
        const color = it.inst.colors?.[o.key] || o.color;
        const off = o.offset || 0;
        const size = bars.length + Math.max(0, off);
        const data = [];
        const shifted = new Array(size).fill(NaN);
        for (let i = 0; i < bars.length; i++) if (i + off >= 0 && i + off < size) shifted[i + off] = vals[i];
        shiftedAll[o.key] = shifted;
        for (let i = 0; i < size; i++) {
          const v = shifted[i];
          if (i >= bars.length && !Number.isFinite(v)) continue;
          const t = timeAt(i);
          if (!Number.isFinite(v) || (res.__dir && i > 0 && i < bars.length && res.__dir[i] !== res.__dir[i - 1])) {
            data.push({ time: t });
            continue;
          }
          const pt = { time: t, value: v };
          if (o.colorDown) {
            const up = res.__dir ? res.__dir[i] === 1 : res.__up ? res.__up[i] : v >= 0;
            pt.color = up ? color : o.colorDown;
          }
          data.push(pt);
        }
        it.series[o.key].setData(data);
        const lastV = vals[vals.length - 1];
        it.last[o.key] = Number.isFinite(lastV) ? lastV : null;
      }
      for (const f of it.fills) {
        const a = shiftedAll[f.from];
        const b = shiftedAll[f.to];
        const pts = [];
        for (let i = 0; i < a.length; i++) if (Number.isFinite(a[i]) && Number.isFinite(b[i])) pts.push({ time: timeAt(i), a: a[i], b: b[i] });
        f.prim.setData(pts, !it.inst.hidden);
      }
    }
  }

  /** Values under the crosshair (falls back to the latest values). */
  values(seriesData) {
    const out = {};
    for (const it of this.items) {
      out[it.inst.id] = it.def.outputs.map((o) => {
        const d = seriesData?.get(it.series[o.key]);
        const v = d && 'value' in d ? d.value : seriesData ? null : it.last[o.key];
        return { key: o.key, label: o.label, value: v, color: it.inst.colors?.[o.key] || o.color };
      });
    }
    return out;
  }

  /** Top offset (px, relative to chart container) of every pane. */
  paneTops(container) {
    const base = container.getBoundingClientRect().top;
    return this.chart.panes().map((p) => {
      const el = p.getHTMLElement();
      return el ? el.getBoundingClientRect().top - base : 0;
    });
  }
}
