import { useCallback, useEffect, useRef, useState } from 'react';
import { subscribeCandles, precisionFor } from '../api.js';

const KEY = 'chartdesk:alerts';

export const CONDITIONS = {
  cross: 'Crossing',
  cross_up: 'Crossing Up',
  cross_down: 'Crossing Down',
  gt: 'Greater Than',
  lt: 'Less Than',
};

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((a) => a && a.symbol && Number.isFinite(a.price)) : [];
  } catch {
    return [];
  }
}

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1175].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.connect(g);
      g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.18;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.start(t);
      o.stop(t + 0.17);
    });
    setTimeout(() => ctx.close(), 600);
  } catch {
    /* audio not available */
  }
}

/** Did the price move from `prev` to `cur` in a way that fires this alert? */
function fires(a, prev, cur) {
  const p = a.price;
  switch (a.condition) {
    case 'cross_up':
      return prev < p && cur >= p;
    case 'cross_down':
      return prev > p && cur <= p;
    case 'gt':
      return cur > p;
    case 'lt':
      return cur < p;
    default:
      return (prev < p && cur >= p) || (prev > p && cur <= p);
  }
}

/**
 * Price alerts: stored in this browser, checked against live prices for every symbol that has an
 * active alert (even if it isn't the chart being viewed).
 */
export default function useAlerts() {
  const [alerts, setAlerts] = useState(load);
  const [toasts, setToasts] = useState([]);
  const alertsRef = useRef(alerts);
  alertsRef.current = alerts;
  const lastPrice = useRef({}); // symbol -> last price seen
  const lastFired = useRef({}); // alert id -> ms (throttles "every time" alerts)

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(alerts));
    } catch {
      /* ignore */
    }
  }, [alerts]);

  const dismissToast = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const trigger = useCallback(
    (a, price) => {
      const text = a.message || `${a.display} ${CONDITIONS[a.condition]} ${a.price}`;
      const id = `${a.id}-${Date.now()}`;
      setToasts((t) => [...t.slice(-4), { id, title: `Alert on ${a.display}`, text, price: price.toFixed(precisionFor(price)), at: new Date() }]);
      setTimeout(() => dismissToast(id), 15000);
      beep();
      try {
        if ('Notification' in window && Notification.permission === 'granted') new Notification(`Alert on ${a.display}`, { body: text });
      } catch {
        /* ignore */
      }
      setAlerts((list) =>
        list.map((x) =>
          x.id === a.id ? { ...x, triggeredAt: Date.now(), timesTriggered: (x.timesTriggered || 0) + 1, active: x.once ? false : x.active } : x,
        ),
      );
    },
    [dismissToast],
  );

  // Watch live prices for every symbol that has an active alert
  const symbols = [...new Set(alerts.filter((a) => a.active).map((a) => a.symbol))].sort().join('|');
  useEffect(() => {
    if (!symbols) return undefined;
    const subs = symbols.split('|').map((sym) =>
      subscribeCandles(sym, '1d', (c) => {
        const cur = c.close;
        const prev = lastPrice.current[sym];
        lastPrice.current[sym] = cur;
        if (prev == null || !Number.isFinite(cur)) return;
        for (const a of alertsRef.current) {
          if (!a.active || a.symbol !== sym || !fires(a, prev, cur)) continue;
          const now = Date.now();
          // "Every time" alerts fire at most once a minute; level alerts (gt/lt) too
          if (now - (lastFired.current[a.id] || 0) < 60000) continue;
          lastFired.current[a.id] = now;
          trigger(a, cur);
        }
      }),
    );
    return () => subs.forEach((u) => u());
  }, [symbols, trigger]);

  const add = useCallback((a) => {
    setAlerts((list) => [...list, { id: `al-${Date.now().toString(36)}`, active: true, createdAt: Date.now(), ...a }]);
    try {
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    } catch {
      /* ignore */
    }
  }, []);
  // updatedAt lets the server re-arm a one-time email alert that you restarted or edited
  const update = useCallback((id, patch) => setAlerts((list) => list.map((a) => (a.id === id ? { ...a, ...patch, updatedAt: Date.now() } : a))), []);
  const remove = useCallback((id) => setAlerts((list) => list.filter((a) => a.id !== id)), []);

  return { alerts, add, update, remove, toasts, dismissToast };
}
