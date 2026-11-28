// Canvas painter used by every drawing tool.
// Each primitive is drawn AND recorded, so the same code gives us hit-testing for free.

// fingers need bigger targets than a mouse pointer
const COARSE = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
export const HIT_TOLERANCE = COARSE ? 13 : 6;

export function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function distToSeg(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function pointInPoly(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Test recorded primitives against a mouse point. */
export function hitShapes(shapes, p) {
  for (const s of shapes) {
    switch (s.t) {
      case 'seg':
        if (distToSeg(p, s.a, s.b) <= HIT_TOLERANCE) return true;
        break;
      case 'poly':
        if (pointInPoly(p, s.pts)) return true;
        break;
      case 'rect':
        if (p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h) return true;
        break;
      case 'ellipse': {
        const nx = (p.x - s.cx) / Math.max(s.rx, 1);
        const ny = (p.y - s.cy) / Math.max(s.ry, 1);
        const r = Math.hypot(nx, ny);
        const tol = HIT_TOLERANCE / Math.max(Math.min(s.rx, s.ry), 1);
        if (s.fill ? r <= 1 + tol : Math.abs(r - 1) <= tol) return true;
        break;
      }
      default:
    }
  }
  return false;
}

const DASHES = { solid: [], dashed: [6, 4], dotted: [2, 3] };
const FAR = 20000;

export class Painter {
  /**
   * @param ctx   canvas 2d context (already scaled for devicePixelRatio)
   * @param env   { W, H, fmt, yOf, priceAt, barsBetween, bars, durationText }
   */
  constructor(ctx, env) {
    this.ctx = ctx;
    Object.assign(this, env);
    this.shapes = [];
    this.style = {};
  }

  begin(style, shapes) {
    this.style = style;
    this.shapes = shapes;
  }

  rgba(alpha, color = this.style.color) {
    return hexToRgba(color, alpha);
  }

  stroke(o = {}) {
    const ctx = this.ctx;
    ctx.strokeStyle = o.color || this.style.color;
    ctx.lineWidth = o.width ?? this.style.width ?? 2;
    ctx.setLineDash(DASHES[o.dash || this.style.dash || 'solid']);
    ctx.globalAlpha = o.alpha ?? 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }

  // ----- lines -----

  line(a, b, o = {}) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    this.stroke(o);
    if (!o.noHit) this.shapes.push({ t: 'seg', a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } });
    if (o.arrowEnd) this.arrowHead(a, b, o);
    if (o.arrowStart) this.arrowHead(b, a, o);
  }

  far(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: a.x + (dx / len) * FAR, y: a.y + (dy / len) * FAR };
  }

  /** From a through b to the edge of the chart. */
  ray(a, b, o) {
    if (a.x === b.x && a.y === b.y) return this.line(a, b, o);
    this.line(a, this.far(a, b), o);
  }

  /** Infinite line through a and b. */
  extended(a, b, o) {
    if (a.x === b.x && a.y === b.y) return this.line(a, b, o);
    this.line(this.far(b, a), this.far(a, b), o);
  }

  hline(y, o) {
    this.line({ x: -10, y }, { x: this.W + 10, y }, o);
  }

  vline(x, o) {
    this.line({ x, y: -10 }, { x, y: this.H + 10 }, o);
  }

  polyline(pts, o = {}) {
    if (pts.length < 2) return;
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    this.stroke(o);
    ctx.lineCap = 'butt';
    if (!o.noHit) for (let i = 1; i < pts.length; i++) this.shapes.push({ t: 'seg', a: pts[i - 1], b: pts[i] });
  }

  arrowHead(from, to, o = {}) {
    const ctx = this.ctx;
    const size = 8 + (o.width ?? this.style.width ?? 2) * 2;
    const ang = Math.atan2(to.y - from.y, to.x - from.x);
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - size * Math.cos(ang - 0.45), to.y - size * Math.sin(ang - 0.45));
    ctx.lineTo(to.x - size * Math.cos(ang + 0.45), to.y - size * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fillStyle = o.color || this.style.color;
    ctx.fill();
  }

  // ----- areas -----

  poly(pts, o = {}) {
    if (pts.length < 2) return;
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    if (o.close !== false) ctx.closePath();
    const fill = o.fill ?? this.style.fill;
    if (fill) {
      ctx.fillStyle = o.fillColor || this.rgba(o.fillAlpha ?? this.style.fillAlpha ?? 0.15, o.color);
      ctx.fill();
      if (!o.noHit) this.shapes.push({ t: 'poly', pts: pts.map((p) => ({ x: p.x, y: p.y })) });
    }
    if (o.stroke !== false) {
      this.stroke(o);
      if (!o.noHit) {
        const n = pts.length;
        for (let i = 1; i < n; i++) this.shapes.push({ t: 'seg', a: pts[i - 1], b: pts[i] });
        if (o.close !== false) this.shapes.push({ t: 'seg', a: pts[n - 1], b: pts[0] });
      }
    }
  }

  rect(a, b, o) {
    this.poly([{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }], o);
  }

  /** Fill only (no outline, no hit) — used for bands. */
  band(pts, color) {
    this.poly(pts, { fill: true, fillColor: color, stroke: false, noHit: true });
  }

  ellipse(cx, cy, rx, ry, o = {}) {
    const ctx = this.ctx;
    rx = Math.abs(rx);
    ry = Math.abs(ry);
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(rx, 0.5), Math.max(ry, 0.5), 0, 0, Math.PI * 2);
    const fill = o.fill ?? this.style.fill;
    if (fill) {
      ctx.fillStyle = o.fillColor || this.rgba(this.style.fillAlpha ?? 0.15, o.color);
      ctx.fill();
    }
    this.stroke(o);
    if (!o.noHit) this.shapes.push({ t: 'ellipse', cx, cy, rx, ry, fill });
  }

  /** Circular arc (angles in radians, canvas direction); sampled for hit-testing. */
  arc(cx, cy, r, start, end, o = {}) {
    const ctx = this.ctx;
    r = Math.max(Math.abs(r), 0.5);
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, end, Boolean(o.ccw));
    const fill = o.fill ?? false;
    if (fill) {
      ctx.fillStyle = o.fillColor || this.rgba(this.style.fillAlpha ?? 0.15, o.color);
      ctx.fill();
    }
    this.stroke(o);
    if (o.noHit) return;
    let sweep = end - start;
    if (o.ccw && sweep > 0) sweep -= Math.PI * 2;
    if (!o.ccw && sweep < 0) sweep += Math.PI * 2;
    let prev = { x: cx + r * Math.cos(start), y: cy + r * Math.sin(start) };
    for (let i = 1; i <= 32; i++) {
      const t = start + (sweep * i) / 32;
      const p = { x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) };
      this.shapes.push({ t: 'seg', a: prev, b: p });
      prev = p;
    }
  }

  quad(a, c, b, o = {}) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
    this.stroke(o);
    // sample for hit-testing
    let prev = a;
    for (let i = 1; i <= 24; i++) {
      const t = i / 24;
      const p = {
        x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
        y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * c.y + t * t * b.y,
      };
      this.shapes.push({ t: 'seg', a: prev, b: p });
      prev = p;
    }
  }

  // ----- text -----

  /**
   * o: { color, size, bold, align: left|center|right, baseline: top|middle|bottom, bg, border, pad, noHit }
   * Returns the box { x, y, w, h }.
   */
  text(str, x, y, o = {}) {
    const ctx = this.ctx;
    const size = o.size || 12;
    const lines = String(str ?? '').split('\n');
    ctx.font = `${o.bold ? '600 ' : ''}${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    const lh = Math.round(size * 1.3);
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const h = lh * lines.length;
    const pad = o.pad ?? (o.bg ? 5 : 0);
    let bx = x;
    if (o.align === 'center') bx = x - w / 2;
    else if (o.align === 'right') bx = x - w;
    let by = y;
    if (o.baseline === 'middle' || !o.baseline) by = y - h / 2;
    else if (o.baseline === 'bottom') by = y - h;

    const box = { x: bx - pad, y: by - pad, w: w + pad * 2, h: h + pad * 2 };
    if (o.bg) {
      ctx.fillStyle = o.bg;
      ctx.beginPath();
      ctx.roundRect(box.x, box.y, box.w, box.h, 3);
      ctx.fill();
      if (o.border) {
        ctx.strokeStyle = o.border;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    ctx.fillStyle = o.color || this.style.color;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    lines.forEach((l, i) => ctx.fillText(l, bx, by + i * lh + (lh - size) / 2));
    if (!o.noHit) this.shapes.push({ t: 'rect', ...box });
    return box;
  }
}
