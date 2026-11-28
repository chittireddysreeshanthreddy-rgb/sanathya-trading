import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Painter, hitShapes } from './painter.js';
import { TOOLS, defaultStyleFor } from './tools.js';
import DrawingToolbar from './DrawingToolbar.jsx';
import DrawingProps from './DrawingProps.jsx';

const storageKey = (symbol) => `chartdesk:drawings:${symbol}`;
let seq = 0;
const newId = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;
const clone = (v) => JSON.parse(JSON.stringify(v));

function loadDrawings(symbol) {
  try {
    const list = JSON.parse(localStorage.getItem(storageKey(symbol)) || '[]');
    return Array.isArray(list) ? list.filter((d) => TOOLS[d.type]) : [];
  } catch {
    return [];
  }
}

function durationText(sec) {
  sec = Math.abs(Math.round(sec));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}

const COARSE = window.matchMedia?.('(pointer: coarse)').matches;
const ANCHOR_R = COARSE ? 7 : 5; // drawn size of the drag handles
const ANCHOR_HIT = COARSE ? 22 : 8; // how close a tap/click must be to grab one

/**
 * Wraps the chart, draws on a canvas overlay, and handles all drawing interaction.
 * props.api = { chart, series, dataRef } once the chart exists.
 */
// One drawing toolbar for all charts (like TradingView): the chosen tool, magnet, stay-in-drawing-mode,
// lock and hide apply to every chart, so a tool picked once works in whichever chart you click.
const uiStore = {
  state: { tool: 'cross', magnet: false, stay: false, locked: false, hidden: false },
  subs: new Set(),
  set(next) {
    this.state = typeof next === 'function' ? next(this.state) : next;
    this.subs.forEach((fn) => fn(this.state));
  },
};
export const setSharedUi = (next) => uiStore.set(next);
export function useSharedUi() {
  const [ui, setUi] = useState(uiStore.state);
  useEffect(() => {
    uiStore.subs.add(setUi);
    setUi(uiStore.state);
    return () => uiStore.subs.delete(setUi);
  }, []);
  return [ui, setSharedUi];
}

// Lets two charts showing the same symbol (multi-chart layout) share drawings live
const DRAW_EVENT = 'chartdesk:drawings-changed';

function DrawingLayer({ api, symbol, tfSec, fmt, onContextMenu, children, active = true, toolbarHost = null }, ref) {
  const activeRef = useRef(active);
  activeRef.current = active;
  const instanceId = useRef(Math.random().toString(36).slice(2));
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  const apiRef = useRef(api);
  const tfRef = useRef(tfSec);
  const fmtRef = useRef(fmt);
  apiRef.current = api;
  tfRef.current = tfSec;
  fmtRef.current = fmt;

  // Mutable drawing state (kept out of React so mouse moves don't re-render)
  const [S] = useState(() => ({
    drawings: loadDrawings(symbol),
    selected: null,
    hover: null,
    draft: null,
    drag: null,
    shapes: new Map(),
    anchors: new Map(),
    history: [],
    clipboard: null, // copied drawing (Ctrl+C / context menu Copy)
    vline: null, // "Lock vertical cursor line by time": a time, or null
  }));
  const onContextMenuRef = useRef(onContextMenu);
  onContextMenuRef.current = onContextMenu;

  const [ui, setUi] = useSharedUi();
  const uiRef = useRef(ui);
  uiRef.current = ui;
  const [focusText, setFocusText] = useState(false);
  const [, setTick] = useState(0);
  const rerender = useCallback(() => setTick((n) => n + 1), []);

  // ---------- persistence & history ----------

  const save = useCallback(() => {
    try {
      localStorage.setItem(storageKey(symbol), JSON.stringify(S.drawings));
    } catch {
      /* storage full / blocked */
    }
    window.dispatchEvent(new CustomEvent(DRAW_EVENT, { detail: { symbol, from: instanceId.current } }));
  }, [S, symbol]);

  // another chart with the same symbol changed its drawings: reload them
  useEffect(() => {
    const onOther = (e) => {
      if (e.detail.symbol !== symbol || e.detail.from === instanceId.current) return;
      S.drawings = loadDrawings(symbol);
      if (S.selected && !S.drawings.some((d) => d.id === S.selected)) S.selected = null;
      setTick((n) => n + 1);
    };
    window.addEventListener(DRAW_EVENT, onOther);
    return () => window.removeEventListener(DRAW_EVENT, onOther);
  }, [S, symbol]);

  const snapshot = useCallback(() => {
    S.history.push(JSON.stringify(S.drawings));
    if (S.history.length > 100) S.history.shift();
  }, [S]);

  const undo = useCallback(() => {
    const prev = S.history.pop();
    if (prev == null) return;
    S.drawings = JSON.parse(prev);
    if (!S.drawings.some((d) => d.id === S.selected)) S.selected = null;
    save();
    rerender();
  }, [S, save, rerender]);

  const removeDrawing = useCallback(
    (id) => {
      snapshot();
      S.drawings = S.drawings.filter((d) => d.id !== id);
      if (S.selected === id) S.selected = null;
      if (S.hover === id) S.hover = null;
      save();
      rerender();
    },
    [S, snapshot, save, rerender],
  );

  // ---------- coordinate conversion ----------

  const conv = useCallback(() => {
    const a = apiRef.current;
    if (!a) return null;
    const { chart, series, dataRef } = a;
    const data = dataRef.current;
    const n = data.length;
    const bar = tfRef.current;
    const ts = chart.timeScale();

    const timeToLogical = (t) => {
      if (!n) return 0;
      if (t <= data[0].time) return (t - data[0].time) / bar;
      if (t >= data[n - 1].time) return n - 1 + (t - data[n - 1].time) / bar;
      let lo = 0;
      let hi = n - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (data[m].time <= t) lo = m;
        else hi = m;
      }
      return lo + (t - data[lo].time) / (data[hi].time - data[lo].time);
    };
    const logicalToTime = (l) => {
      if (!n) return 0;
      if (l <= 0) return data[0].time + l * bar;
      if (l >= n - 1) return data[n - 1].time + (l - (n - 1)) * bar;
      const i = Math.floor(l);
      return data[i].time + (l - i) * (data[i + 1].time - data[i].time);
    };
    return {
      data,
      n,
      ts,
      timeToLogical,
      logicalToTime,
      xOfLogical: (l) => ts.logicalToCoordinate(l),
      yOf: (p) => series.priceToCoordinate(p),
      priceAt: (y) => series.coordinateToPrice(y),
    };
  }, []);

  const toPixel = (pt, C) => {
    const logical = C.timeToLogical(pt.time);
    const x = C.xOfLogical(logical);
    const y = C.yOf(pt.price);
    if (x == null || y == null) return null;
    return { ...pt, x, y, logical };
  };

  const fromMouse = (x, y, snap, C) => {
    let l = C.ts.coordinateToLogical(x);
    let price = C.priceAt(y);
    if (l == null || price == null) return null;
    if (snap) {
      l = Math.round(l);
      const bar = C.data[l];
      if (uiRef.current.magnet && bar) {
        let best = price;
        let bd = Infinity;
        for (const v of [bar.open, bar.high, bar.low, bar.close]) {
          const dy = Math.abs(C.yOf(v) - y);
          if (dy < bd) {
            bd = dy;
            best = v;
          }
        }
        price = best;
      }
    }
    return { time: C.logicalToTime(l), price, logical: l };
  };

  // ---------- rendering (every animation frame, so it follows scroll/zoom/scale) ----------

  useEffect(() => {
    let raf;
    const render = () => {
      raf = requestAnimationFrame(render);
      const canvas = canvasRef.current;
      const a = apiRef.current;
      if (!canvas || !a) return;
      const { width: W, height: H } = a.chart.paneSize(0);
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        canvas.style.width = `${W}px`;
        canvas.style.height = `${H}px`;
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      S.shapes.clear();
      S.anchors.clear();
      const C = conv();
      if (!C || !C.n) return;

      const h = new Painter(ctx, {
        W,
        H,
        fmt: fmtRef.current,
        yOf: C.yOf,
        priceAt: C.priceAt,
        xOfLogical: C.xOfLogical,
        durationText,
        bars: (l0, l1) => {
          const out = [];
          for (let i = Math.max(0, Math.ceil(l0)); i <= Math.min(C.n - 1, Math.floor(l1)); i++) out.push({ ...C.data[i], logical: i });
          return out;
        },
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.clip();

      const list = uiRef.current.hidden ? [] : S.drawings;
      const all = S.draft ? [...list, S.draft] : list;
      for (const d of all) {
        if (d.hidden) continue;
        const def = TOOLS[d.type];
        const P = d.points.map((p) => toPixel(p, C));
        if (!P.length || P.some((p) => !p)) continue;
        const shapes = [];
        h.begin(d.style, shapes);
        try {
          def.draw(h, P, d);
        } catch (err) {
          console.error('draw failed', d.type, err);
        }
        S.shapes.set(d.id, shapes);
        const anchors = def.points === 'brush' ? [] : def.anchors ? def.anchors(P) : P.map((p, i) => ({ x: p.x, y: p.y, i }));
        S.anchors.set(d.id, anchors);

        const showAnchors = d === S.draft || d.id === S.selected || (d.id === S.hover && !S.drag);
        if (showAnchors && anchors.length) {
          for (const an of anchors) {
            ctx.beginPath();
            ctx.arc(an.x, an.y, ANCHOR_R, 0, Math.PI * 2);
            ctx.fillStyle = d.id === S.selected ? '#131722' : '#1e222d';
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.setLineDash([]);
            ctx.strokeStyle = d.locked || uiRef.current.locked ? '#787b86' : d.style.color;
            ctx.stroke();
          }
        }
      }
      if (S.vline != null) {
        const x = C.xOfLogical(C.timeToLogical(S.vline));
        if (x != null) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, H);
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = '#9598a1';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      ctx.restore();
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [S, conv]);

  // ---------- interaction ----------

  const finishDraft = useCallback(() => {
    const d = S.draft;
    S.draft = null;
    S.drag = null;
    if (!d) return;
    snapshot();
    S.drawings.push(d);
    S.selected = d.id;
    if (!uiRef.current.stay) setUi((u) => ({ ...u, tool: 'cross' }));
    if (TOOLS[d.type].hasText) setFocusText(true);
    save();
    rerender();
  }, [S, snapshot, save, rerender]);

  const cancelDraft = useCallback(() => {
    S.draft = null;
    S.drag = null;
  }, [S]);

  /** Finish a multi-point path (double-click / Enter). */
  const finishMulti = useCallback(() => {
    const d = S.draft;
    if (!d) return;
    d.points.pop(); // drop the live preview point
    while (d.points.length > 1) {
      const a = d.points[d.points.length - 1];
      const b = d.points[d.points.length - 2];
      if (a.time === b.time && a.price === b.price) d.points.pop();
      else break;
    }
    if (d.points.length >= 2) finishDraft();
    else cancelDraft();
  }, [S, finishDraft, cancelDraft]);

  useEffect(() => {
    const host = hostRef.current;
    const local = (e) => {
      const r = host.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const inPane = (p) => {
      const a = apiRef.current;
      if (!a) return false;
      const { width, height } = a.chart.paneSize(0);
      return p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height;
    };
    const block = (e) => {
      e.stopPropagation();
      e.preventDefault();
    };
    const setCursor = (c) => {
      if (host.dataset.cursor !== c) host.dataset.cursor = c;
    };

    const hitTest = (p) => {
      if (uiRef.current.hidden) return null;
      if (S.selected) {
        const an = (S.anchors.get(S.selected) || []).find((a) => Math.hypot(a.x - p.x, a.y - p.y) <= ANCHOR_HIT);
        if (an) return { id: S.selected, anchor: an.i };
      }
      for (let i = S.drawings.length - 1; i >= 0; i--) {
        const d = S.drawings[i];
        if (d.hidden) continue;
        const an = d.id === S.hover ? (S.anchors.get(d.id) || []).find((a) => Math.hypot(a.x - p.x, a.y - p.y) <= ANCHOR_HIT) : null;
        if (an) return { id: d.id, anchor: an.i };
        if (hitShapes(S.shapes.get(d.id) || [], p)) return { id: d.id, anchor: null };
      }
      return null;
    };

    const isUi = (e) => e.target instanceof Element && e.target.closest('.dp-bar, .ind-legend, .ind-settings, .cm-menu, .paid-panel, .tv-legend');

    const onDown = (e) => {
      if (e.button !== 0 || isUi(e)) return;
      const p = local(e);
      if (!inPane(p)) return;
      const C = conv();
      if (!C || !C.n) return;
      const tool = uiRef.current.tool;
      const def = TOOLS[tool];

      // ----- drawing tool active -----
      if (def) {
        block(e);
        const pt = fromMouse(p.x, p.y, def.points !== 'brush', C);
        if (!pt) return;

        if (S.draft) {
          // place the next point
          S.draft.points[S.draft.points.length - 1] = pt;
          if (def.points === 'multi' || S.draft.points.length < def.points) {
            S.draft.points.push({ ...pt });
            S.drag = { type: 'creating', downAt: p };
          } else finishDraft();
          return;
        }

        const d = { id: newId(), type: tool, points: [], style: defaultStyleFor(tool), locked: false };
        if (def.points === 'brush') {
          d.points = [pt];
          S.draft = d;
          S.drag = { type: 'brush', last: p };
          return;
        }
        if (def.create) {
          d.points = def.create(pt, { yOf: C.yOf, priceAt: C.priceAt, timeAtLogical: C.logicalToTime });
          S.draft = d;
          finishDraft();
          return;
        }
        if (def.points === 1) {
          d.points = [pt];
          S.draft = d;
          finishDraft();
          return;
        }
        d.points = [pt, { ...pt }];
        S.draft = d;
        S.drag = { type: 'creating', downAt: p, first: true };
        return;
      }

      // ----- cursor / eraser -----
      const hit = hitTest(p);
      if (!hit) {
        if (S.selected) {
          S.selected = null;
          rerender();
        }
        return; // let the chart pan
      }
      block(e);
      if (tool === 'eraser') {
        removeDrawing(hit.id);
        return;
      }
      const d = S.drawings.find((x) => x.id === hit.id);
      if (S.selected !== hit.id) {
        S.selected = hit.id;
        rerender();
      }
      if (!d || d.locked || uiRef.current.locked) return;
      const start = fromMouse(p.x, p.y, false, C);
      if (!start) return;
      S.drag = {
        type: hit.anchor != null ? 'anchor' : 'move',
        id: hit.id,
        anchor: hit.anchor,
        start,
        orig: clone(d.points),
        startLogicals: d.points.map((q) => C.timeToLogical(q.time)),
        before: JSON.stringify(S.drawings),
        moved: false,
      };
    };

    const onMove = (e) => {
      const p = local(e);
      const C = conv();
      if (!C || !C.n) return;
      const drag = S.drag;

      if (drag?.type === 'brush') {
        if (Math.hypot(p.x - drag.last.x, p.y - drag.last.y) < 3) return;
        const pt = fromMouse(p.x, p.y, false, C);
        if (pt) {
          S.draft.points.push(pt);
          drag.last = p;
        }
        return;
      }

      if (S.draft) {
        const pt = fromMouse(p.x, p.y, true, C);
        if (pt) S.draft.points[S.draft.points.length - 1] = pt;
        setCursor('crosshair');
        return;
      }

      if (drag && (drag.type === 'move' || drag.type === 'anchor')) {
        const d = S.drawings.find((x) => x.id === drag.id);
        if (!d) return;
        if (drag.type === 'anchor') {
          const pt = fromMouse(p.x, p.y, true, C);
          if (!pt) return;
          const def = TOOLS[d.type];
          if (def.onAnchor) def.onAnchor(d.points, drag.anchor, pt);
          else d.points[drag.anchor] = { time: pt.time, price: pt.price };
        } else {
          const cur = fromMouse(p.x, p.y, false, C);
          if (!cur) return;
          const dL = Math.round(cur.logical - drag.start.logical);
          const dP = cur.price - drag.start.price;
          d.points = drag.orig.map((q, i) => ({ time: C.logicalToTime(drag.startLogicals[i] + dL), price: q.price + dP }));
        }
        drag.moved = true;
        return;
      }

      if (!inPane(p)) {
        setCursor('');
        S.hover = null;
        return;
      }
      const tool = uiRef.current.tool;
      if (TOOLS[tool]) {
        setCursor('crosshair');
        return;
      }
      const hit = hitTest(p);
      S.hover = hit?.id ?? null;
      if (hit) setCursor(tool === 'eraser' ? 'erase' : hit.anchor != null ? 'grab' : 'move');
      else setCursor(tool === 'pointer' ? 'default' : tool === 'eraser' ? 'default' : 'crosshair');
    };

    const onUp = (e) => {
      const drag = S.drag;
      if (!drag) return;
      if (drag.type === 'brush') {
        if (S.draft && S.draft.points.length > 1) finishDraft();
        else cancelDraft();
        return;
      }
      if (drag.type === 'creating') {
        S.drag = null;
        const p = local(e);
        const def = S.draft && TOOLS[S.draft.type];
        // press-drag-release places the second point (like TradingView)
        if (drag.first && def && Math.hypot(p.x - drag.downAt.x, p.y - drag.downAt.y) > 6 && def.points !== 'multi') {
          if (def.points === 2) finishDraft();
          else S.draft.points.push({ ...S.draft.points[S.draft.points.length - 1] });
        }
        return;
      }
      if (drag.moved) {
        S.history.push(drag.before);
        save();
      }
      S.drag = null;
      rerender();
    };

    const onDbl = (e) => {
      if (isUi(e)) return;
      const p = local(e);
      if (!inPane(p)) return;
      if (S.draft && TOOLS[S.draft.type].points === 'multi') {
        block(e);
        finishMulti();
        return;
      }
      const hit = hitTest(p);
      if (hit) {
        block(e);
        const d = S.drawings.find((x) => x.id === hit.id);
        S.selected = hit.id;
        if (d && TOOLS[d.type].hasText) setFocusText(true);
        rerender();
      }
    };

    const onContext = (e) => {
      if (isUi(e)) return;
      if (S.draft) {
        block(e);
        if (TOOLS[S.draft.type].points === 'multi') finishMulti();
        else cancelDraft();
        return;
      }
      const p = local(e);
      if (!inPane(p)) {
        // right-click on the price axis or the time axis -> their own menus
        const a = apiRef.current;
        if (!a) return;
        const { width, height } = a.chart.paneSize(0);
        const H = hostRef.current.clientHeight;
        const area = p.y >= H - a.chart.timeScale().height() && p.x <= width ? 'time' : p.x > width && p.y <= height ? 'price' : null;
        if (!area) return;
        block(e);
        onContextMenuRef.current?.({ x: p.x, y: p.y, area });
        return;
      }
      block(e);
      const C = conv();
      const pt = C && C.n ? fromMouse(p.x, p.y, false, C) : null;
      const hit = hitTest(p);
      if (hit) {
        S.selected = hit.id;
        rerender();
      }
      onContextMenuRef.current?.({ x: p.x, y: p.y, drawingId: hit?.id ?? null, time: pt?.time ?? null, price: pt?.price ?? null });
    };

    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !activeRef.current) return;
      if (e.key === 'Escape') {
        if (S.draft) {
          if (TOOLS[S.draft.type].points === 'multi') finishMulti();
          else cancelDraft();
        } else {
          S.selected = null;
          setUi((u) => ({ ...u, tool: 'cross' }));
        }
        rerender();
      } else if (e.key === 'Enter' && S.draft && TOOLS[S.draft.type].points === 'multi') {
        finishMulti();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && S.selected) {
        e.preventDefault();
        removeDrawing(S.selected);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && S.selected) {
        const d = S.drawings.find((x) => x.id === S.selected);
        if (d) S.clipboard = clone(d);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && S.clipboard) {
        e.preventDefault();
        pasteRef.current?.();
      }
    };

    // ----- touch (phones/tablets): the same handlers, fed from the first finger -----
    // A touch that starts a drawing or grabs one is kept from the chart (no panning);
    // any other touch goes to the chart as usual (pan, pinch-zoom, long-press crosshair).
    let touchOwned = false;
    const fromTouch = (e, list) => {
      const t = (list || e.touches)[0] || e.changedTouches[0];
      let blocked = false;
      return {
        ev: {
          button: 0,
          clientX: t.clientX,
          clientY: t.clientY,
          target: e.target,
          stopPropagation: () => (blocked = true),
          preventDefault: () => (blocked = true),
        },
        blocked: () => blocked,
      };
    };
    const onTouchStart = (e) => {
      if (e.touches.length !== 1) return;
      const { ev, blocked } = fromTouch(e);
      onMove(ev); // lets a pending drawing follow the finger before the point is placed
      onDown(ev);
      touchOwned = blocked() || Boolean(S.drag) || Boolean(S.draft);
      if (touchOwned) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onTouchMove = (e) => {
      if (!touchOwned) return;
      e.preventDefault();
      e.stopPropagation();
      onMove(fromTouch(e).ev);
    };
    const onTouchEnd = (e) => {
      if (!touchOwned) return;
      e.preventDefault();
      e.stopPropagation();
      touchOwned = false;
      onUp(fromTouch(e, e.changedTouches).ev);
    };
    host.addEventListener('touchstart', onTouchStart, { capture: true, passive: false });
    host.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
    host.addEventListener('touchend', onTouchEnd, { capture: true, passive: false });

    host.addEventListener('mousedown', onDown, true);
    host.addEventListener('dblclick', onDbl, true);
    host.addEventListener('contextmenu', onContext, true);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onKey);
    return () => {
      host.removeEventListener('touchstart', onTouchStart, true);
      host.removeEventListener('touchmove', onTouchMove, true);
      host.removeEventListener('touchend', onTouchEnd, true);
      host.removeEventListener('mousedown', onDown, true);
      host.removeEventListener('dblclick', onDbl, true);
      host.removeEventListener('contextmenu', onContext, true);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [S, conv, finishDraft, cancelDraft, finishMulti, removeDrawing, undo, save, rerender]);

  // Switching tools cancels an unfinished drawing
  useEffect(() => {
    if (S.draft && S.draft.type !== ui.tool) cancelDraft();
  }, [ui.tool, S, cancelDraft]);

  // ---------- API for the chart (context menu, object tree, templates) ----------

  const paste = useCallback(
    (at) => {
      if (!S.clipboard) return;
      const C = conv();
      if (!C || !C.n) return;
      snapshot();
      const copy = clone(S.clipboard);
      copy.id = newId();
      copy.locked = false;
      copy.hidden = false;
      const first = copy.points[0];
      const dL = at ? C.timeToLogical(at.time) - C.timeToLogical(first.time) : 5;
      const dP = at ? at.price - first.price : 0;
      copy.points = copy.points.map((q) => ({ time: C.logicalToTime(C.timeToLogical(q.time) + dL), price: q.price + dP }));
      S.drawings.push(copy);
      S.selected = copy.id;
      save();
      rerender();
    },
    [S, conv, snapshot, save, rerender],
  );
  const pasteRef = useRef(paste);
  pasteRef.current = paste;

  const update = useCallback(
    (id, patch) => {
      const d = S.drawings.find((x) => x.id === id);
      if (!d) return;
      snapshot();
      Object.assign(d, patch);
      if (patch.hidden && S.selected === id) S.selected = null;
      save();
      rerender();
    },
    [S, snapshot, save, rerender],
  );

  useImperativeHandle(
    ref,
    () => ({
      list: () => S.drawings.map((d) => ({ id: d.id, type: d.type, name: TOOLS[d.type].name, hidden: !!d.hidden, locked: !!d.locked, color: d.style.color })),
      count: () => S.drawings.length,
      removeAll: () => {
        if (!S.drawings.length) return;
        snapshot();
        S.drawings = [];
        S.selected = null;
        save();
        rerender();
      },
      remove: (id) => removeDrawing(id),
      select: (id) => {
        S.selected = id;
        rerender();
      },
      setHidden: (id, hidden) => update(id, { hidden }),
      setLocked: (id, locked) => update(id, { locked }),
      copy: (id) => {
        const d = S.drawings.find((x) => x.id === id);
        if (d) S.clipboard = clone(d);
      },
      clone: (id) => {
        const d = S.drawings.find((x) => x.id === id);
        if (!d) return;
        S.clipboard = clone(d);
        paste();
      },
      canPaste: () => Boolean(S.clipboard),
      paste: (at) => paste(at),
      getVLine: () => S.vline,
      setVLine: (time) => {
        S.vline = time;
        rerender();
      },
    }),
    [S, snapshot, save, rerender, removeDrawing, update, paste],
  );

  // ---------- props bar actions ----------

  const selected = S.drawings.find((d) => d.id === S.selected) || null;

  const changeSelected = useCallback(
    (patch) => {
      const d = S.drawings.find((x) => x.id === S.selected);
      if (!d) return;
      if ('__locked' in patch) {
        d.locked = patch.__locked;
        delete patch.__locked;
      }
      Object.assign(d.style, patch);
      save();
      rerender();
    },
    [S, save, rerender],
  );

  const cloneSelected = useCallback(() => {
    const d = S.drawings.find((x) => x.id === S.selected);
    if (!d) return;
    snapshot();
    const C = conv();
    const copy = clone(d);
    copy.id = newId();
    copy.locked = false;
    if (C) copy.points = copy.points.map((q) => ({ time: C.logicalToTime(C.timeToLogical(q.time) + 5), price: q.price }));
    S.drawings.push(copy);
    S.selected = copy.id;
    save();
    rerender();
  }, [S, snapshot, conv, save, rerender]);

  const removeAll = useCallback(() => {
    if (!S.drawings.length || !window.confirm(`Remove all ${S.drawings.length} drawings on this symbol?`)) return;
    snapshot();
    S.drawings = [];
    S.selected = null;
    save();
    rerender();
  }, [S, snapshot, save, rerender]);

  // the phone's drawing sheet asks the selected chart to undo / remove all
  useEffect(() => {
    const on = (e) => {
      if (!activeRef.current) return;
      if (e.detail === 'undo') undo();
      if (e.detail === 'removeAll') removeAll();
    };
    window.addEventListener('sanathya:draw', on);
    return () => window.removeEventListener('sanathya:draw', on);
  }, [undo, removeAll]);

  return (
    <div className="dl-root">
      {(() => {
        const bar = <DrawingToolbar ui={ui} setUi={setUi} onRemoveAll={removeAll} onUndo={undo} count={S.drawings.length} />;
        if (COARSE && window.matchMedia('(max-width: 768px), (max-height: 500px)').matches) return null; // phones use the draw sheet
        if (toolbarHost) return createPortal(bar, toolbarHost);
        return active ? bar : null;
      })()}
      <div className="chart-area" ref={hostRef} data-tool={ui.tool}>
        {children}
        <canvas ref={canvasRef} className="draw-canvas" />
        {selected && !ui.hidden && (
          <DrawingProps
            key={selected.id}
            drawing={selected}
            onChange={changeSelected}
            onBeginEdit={snapshot}
            onDelete={() => removeDrawing(selected.id)}
            onClone={cloneSelected}
            focusText={focusText}
            onFocused={() => setFocusText(false)}
          />
        )}
      </div>
    </div>
  );
}

export default forwardRef(DrawingLayer);
