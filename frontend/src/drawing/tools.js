// All drawing tools. Each tool:
//   points: number of clicks needed | 'multi' (finish with double-click/Enter) | 'brush' (press & drag)
//   draw(h, P, d): h = Painter, P = pixel points [{x,y,price,time,logical}], d = drawing object
//   optional: create(pt, ctx) for one-click tools, anchors(P), onAnchor(points, idx, pt), style overrides

const BLUE = '#2962ff';
const GREEN = '#089981';
const RED = '#f23645';
const GRAY = '#787b86';
const FIB_COLORS = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86', '#2962ff', '#f23645', '#9c27b0', '#e91e63'];

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const add = (a, v) => ({ x: a.x + v.x, y: a.y + v.y });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const pct = (from, to) => (from ? ((to - from) / from) * 100 : 0);
const signed = (v, digits = 2) => `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;

/** Label placed above highs and below lows (used by patterns). */
function pointLabel(h, P, i, label, color) {
  if (!label) return;
  const p = P[i];
  const prev = P[i - 1] || P[i + 1];
  const next = P[i + 1] || P[i - 1];
  const isHigh = !prev || !next ? (prev ? p.y < prev.y : true) : p.y <= prev.y && p.y <= next.y;
  h.text(label, p.x, isHigh ? p.y - 8 : p.y + 8, {
    align: 'center',
    baseline: isHigh ? 'bottom' : 'top',
    color: '#fff',
    bg: color,
    size: 11,
    bold: true,
    pad: 3,
  });
}

/** Dashed line between two pattern points with a ratio label. */
function ratioLine(h, a, b, ratio) {
  h.line(a, b, { dash: 'dashed', width: 1 });
  if (Number.isFinite(ratio)) {
    const m = mid(a, b);
    h.text(ratio.toFixed(3), m.x, m.y, { align: 'center', baseline: 'middle', bg: '#131722', border: h.style.color, size: 11, pad: 3, noHit: true });
  }
}

const leg = (a, b) => Math.abs(b.price - a.price);

function wavePattern(labels) {
  return (h, P, d) => {
    h.polyline(P);
    P.forEach((_, i) => pointLabel(h, P, i, labels[i], d.style.color));
  };
}

function measureLabel(h, x, y, lines, up) {
  h.text(lines.join('\n'), x, y, {
    align: 'center',
    baseline: up ? 'bottom' : 'top',
    bg: up ? BLUE : RED,
    color: '#fff',
    size: 12,
    pad: 6,
    noHit: true,
  });
}

function positionTool(isLong) {
  return {
    points: 1,
    style: { color: isLong ? GREEN : RED },
    create(pt, c) {
      const y = c.yOf(pt.price);
      const tgt = c.priceAt(isLong ? y - 70 : y + 70);
      const stp = c.priceAt(isLong ? y + 35 : y - 35);
      const t = c.timeAtLogical(pt.logical + 25);
      return [{ ...pt }, { time: t, price: tgt }, { time: t, price: stp }];
    },
    anchors(P) {
      if (P.length < 3) return P.map((p, i) => ({ x: p.x, y: p.y, i }));
      const [e, t, s] = P;
      return [
        { x: e.x, y: e.y, i: 0 },
        { x: e.x, y: t.y, i: 1 },
        { x: e.x, y: s.y, i: 2 },
        { x: t.x, y: e.y, i: 3 },
      ];
    },
    onAnchor(points, i, pt) {
      const [e, t, s] = points;
      if (i === 0) {
        e.time = pt.time;
        e.price = pt.price;
      } else if (i === 1) t.price = pt.price;
      else if (i === 2) s.price = pt.price;
      else if (i === 3) {
        t.time = pt.time;
        s.time = pt.time;
      }
    },
    draw(h, P) {
      if (P.length < 3) return;
      const [e, t, s] = P;
      const x0 = Math.min(e.x, t.x);
      const x1 = Math.max(e.x, t.x);
      h.rect({ x: x0, y: e.y }, { x: x1, y: t.y }, { fill: true, fillColor: 'rgba(8,153,129,0.22)', stroke: false });
      h.rect({ x: x0, y: e.y }, { x: x1, y: s.y }, { fill: true, fillColor: 'rgba(242,54,69,0.22)', stroke: false });
      h.line({ x: x0, y: e.y }, { x: x1, y: e.y }, { color: GRAY, width: 1 });
      h.line({ x: x0, y: t.y }, { x: x1, y: t.y }, { color: GREEN, width: 1 });
      h.line({ x: x0, y: s.y }, { x: x1, y: s.y }, { color: RED, width: 1 });
      const cx = (x0 + x1) / 2;
      const tgtPct = pct(e.price, t.price);
      const stpPct = pct(e.price, s.price);
      const rr = Math.abs(t.price - e.price) / (Math.abs(e.price - s.price) || 1e-12);
      const tUp = t.y < e.y;
      h.text(`Target: ${h.fmt(t.price)} (${signed(tgtPct)}%)`, cx, tUp ? t.y - 4 : t.y + 4, {
        align: 'center', baseline: tUp ? 'bottom' : 'top', bg: GREEN, color: '#fff', size: 11, pad: 4, noHit: true,
      });
      h.text(`Stop: ${h.fmt(s.price)} (${signed(stpPct)}%)`, cx, tUp ? s.y + 4 : s.y - 4, {
        align: 'center', baseline: tUp ? 'top' : 'bottom', bg: RED, color: '#fff', size: 11, pad: 4, noHit: true,
      });
      h.text(`Entry ${h.fmt(e.price)}  ·  R:R ${rr.toFixed(2)}`, cx, e.y, {
        align: 'center', baseline: 'middle', bg: '#2a2e39', color: '#fff', size: 11, pad: 4, noHit: true,
      });
    },
  };
}

export const TOOLS = {
  // ================= LINES =================
  trend: { name: 'Trend Line', points: 2, draw: (h, P) => h.line(P[0], P[1]) },
  ray: { name: 'Ray', points: 2, draw: (h, P) => h.ray(P[0], P[1]) },
  extended: { name: 'Extended Line', points: 2, draw: (h, P) => h.extended(P[0], P[1]) },
  info: {
    name: 'Info Line',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      h.line(a, b);
      const diff = b.price - a.price;
      const bars = Math.round(b.logical - a.logical);
      const ang = (Math.atan2(a.y - b.y, b.x - a.x) * 180) / Math.PI;
      h.text(
        `${signed(diff, 2)} (${signed(pct(a.price, b.price))}%)\n${bars} bars, ${h.durationText(b.time - a.time)}\n${ang.toFixed(1)}°`,
        b.x + 10, b.y, { baseline: 'middle', bg: '#1e222d', border: h.style.color, color: '#d1d4dc', size: 11, noHit: true },
      );
    },
  },
  angle: {
    name: 'Trend Angle',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      h.line(a, b);
      h.line(a, { x: a.x + 60, y: a.y }, { dash: 'dotted', width: 1, noHit: true });
      const ang = Math.atan2(a.y - b.y, b.x - a.x);
      const ctx = h.ctx;
      ctx.beginPath();
      ctx.arc(a.x, a.y, 30, 0, -ang, ang > 0);
      h.stroke({ width: 1 });
      h.text(`${((ang * 180) / Math.PI).toFixed(1)}°`, a.x + 36, a.y - (ang > 0 ? 10 : -10), { baseline: 'middle', size: 11, noHit: true });
    },
  },
  hline: {
    name: 'Horizontal Line',
    points: 1,
    draw(h, P) {
      h.hline(P[0].y);
      h.text(h.fmt(P[0].price), h.W - 4, P[0].y, { align: 'right', baseline: 'middle', bg: h.style.color, color: '#fff', size: 11, pad: 3 });
    },
  },
  hray: {
    name: 'Horizontal Ray',
    points: 1,
    draw(h, P) {
      h.line(P[0], { x: h.W + 10, y: P[0].y });
      h.text(h.fmt(P[0].price), h.W - 4, P[0].y, { align: 'right', baseline: 'middle', bg: h.style.color, color: '#fff', size: 11, pad: 3, noHit: true });
    },
  },
  vline: { name: 'Vertical Line', points: 1, draw: (h, P) => h.vline(P[0].x) },
  crossline: {
    name: 'Cross Line',
    points: 1,
    draw(h, P) {
      h.hline(P[0].y);
      h.vline(P[0].x);
    },
  },

  // ================= CHANNELS =================
  channel: {
    name: 'Parallel Channel',
    points: 3,
    style: { fill: true },
    draw(h, P) {
      const [a, b] = P;
      if (P.length < 3) return h.line(a, b);
      const c = P[2];
      const t = b.x === a.x ? 0 : (c.x - a.x) / (b.x - a.x);
      const off = { x: 0, y: c.y - (a.y + (b.y - a.y) * t) };
      const a2 = add(a, off);
      const b2 = add(b, off);
      h.band([a, b, b2, a2], h.rgba(0.12));
      h.line(a, b);
      h.line(a2, b2);
      h.line(mid(a, a2), mid(b, b2), { dash: 'dashed', width: 1 });
    },
  },
  regression: {
    name: 'Regression Trend',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      const bars = h.bars(Math.min(a.logical, b.logical), Math.max(a.logical, b.logical));
      if (bars.length < 3) return h.line(a, b, { dash: 'dashed' });
      const n = bars.length;
      let sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (const k of bars) {
        sx += k.logical; sy += k.close; sxx += k.logical * k.logical; sxy += k.logical * k.close;
      }
      const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1);
      const icpt = (sy - slope * sx) / n;
      const sd = Math.sqrt(bars.reduce((s, k) => s + (k.close - (slope * k.logical + icpt)) ** 2, 0) / n);
      const l0 = bars[0].logical;
      const l1 = bars[n - 1].logical;
      const pt = (l, dev) => ({ x: h.xOfLogical(l), y: h.yOf(slope * l + icpt + dev) });
      const up = [pt(l0, 2 * sd), pt(l1, 2 * sd)];
      const dn = [pt(l0, -2 * sd), pt(l1, -2 * sd)];
      h.band([up[0], up[1], dn[1], dn[0]], h.rgba(0.1));
      h.line(pt(l0, 0), pt(l1, 0), { dash: 'dashed' });
      h.line(up[0], up[1], { width: 1 });
      h.line(dn[0], dn[1], { width: 1 });
    },
  },

  // ================= PITCHFORKS =================
  pitchfork: {
    name: 'Pitchfork',
    points: 3,
    draw(h, P) {
      const [a, b] = P;
      if (P.length < 3) return h.line(a, b);
      const c = P[2];
      const m = mid(b, c);
      const dir = sub(m, a);
      h.band([b, c, add(c, { x: dir.x * 20, y: dir.y * 20 }), add(b, { x: dir.x * 20, y: dir.y * 20 })], h.rgba(0.08));
      h.ray(a, m);
      h.ray(b, add(b, dir));
      h.ray(c, add(c, dir));
      h.line(b, c);
    },
  },
  schiff: {
    name: 'Schiff Pitchfork',
    points: 3,
    draw(h, P) {
      const [a, b] = P;
      if (P.length < 3) return h.line(a, b);
      const c = P[2];
      const s = mid(a, b);
      const m = mid(b, c);
      const dir = sub(m, s);
      h.line(a, s, { dash: 'dashed', width: 1 });
      h.ray(s, m);
      h.ray(b, add(b, dir));
      h.ray(c, add(c, dir));
      h.line(b, c);
    },
  },

  // ================= FIBONACCI =================
  fib: {
    name: 'Fib Retracement',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      const levels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618];
      const x0 = Math.min(a.x, b.x);
      const x1 = Math.max(a.x, b.x);
      const ys = levels.map((l) => h.yOf(b.price - (b.price - a.price) * l));
      levels.forEach((l, i) => {
        const col = FIB_COLORS[i % FIB_COLORS.length];
        if (i > 0) h.band([{ x: x0, y: ys[i - 1] }, { x: x1, y: ys[i - 1] }, { x: x1, y: ys[i] }, { x: x0, y: ys[i] }], h.rgba(0.1, col));
        h.line({ x: x0, y: ys[i] }, { x: x1, y: ys[i] }, { color: col, width: 1 });
        h.text(`${l} (${h.fmt(b.price - (b.price - a.price) * l)})`, x0 + 4, ys[i] - 2, { baseline: 'bottom', color: col, size: 11, noHit: true });
      });
      h.line(a, b, { dash: 'dashed', width: 1, color: GRAY });
    },
  },
  fibext: {
    name: 'Trend-Based Fib Extension',
    points: 3,
    draw(h, P) {
      const [a, b] = P;
      h.line(a, b, { dash: 'dashed', width: 1, color: GRAY });
      if (P.length < 3) return;
      const c = P[2];
      h.line(b, c, { dash: 'dashed', width: 1, color: GRAY });
      const levels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618];
      const move = b.price - a.price;
      const x0 = c.x;
      const x1 = c.x + Math.max(Math.abs(b.x - a.x), 80);
      levels.forEach((l, i) => {
        const col = FIB_COLORS[i % FIB_COLORS.length];
        const price = c.price + move * l;
        const y = h.yOf(price);
        h.line({ x: x0, y }, { x: x1, y }, { color: col, width: 1 });
        h.text(`${l} (${h.fmt(price)})`, x0 + 4, y - 2, { baseline: 'bottom', color: col, size: 11, noHit: true });
      });
    },
  },
  fibchannel: {
    name: 'Fib Channel',
    points: 3,
    draw(h, P) {
      const [a, b] = P;
      if (P.length < 3) return h.line(a, b);
      const c = P[2];
      const t = b.x === a.x ? 0 : (c.x - a.x) / (b.x - a.x);
      const offY = c.y - (a.y + (b.y - a.y) * t);
      [0, 0.382, 0.5, 0.618, 1, 1.618].forEach((l, i) => {
        const o = { x: 0, y: offY * l };
        h.ray(add(a, o), add(b, o), { color: FIB_COLORS[i + 1], width: 1 });
        h.text(String(l), a.x - 4, a.y + o.y, { align: 'right', baseline: 'middle', color: FIB_COLORS[i + 1], size: 11, noHit: true });
      });
    },
  },
  fibtime: {
    name: 'Fib Time Zone',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      const dx = b.x - a.x;
      [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89].forEach((n, i) => {
        const x = a.x + dx * n;
        if (i > 1 && Math.abs(dx * n) > h.W * 3) return;
        h.vline(x, { width: 1, color: FIB_COLORS[i % FIB_COLORS.length] });
        h.text(String(n), x + 3, 6, { baseline: 'top', size: 11, color: FIB_COLORS[i % FIB_COLORS.length], noHit: true });
      });
    },
  },
  fibfan: {
    name: 'Fib Speed Resistance Fan',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1].forEach((l, i) => {
        const p = { x: b.x, y: a.y + (b.y - a.y) * l };
        h.ray(a, p, { width: 1, color: FIB_COLORS[i] });
        h.text(String(l), b.x + 4, p.y, { baseline: 'middle', size: 11, color: FIB_COLORS[i], noHit: true });
      });
      h.rect(a, b, { fill: false, width: 1, dash: 'dotted', color: GRAY, noHit: true });
    },
  },
  fibcircles: {
    name: 'Fib Circles',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      const r = Math.hypot(b.x - a.x, b.y - a.y);
      [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618].forEach((l, i) => {
        h.ellipse(a.x, a.y, r * l, r * l, { fill: false, width: 1, color: FIB_COLORS[i + 1] });
      });
      h.line(a, b, { dash: 'dashed', width: 1, color: GRAY });
    },
  },

  // ================= GANN =================
  gannbox: {
    name: 'Gann Box',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      const lv = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
      lv.forEach((l, i) => {
        const y = a.y + (b.y - a.y) * l;
        const x = a.x + (b.x - a.x) * l;
        const col = FIB_COLORS[i % FIB_COLORS.length];
        h.line({ x: a.x, y }, { x: b.x, y }, { width: 1, color: col });
        h.line({ x, y: a.y }, { x, y: b.y }, { width: 1, color: col });
        h.text(String(l), a.x - 4, y, { align: 'right', baseline: 'middle', size: 10, color: col, noHit: true });
      });
      h.rect(a, b, { fill: true, fillAlpha: 0.06, stroke: false });
    },
  },
  gannfan: {
    name: 'Gann Fan',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      [[1, 8], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [8, 1]].forEach(([p, q], i) => {
        const end = { x: a.x + dx, y: a.y + (dy * p) / q };
        h.ray(a, end, { width: 1, color: FIB_COLORS[(i + 1) % FIB_COLORS.length] });
        h.text(`${p}/${q}`, end.x + 4, end.y, { baseline: 'middle', size: 10, color: FIB_COLORS[(i + 1) % FIB_COLORS.length], noHit: true });
      });
    },
  },

  // ================= PATTERNS =================
  xabcd: {
    name: 'XABCD Pattern',
    points: 5,
    draw(h, P, d) {
      const [x, a, b, c, dd] = P;
      if (P.length >= 3) h.band([x, a, b], h.rgba(0.15));
      if (P.length >= 5) h.band([b, c, dd], h.rgba(0.15));
      h.polyline(P);
      if (b) ratioLine(h, x, b, leg(a, b) / leg(x, a));
      if (c) ratioLine(h, a, c, leg(b, c) / leg(a, b));
      if (dd) {
        ratioLine(h, b, dd, leg(c, dd) / leg(b, c));
        ratioLine(h, x, dd, leg(a, dd) / leg(x, a));
      }
      ['X', 'A', 'B', 'C', 'D'].forEach((l, i) => P[i] && pointLabel(h, P, i, l, d.style.color));
    },
  },
  abcd: {
    name: 'ABCD Pattern',
    points: 4,
    draw(h, P, d) {
      const [a, b, c, dd] = P;
      h.polyline(P);
      if (c) ratioLine(h, a, c, leg(b, c) / leg(a, b));
      if (dd) ratioLine(h, b, dd, leg(c, dd) / leg(b, c));
      ['A', 'B', 'C', 'D'].forEach((l, i) => P[i] && pointLabel(h, P, i, l, d.style.color));
    },
  },
  trianglepattern: {
    name: 'Triangle Pattern',
    points: 4,
    draw(h, P, d) {
      h.polyline(P);
      if (P.length >= 3) h.ray(P[0], P[2], { dash: 'dashed', width: 1 });
      if (P.length >= 4) h.ray(P[1], P[3], { dash: 'dashed', width: 1 });
      ['A', 'B', 'C', 'D'].forEach((l, i) => P[i] && pointLabel(h, P, i, l, d.style.color));
    },
  },
  headshoulders: {
    name: 'Head and Shoulders',
    points: 7,
    draw(h, P, d) {
      h.polyline(P);
      if (P.length >= 5) {
        const n1 = P[2];
        const n2 = P[4];
        const xs = P[0].x;
        const xe = P[P.length - 1].x;
        const slope = n2.x === n1.x ? 0 : (n2.y - n1.y) / (n2.x - n1.x);
        h.line({ x: xs, y: n1.y + slope * (xs - n1.x) }, { x: xe, y: n1.y + slope * (xe - n1.x) }, { dash: 'dashed' });
      }
      ['', 'Left Shoulder', '', 'Head', '', 'Right Shoulder', ''].forEach((l, i) => P[i] && pointLabel(h, P, i, l, d.style.color));
    },
  },
  elliott: { name: 'Elliott Impulse Wave (12345)', points: 6, draw: wavePattern(['(0)', '(1)', '(2)', '(3)', '(4)', '(5)']) },
  elliottabc: { name: 'Elliott Correction Wave (ABC)', points: 4, draw: wavePattern(['(0)', '(A)', '(B)', '(C)']) },
  elliotttri: { name: 'Elliott Triangle Wave (ABCDE)', points: 6, draw: wavePattern(['(0)', '(A)', '(B)', '(C)', '(D)', '(E)']) },
  elliottwxy: { name: 'Elliott Double Combo (WXY)', points: 4, draw: wavePattern(['(0)', '(W)', '(X)', '(Y)']) },

  // ================= FORECAST & MEASURE =================
  long: { name: 'Long Position', ...positionTool(true) },
  short: { name: 'Short Position', ...positionTool(false) },
  pricerange: {
    name: 'Price Range',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      const up = b.price >= a.price;
      h.rect(a, b, { fill: true, fillColor: up ? 'rgba(41,98,255,0.15)' : 'rgba(242,54,69,0.15)', stroke: false });
      const cx = (a.x + b.x) / 2;
      h.line({ x: cx, y: a.y }, { x: cx, y: b.y }, { color: up ? BLUE : RED, width: 1, arrowEnd: true });
      measureLabel(h, cx, up ? b.y - 6 : b.y + 6, [`${signed(b.price - a.price)} (${signed(pct(a.price, b.price))}%)`], up);
    },
  },
  daterange: {
    name: 'Date Range',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      const fwd = b.x >= a.x;
      h.rect(a, b, { fill: true, fillColor: 'rgba(41,98,255,0.15)', stroke: false });
      const cy = (a.y + b.y) / 2;
      h.line({ x: a.x, y: cy }, { x: b.x, y: cy }, { color: BLUE, width: 1, arrowEnd: true });
      const top = Math.min(a.y, b.y);
      measureLabel(h, (a.x + b.x) / 2, top - 6, [`${Math.round(b.logical - a.logical)} bars, ${h.durationText(Math.abs(b.time - a.time))}`], fwd || true);
    },
  },
  datepricerange: {
    name: 'Date and Price Range',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      const up = b.price >= a.price;
      h.rect(a, b, { fill: true, fillColor: up ? 'rgba(41,98,255,0.15)' : 'rgba(242,54,69,0.15)', stroke: false });
      h.line({ x: (a.x + b.x) / 2, y: a.y }, { x: (a.x + b.x) / 2, y: b.y }, { color: up ? BLUE : RED, width: 1, arrowEnd: true });
      h.line({ x: a.x, y: (a.y + b.y) / 2 }, { x: b.x, y: (a.y + b.y) / 2 }, { color: up ? BLUE : RED, width: 1, arrowEnd: true });
      measureLabel(h, (a.x + b.x) / 2, up ? Math.min(a.y, b.y) - 6 : Math.max(a.y, b.y) + 6, [
        `${signed(b.price - a.price)} (${signed(pct(a.price, b.price))}%)`,
        `${Math.round(b.logical - a.logical)} bars, ${h.durationText(Math.abs(b.time - a.time))}`,
      ], up);
    },
  },

  // ================= SHAPES / BRUSHES =================
  brush: { name: 'Brush', points: 'brush', draw: (h, P) => h.polyline(P) },
  highlighter: {
    name: 'Highlighter',
    points: 'brush',
    style: { color: '#ffeb3b', width: 14 },
    draw: (h, P) => h.polyline(P, { alpha: 0.35 }),
  },
  rect: { name: 'Rectangle', points: 2, style: { fill: true }, draw: (h, P) => h.rect(P[0], P[1]) },
  circle: {
    name: 'Circle',
    points: 2,
    style: { fill: true },
    draw(h, P) {
      const r = Math.hypot(P[1].x - P[0].x, P[1].y - P[0].y);
      h.ellipse(P[0].x, P[0].y, r, r);
    },
  },
  ellipse: {
    name: 'Ellipse',
    points: 2,
    style: { fill: true },
    draw: (h, P) => h.ellipse((P[0].x + P[1].x) / 2, (P[0].y + P[1].y) / 2, (P[1].x - P[0].x) / 2, (P[1].y - P[0].y) / 2),
  },
  triangle: {
    name: 'Triangle',
    points: 3,
    style: { fill: true },
    draw: (h, P) => (P.length < 3 ? h.line(P[0], P[1]) : h.poly(P)),
  },
  path: { name: 'Path', points: 'multi', draw: (h, P) => h.polyline(P) },
  curve: {
    name: 'Curve',
    points: 3,
    draw: (h, P) => (P.length < 3 ? h.line(P[0], P[1]) : h.quad(P[0], P[2], P[1])),
  },

  // ================= ANNOTATION =================
  text: {
    name: 'Text',
    points: 1,
    hasText: true,
    style: { text: 'Text', fontSize: 14 },
    draw: (h, P, d) => h.text(d.style.text, P[0].x, P[0].y, { size: d.style.fontSize, baseline: 'middle', pad: 2 }),
  },
  note: {
    name: 'Note',
    points: 1,
    hasText: true,
    style: { text: 'Note', fontSize: 13 },
    draw: (h, P, d) =>
      h.text(d.style.text, P[0].x, P[0].y, { size: d.style.fontSize, baseline: 'middle', bg: h.rgba(0.2), border: d.style.color, color: '#fff', pad: 8 }),
  },
  callout: {
    name: 'Callout',
    points: 2,
    hasText: true,
    style: { text: 'Callout', fontSize: 13 },
    draw(h, P, d) {
      h.line(P[0], P[1]);
      h.text(d.style.text, P[1].x, P[1].y, { size: d.style.fontSize, align: 'center', baseline: 'middle', bg: d.style.color, color: '#fff', pad: 7 });
    },
  },
  pricelabel: {
    name: 'Price Label',
    points: 1,
    draw(h, P) {
      const p = P[0];
      h.line(p, { x: p.x + 12, y: p.y - 12 }, { width: 1 });
      h.text(h.fmt(p.price), p.x + 12, p.y - 12, { baseline: 'bottom', bg: h.style.color, color: '#fff', size: 11, pad: 4 });
    },
  },
  arrow: { name: 'Arrow', points: 2, draw: (h, P) => h.line(P[0], P[1], { arrowEnd: true }) },
  arrowup: {
    name: 'Arrow Mark Up',
    points: 1,
    style: { color: GREEN },
    draw(h, P) {
      const { x, y } = P[0];
      h.poly([{ x, y }, { x: x + 9, y: y + 12 }, { x: x + 4, y: y + 12 }, { x: x + 4, y: y + 26 }, { x: x - 4, y: y + 26 }, { x: x - 4, y: y + 12 }, { x: x - 9, y: y + 12 }], { fill: true, fillAlpha: 1, width: 1 });
    },
  },
  arrowdown: {
    name: 'Arrow Mark Down',
    points: 1,
    style: { color: RED },
    draw(h, P) {
      const { x, y } = P[0];
      h.poly([{ x, y }, { x: x + 9, y: y - 12 }, { x: x + 4, y: y - 12 }, { x: x + 4, y: y - 26 }, { x: x - 4, y: y - 26 }, { x: x - 4, y: y - 12 }, { x: x - 9, y: y - 12 }], { fill: true, fillAlpha: 1, width: 1 });
    },
  },
  flag: {
    name: 'Flag Mark',
    points: 1,
    style: { color: RED },
    draw(h, P) {
      const { x, y } = P[0];
      h.line({ x, y }, { x, y: y - 28 }, { width: 2 });
      h.poly([{ x, y: y - 28 }, { x: x + 18, y: y - 23 }, { x, y: y - 17 }], { fill: true, fillAlpha: 1, width: 1 });
    },
  },
  // ================= ADDED: volume-based, cycles, more shapes & patterns =================
  anchoredvwap: {
    name: 'Anchored VWAP',
    points: 1,
    style: { color: '#2962ff', width: 2 },
    draw(h, P, d) {
      const a = P[0];
      const bars = h.bars(a.logical, 1e9);
      if (!bars.length) return h.vline(a.x, { dash: 'dashed', width: 1 });
      let pv = 0;
      let vol = 0;
      const pts = [];
      for (const k of bars) {
        const v = k.volume || 0;
        pv += ((k.high + k.low + k.close) / 3) * v;
        vol += v;
        const val = vol ? pv / vol : k.close;
        const x = h.xOfLogical(k.logical);
        const y = h.yOf(val);
        if (x != null && y != null) pts.push({ x, y, val });
      }
      h.polyline(pts);
      const last = pts[pts.length - 1];
      if (last) h.text(`VWAP ${h.fmt(last.val)}`, last.x + 6, last.y, { size: 11, color: '#fff', bg: d.style.color, pad: 3, noHit: true });
      h.line({ x: a.x, y: a.y - 6 }, { x: a.x, y: a.y + 6 }, { width: 2 });
    },
  },
  volprofile: {
    name: 'Fixed Range Volume Profile',
    points: 2,
    style: { color: '#2962ff' },
    draw(h, P) {
      const [a, b] = P;
      if (!b) return h.vline(a.x, { dash: 'dashed', width: 1 });
      const l0 = Math.min(a.logical, b.logical);
      const l1 = Math.max(a.logical, b.logical);
      const bars = h.bars(l0, l1);
      const x0 = Math.min(a.x, b.x);
      const x1 = Math.max(a.x, b.x);
      h.line({ x: x0, y: -10 }, { x: x0, y: h.H + 10 }, { dash: 'dashed', width: 1 });
      h.line({ x: x1, y: -10 }, { x: x1, y: h.H + 10 }, { dash: 'dashed', width: 1 });
      if (bars.length < 2) return;
      const ROWS = 24;
      const lo = Math.min(...bars.map((k) => k.low));
      const hi = Math.max(...bars.map((k) => k.high));
      const step = (hi - lo) / ROWS || 1;
      const up = new Array(ROWS).fill(0);
      const dn = new Array(ROWS).fill(0);
      for (const k of bars) {
        const v = k.volume || 0;
        const r0 = Math.max(0, Math.min(ROWS - 1, Math.floor((k.low - lo) / step)));
        const r1 = Math.max(0, Math.min(ROWS - 1, Math.floor((k.high - lo) / step)));
        const share = v / (r1 - r0 + 1);
        for (let r = r0; r <= r1; r++) (k.close >= k.open ? up : dn)[r] += share;
      }
      const tot = up.map((u, i) => u + dn[i]);
      const max = Math.max(...tot) || 1;
      const poc = tot.indexOf(max);
      // value area: 70% of volume around the point of control
      const all = tot.reduce((x, y) => x + y, 0);
      let va = tot[poc];
      let lo2 = poc;
      let hi2 = poc;
      while (va < all * 0.7 && (lo2 > 0 || hi2 < ROWS - 1)) {
        const below = lo2 > 0 ? tot[lo2 - 1] : -1;
        const above = hi2 < ROWS - 1 ? tot[hi2 + 1] : -1;
        if (above >= below) va += tot[++hi2];
        else va += tot[--lo2];
      }
      const maxW = Math.max(40, (x1 - x0) * 0.35);
      for (let r = 0; r < ROWS; r++) {
        const yTop = h.yOf(lo + (r + 1) * step);
        const yBot = h.yOf(lo + r * step);
        if (yTop == null || yBot == null) continue;
        const inVa = r >= lo2 && r <= hi2;
        const wu = (up[r] / max) * maxW;
        const wd = (dn[r] / max) * maxW;
        const y = yTop + 1;
        const hgt = Math.max(1, yBot - yTop - 2);
        h.ctx.fillStyle = inVa ? 'rgba(8,153,129,0.55)' : 'rgba(8,153,129,0.25)';
        h.ctx.fillRect(x0, y, wu, hgt);
        h.ctx.fillStyle = inVa ? 'rgba(242,54,69,0.55)' : 'rgba(242,54,69,0.25)';
        h.ctx.fillRect(x0 + wu, y, wd, hgt);
      }
      const yPoc = h.yOf(lo + (poc + 0.5) * step);
      if (yPoc != null) {
        h.line({ x: x0, y: yPoc }, { x: x1, y: yPoc }, { color: '#f23645', width: 2 });
        h.text(`POC ${h.fmt(lo + (poc + 0.5) * step)}`, x1 + 4, yPoc, { size: 11, color: '#fff', bg: '#f23645', pad: 3, noHit: true });
      }
    },
  },
  cycliclines: {
    name: 'Cyclic Lines',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      if (!b || Math.abs(b.logical - a.logical) < 1) return h.vline(a.x, { width: 1 });
      const dl = Math.abs(b.logical - a.logical);
      const start = Math.min(a.logical, b.logical);
      for (let k = 0; k < 400; k++) {
        const x = h.xOfLogical(start + k * dl);
        if (x == null || x > h.W + 10) break;
        h.vline(x, { width: 1, dash: k === 0 ? 'solid' : 'dashed' });
      }
      h.line(a, b, { width: 1, dash: 'dotted' });
    },
  },
  timecycles: {
    name: 'Time Cycles',
    points: 2,
    style: { fill: true, fillAlpha: 0.08 },
    draw(h, P, d) {
      const [a, b] = P;
      if (!b) return;
      const dl = Math.abs(b.logical - a.logical);
      if (dl < 1) return;
      const start = Math.min(a.logical, b.logical);
      for (let k = 0; k < 200; k++) {
        const xa = h.xOfLogical(start + k * dl);
        const xb = h.xOfLogical(start + (k + 1) * dl);
        if (xa == null || xb == null || xa > h.W + 10) break;
        const r = (xb - xa) / 2;
        h.arc(xa + r, a.y, r, Math.PI, 0, { fill: d.style.fill, width: 1 });
      }
      h.line({ x: h.xOfLogical(start), y: a.y }, { x: h.W + 10, y: a.y }, { width: 1, dash: 'dotted' });
    },
  },
  sineline: {
    name: 'Sine Line',
    points: 2,
    draw(h, P) {
      const [a, b] = P;
      if (!b || b.logical === a.logical) return;
      const half = b.logical - a.logical; // half a period (peak -> trough)
      const pxPer = (b.x - a.x) / half;
      if (!Number.isFinite(pxPer) || pxPer === 0) return;
      const lMin = a.logical + (0 - a.x) / pxPer;
      const lMax = a.logical + (h.W - a.x) / pxPer;
      const mid = (a.y + b.y) / 2;
      const amp = (a.y - b.y) / 2;
      const pts = [];
      const from = Math.min(lMin, lMax);
      const to = Math.max(lMin, lMax);
      const steps = 400;
      for (let i = 0; i <= steps; i++) {
        const l = from + ((to - from) * i) / steps;
        const x = h.xOfLogical(l);
        if (x != null) pts.push({ x, y: mid + amp * Math.cos((Math.PI * (l - a.logical)) / half) });
      }
      h.polyline(pts);
    },
  },
  pitchfan: {
    name: 'Pitchfan',
    points: 3,
    draw(h, P) {
      const [a, b, c] = P;
      if (!c) return h.line(a, b);
      const lerp = (t) => ({ x: b.x + (c.x - b.x) * t, y: b.y + (c.y - b.y) * t });
      const levels = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
      const colors = ['#787b86', '#f23645', '#ff9800', '#2962ff', '#4caf50', '#089981', '#787b86'];
      for (let i = 1; i < levels.length; i++) h.band([a, h.far(a, lerp(levels[i - 1])), h.far(a, lerp(levels[i]))], h.rgba(0.05, colors[i]));
      levels.forEach((t, i) => h.ray(a, lerp(t), { width: t === 0.5 ? 2 : 1, color: colors[i] }));
      h.line(b, c, { width: 1, dash: 'dashed' });
    },
  },
  flattop: {
    name: 'Flat Top/Bottom',
    points: 3,
    style: { fill: true, fillAlpha: 0.12 },
    draw(h, P, d) {
      const [a, b, c] = P;
      if (!c) return h.line(a, b);
      const fa = { x: a.x, y: c.y };
      const fb = { x: b.x, y: c.y };
      if (d.style.fill) h.band([a, b, fb, fa], h.rgba(d.style.fillAlpha ?? 0.12));
      h.line(a, b);
      h.line(fa, fb);
    },
  },
  rotrect: {
    name: 'Rotated Rectangle',
    points: 3,
    style: { fill: true },
    draw(h, P) {
      const [a, b, c] = P;
      if (!c) return h.line(a, b);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const dist = (c.x - a.x) * nx + (c.y - a.y) * ny;
      h.poly([a, b, { x: b.x + nx * dist, y: b.y + ny * dist }, { x: a.x + nx * dist, y: a.y + ny * dist }]);
    },
  },
  arc: {
    name: 'Arc',
    points: 3,
    draw(h, P, d) {
      const [a, b, c] = P;
      if (!c) return h.line(a, b, { dash: 'dotted', width: 1 });
      // circle through a, c, b
      const D = 2 * (a.x * (c.y - b.y) + c.x * (b.y - a.y) + b.x * (a.y - c.y));
      if (Math.abs(D) < 1e-6) return h.line(a, b);
      const s1 = a.x * a.x + a.y * a.y;
      const s2 = c.x * c.x + c.y * c.y;
      const s3 = b.x * b.x + b.y * b.y;
      const cx = (s1 * (c.y - b.y) + s2 * (b.y - a.y) + s3 * (a.y - c.y)) / D;
      const cy = (s1 * (b.x - c.x) + s2 * (a.x - b.x) + s3 * (c.x - a.x)) / D;
      const r = Math.hypot(a.x - cx, a.y - cy);
      const ang = (p) => Math.atan2(p.y - cy, p.x - cx);
      const t0 = ang(a);
      const t1 = ang(b);
      const tc = ang(c);
      const norm = (t) => ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      // draw the way round that passes through c
      const ccw = !(norm(tc - t0) < norm(t1 - t0));
      h.arc(cx, cy, r, t0, t1, { ccw, fill: d.style.fill });
    },
  },
  cypher: {
    name: 'Cypher Pattern',
    points: 5,
    draw(h, P, d) {
      const [x, a, b, c, dd] = P;
      if (P.length >= 3) h.band([x, a, b], h.rgba(0.15));
      if (P.length >= 5) h.band([b, c, dd], h.rgba(0.15));
      h.polyline(P);
      if (b) ratioLine(h, x, b, leg(a, b) / leg(x, a));
      if (c) ratioLine(h, x, c, leg(x, c) / leg(x, a));
      if (dd) ratioLine(h, x, dd, leg(c, dd) / leg(x, c));
      ['X', 'A', 'B', 'C', 'D'].forEach((l, i) => P[i] && pointLabel(h, P, i, l, d.style.color));
    },
  },
  threedrives: {
    name: 'Three Drives Pattern',
    points: 7,
    draw(h, P, d) {
      h.polyline(P);
      if (P[3]) ratioLine(h, P[1], P[3], leg(P[2], P[3]) / leg(P[1], P[2]));
      if (P[5]) ratioLine(h, P[3], P[5], leg(P[4], P[5]) / leg(P[3], P[4]));
      ['', 'Drive 1', 'A', 'Drive 2', 'B', 'Drive 3', ''].forEach((l, i) => P[i] && pointLabel(h, P, i, l, d.style.color));
    },
  },
  fibtimeext: {
    name: 'Trend-Based Fib Time',
    points: 3,
    draw(h, P) {
      const [a, b, c] = P;
      if (!c) return h.line(a, b, { dash: 'dashed', width: 1 });
      h.polyline([a, b, c], { dash: 'dashed', width: 1 });
      const dl = b.logical - a.logical;
      [0, 0.382, 0.5, 0.618, 1, 1.382, 1.618, 2, 2.618, 3.618, 4.236].forEach((r, i) => {
        const x = h.xOfLogical(c.logical + dl * r);
        if (x == null) return;
        const color = FIB_COLORS[i % FIB_COLORS.length];
        h.vline(x, { width: 1, color });
        h.text(String(r), x + 3, 6, { baseline: 'top', size: 11, color, noHit: true });
      });
    },
  },
};

// Toolbar layout (mirrors TradingView's left toolbar groups)
export const GROUPS = [
  {
    id: 'lines',
    title: 'Trend line tools',
    sections: [
      { title: 'Lines', tools: ['trend', 'ray', 'info', 'extended', 'angle', 'hline', 'hray', 'vline', 'crossline'] },
      { title: 'Channels', tools: ['channel', 'regression', 'flattop'] },
      { title: 'Pitchforks', tools: ['pitchfork', 'schiff', 'pitchfan'] },
    ],
  },
  {
    id: 'fib',
    title: 'Gann and Fibonacci tools',
    sections: [
      { title: 'Fibonacci', tools: ['fib', 'fibext', 'fibchannel', 'fibtime', 'fibtimeext', 'fibfan', 'fibcircles'] },
      { title: 'Gann', tools: ['gannbox', 'gannfan'] },
    ],
  },
  {
    id: 'patterns',
    title: 'Patterns',
    sections: [
      { title: 'Chart patterns', tools: ['xabcd', 'cypher', 'abcd', 'trianglepattern', 'threedrives', 'headshoulders'] },
      { title: 'Elliott waves', tools: ['elliott', 'elliottabc', 'elliotttri', 'elliottwxy'] },
      { title: 'Cycles', tools: ['cycliclines', 'timecycles', 'sineline'] },
    ],
  },
  {
    id: 'forecast',
    title: 'Forecasting and measurement tools',
    sections: [
      { title: 'Projection', tools: ['long', 'short'] },
      { title: 'Measurer', tools: ['pricerange', 'daterange', 'datepricerange'] },
      { title: 'Volume-based', tools: ['anchoredvwap', 'volprofile'] },
    ],
  },
  {
    id: 'shapes',
    title: 'Geometric shapes',
    sections: [
      { title: 'Brushes', tools: ['brush', 'highlighter'] },
      { title: 'Shapes', tools: ['rect', 'rotrect', 'circle', 'ellipse', 'triangle', 'arc', 'path', 'curve'] },
    ],
  },
  {
    id: 'annotation',
    title: 'Annotation tools',
    sections: [
      { title: 'Text & notes', tools: ['text', 'note', 'callout', 'pricelabel'] },
      { title: 'Arrows & marks', tools: ['arrow', 'arrowup', 'arrowdown', 'flag'] },
    ],
  },
];

export const DEFAULT_STYLE = { color: BLUE, width: 2, dash: 'solid', fill: false, fillAlpha: 0.15 };

export function defaultStyleFor(toolId) {
  return { ...DEFAULT_STYLE, ...(TOOLS[toolId].style || {}) };
}
