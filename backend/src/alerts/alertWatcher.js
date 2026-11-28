// Email price alerts.
// Every signed-in user's alerts are saved in the database (key "chartdesk:alerts", synced from the browser).
// This watcher follows live prices for every symbol that has an active alert with "email" on,
// and emails the account owner when one fires — even when no browser is open.

const ALERTS_KEY = 'chartdesk:alerts';
const FIRED_KEY = 'server:alerts-fired'; // private to the server: { alertId: firedAtMs } for one-time alerts
const RELOAD_MS = 30_000; // pick up new/edited alerts every 30 s
const REPEAT_MS = 60_000; // an alert fires at most once a minute
const EMAIL_REPEAT_MS = 15 * 60_000; // "every time" alerts email at most every 15 minutes

const CONDITIONS = { cross: 'Crossing', cross_up: 'Crossing Up', cross_down: 'Crossing Down', gt: 'Greater Than', lt: 'Less Than' };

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

const parse = (v, fallback) => {
  try {
    return JSON.parse(v) ?? fallback;
  } catch {
    return fallback;
  }
};

const decimals = (n) => (n >= 1000 ? 2 : n >= 1 ? 4 : 6);
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function startAlertWatcher({ store, gateway, mailer, appUrl }) {
  if (!store) return null;
  let users = new Map(); // userId -> { alerts, fired }
  const streams = new Map(); // symbol -> stop()
  const lastPrice = new Map(); // symbol -> price
  const lastFired = new Map(); // alertId -> ms
  const lastEmail = new Map(); // alertId -> ms

  async function reload() {
    if (!store.ready()) return;
    try {
      const [alertRows, firedRows] = await Promise.all([store.findDataByKey(ALERTS_KEY), store.findDataByKey(FIRED_KEY)]);
      const fired = new Map(firedRows.map((r) => [r.userId, parse(r.value, {})]));
      const next = new Map();
      for (const r of alertRows) {
        const alerts = parse(r.value, []).filter((a) => a && a.active && a.email !== false && a.symbol && Number.isFinite(a.price));
        const f = fired.get(r.userId) || {};
        // a one-time alert the server already emailed stays done, even if an older browser copy re-saved it as active
        const live = alerts.filter((a) => !(a.once && f[a.id] && f[a.id] >= (a.updatedAt || a.createdAt || 0)));
        if (live.length) next.set(r.userId, { alerts: live, fired: f });
      }
      users = next;
      syncStreams();
    } catch (err) {
      console.error('[alerts] reload failed:', err.message);
    }
  }

  function syncStreams() {
    const want = new Set();
    for (const u of users.values()) for (const a of u.alerts) want.add(a.symbol);
    for (const [sym, stop] of streams) {
      if (!want.has(sym)) {
        stop();
        streams.delete(sym);
        lastPrice.delete(sym);
      }
    }
    for (const sym of want) {
      if (streams.has(sym)) continue;
      try {
        streams.set(sym, gateway.watch(sym, '1d', (c) => onPrice(sym, c.close)));
      } catch (err) {
        console.warn(`[alerts] cannot watch ${sym}: ${err.message}`);
      }
    }
  }

  function onPrice(sym, cur) {
    const prev = lastPrice.get(sym);
    lastPrice.set(sym, cur);
    if (prev == null || !Number.isFinite(cur)) return;
    const now = Date.now();
    for (const [userId, u] of users) {
      for (const a of u.alerts) {
        if (a.symbol !== sym || !fires(a, prev, cur)) continue;
        const k = `${a.id}:${a.updatedAt || ''}`; // an edited/restarted alert starts fresh
        if (now - (lastFired.get(k) || 0) < REPEAT_MS) continue;
        lastFired.set(k, now);
        trigger(userId, u, a, cur).catch((err) => console.error('[alerts] trigger failed:', err.message));
      }
    }
  }

  async function trigger(userId, u, a, price) {
    const once = Boolean(a.once);
    if (once) u.alerts = u.alerts.filter((x) => x.id !== a.id); // stop watching it right away
    const now = Date.now();
    const k = `${a.id}:${a.updatedAt || ''}`;
    if (!once && now - (lastEmail.get(k) || 0) < EMAIL_REPEAT_MS) return;
    lastEmail.set(k, now);

    const user = await store.findUserById(userId);
    if (!user?.email) return;
    const p = price.toFixed(decimals(price));
    const cond = `${CONDITIONS[a.condition] || 'Crossing'} ${a.price}`;
    const text = a.message || `${a.display} ${cond}`;
    const when = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
    await mailer.send({
      to: user.email,
      subject: `🔔 Alert: ${a.display} ${cond}`,
      text: `${text}\n\n${a.display} is now ${p} (${when}).\nAlert: ${a.display} ${cond}${once ? ' · one time — it is now switched off' : ''}\n\nOpen your chart: ${appUrl}\n`,
      html: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px">
  <h2 style="margin:0 0 6px;color:#131722">🔔 ${escape(a.display)}</h2>
  <p style="margin:0 0 14px;font-size:15px">${escape(text)}</p>
  <table style="border-collapse:collapse;font-size:14px">
    <tr><td style="padding:4px 14px 4px 0;color:#787b86">Price now</td><td><b>${p}</b></td></tr>
    <tr><td style="padding:4px 14px 4px 0;color:#787b86">Condition</td><td>${escape(cond)}</td></tr>
    <tr><td style="padding:4px 14px 4px 0;color:#787b86">Time</td><td>${when}</td></tr>
    <tr><td style="padding:4px 14px 4px 0;color:#787b86">Trigger</td><td>${once ? 'Only once (now switched off)' : 'Every time'}</td></tr>
  </table>
  <p style="margin:18px 0"><a href="${appUrl}" style="display:inline-block;padding:10px 18px;background:#2962ff;color:#fff;border-radius:6px;text-decoration:none">Open Sanathya Trading</a></p>
  <p style="color:#787b86;font-size:12px">You get this email because the alert has "Send email" turned on. Edit or delete it in the Alerts panel.</p>
</div>`,
    });
    console.log(`[alerts] emailed ${user.email}: ${a.display} ${cond} at ${p}`);

    // remember it, and switch a one-time alert off in the saved alerts (the browser picks this up on its next load)
    if (once) {
      u.fired[a.id] = now;
      const current = parse((await store.getAllData(userId))[ALERTS_KEY], []);
      const updated = current.map((x) => (x.id === a.id ? { ...x, active: false, triggeredAt: now, timesTriggered: (x.timesTriggered || 0) + 1 } : x));
      await store.putData(userId, { [ALERTS_KEY]: JSON.stringify(updated), [FIRED_KEY]: JSON.stringify(u.fired) });
    }
  }

  reload();
  const timer = setInterval(reload, RELOAD_MS);
  return {
    reload,
    stop() {
      clearInterval(timer);
      for (const stop of streams.values()) stop();
      streams.clear();
    },
    stats: () => ({ users: users.size, alerts: [...users.values()].reduce((n, u) => n + u.alerts.length, 0), symbols: streams.size }),
  };
}
