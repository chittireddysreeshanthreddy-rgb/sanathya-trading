// Shaded area between two indicator lines (Bollinger/Keltner background, Ichimoku cloud).
// A Lightweight Charts series primitive: drawn on the price pane, below the lines.

export class BandFill {
  /** colorUp: fill where a >= b, colorDown: where a < b (same colour = plain band) */
  constructor(colorUp, colorDown = colorUp) {
    this.colorUp = colorUp;
    this.colorDown = colorDown;
    this.points = []; // [{ time, a, b }]
    this.visible = true;
    const self = this;
    this.view = {
      zOrder: () => 'bottom',
      renderer: () => ({ draw: (target) => self.draw(target) }),
    };
  }

  attached({ chart, series, requestUpdate }) {
    this.chart = chart;
    this.series = series;
    this.requestUpdate = requestUpdate;
  }

  detached() {
    this.chart = null;
    this.series = null;
  }

  paneViews() {
    return [this.view];
  }

  setData(points, visible = true) {
    this.points = points;
    this.visible = visible;
    this.requestUpdate?.();
  }

  setColors(up, down = up) {
    this.colorUp = up;
    this.colorDown = down;
    this.requestUpdate?.();
  }

  draw(target) {
    if (!this.visible || !this.chart || !this.series || this.points.length < 2) return;
    const ts = this.chart.timeScale();
    const s = this.series;
    target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr, bitmapSize }) => {
      const W = bitmapSize.width / hr;
      let prev = null;
      for (const p of this.points) {
        const x = ts.timeToCoordinate(p.time);
        const ya = s.priceToCoordinate(p.a);
        const yb = s.priceToCoordinate(p.b);
        const cur = x == null || ya == null || yb == null ? null : { x, ya, yb, up: p.a >= p.b };
        if (prev && cur && !(prev.x < -50 && cur.x < -50) && !(prev.x > W + 50 && cur.x > W + 50)) {
          ctx.beginPath();
          ctx.moveTo(prev.x * hr, prev.ya * vr);
          ctx.lineTo(cur.x * hr, cur.ya * vr);
          ctx.lineTo(cur.x * hr, cur.yb * vr);
          ctx.lineTo(prev.x * hr, prev.yb * vr);
          ctx.closePath();
          ctx.fillStyle = cur.up ? this.colorUp : this.colorDown;
          ctx.fill();
        }
        prev = cur;
      }
    });
  }
}

/** "#rrggbb" + alpha -> rgba() */
export function withAlpha(hex, alpha) {
  const h = hex.replace('#', '');
  if (h.length !== 6) return hex;
  return `rgba(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)}, ${alpha})`;
}
