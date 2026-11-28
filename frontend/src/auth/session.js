// Accounts + cloud saving.
//
// The app keeps all its settings in localStorage under keys starting with "chartdesk:"
// (watchlist, indicators, drawings per symbol, alerts, templates, chart settings, timeframe…).
// When signed in, every change to those keys is also saved to your account, and on startup the
// account's copy is loaded into this browser — so the same setup appears on any device.

const TOKEN_KEY = 'sanathya:token';
const USER_KEY = 'sanathya:user';
const PREFIX = 'chartdesk:';
const SAVE_DELAY = 1200; // batch changes for ~1s before saving
const RETRY_DELAY = 15000;

const state = { user: readJson(USER_KEY), status: 'local', error: '', lastSaved: null, accounts: null };
const listeners = new Set();
const dirty = new Map(); // key -> value (null = deleted) waiting to be saved
const synced = new Map(); // key -> value last known to be on the server
let applyingRemote = false;
let saveTimer = null;
let hooked = false;

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function emit(patch) {
  Object.assign(state, patch);
  for (const fn of listeners) fn({ ...state });
}

/**
 * Features that need an account call guard('drawing tools') etc.
 * Signed in -> true. Otherwise the sign-in dialog opens (with the reason) and it returns false.
 * If this server has no accounts set up at all (no MONGODB_URI), nothing is locked.
 */
export function guard(reason) {
  if (state.user) return true;
  if (state.accounts && state.accounts.configured === false && !state.accounts.offline) return true;
  emit({ prompt: { reason, at: Date.now() } });
  return false;
}

export function clearPrompt() {
  emit({ prompt: null });
}

export function getSession() {
  return { ...state };
}

export function subscribeSession(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const token = () => localStorage.getItem(TOKEN_KEY);

async function call(path, { method = 'GET', body, timeout = 8000, keepalive = false } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(path, {
      method,
      keepalive,
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', ...(token() ? { authorization: `Bearer ${token()}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // 5xx without our own error message = the backend itself isn't running (dev proxy answered)
      const down = res.status >= 500 && !data.error;
      const err = new Error(down ? 'The backend is not running.' : data.error || `Request failed (${res.status})`);
      err.status = down ? 0 : res.status;
      throw err;
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      const e = new Error('The server did not respond.');
      e.status = 0;
      throw e;
    }
    if (err.status === undefined) err.status = 0; // network error (backend not running)
    throw err;
  } finally {
    clearTimeout(t);
  }
}

// ---------- watching localStorage ----------

function installHook() {
  if (hooked) return;
  hooked = true;
  const set = Storage.prototype.setItem;
  const remove = Storage.prototype.removeItem;
  Storage.prototype.setItem = function setItem(key, value) {
    set.call(this, key, value);
    if (this === window.localStorage) onLocalChange(String(key), String(value));
  };
  Storage.prototype.removeItem = function removeItem(key) {
    remove.call(this, key);
    if (this === window.localStorage) onLocalChange(String(key), null);
  };
  window.addEventListener('beforeunload', () => flush(true));
}

function onLocalChange(key, value) {
  if (!state.user || applyingRemote || !key.startsWith(PREFIX)) return;
  if (synced.has(key) ? synced.get(key) === value : value === null) {
    dirty.delete(key);
    return;
  }
  dirty.set(key, value);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flush(), SAVE_DELAY);
}

function localKeys() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(PREFIX)) keys.push(k);
  }
  return keys;
}

export async function flush(onUnload = false) {
  clearTimeout(saveTimer);
  if (!state.user || !dirty.size) return;
  const items = Object.fromEntries(dirty);
  dirty.clear();
  if (!onUnload) emit({ status: 'saving', error: '' });
  try {
    await call('/api/sync', { method: 'PUT', body: { items }, keepalive: onUnload, timeout: 15000 });
    for (const [k, v] of Object.entries(items)) {
      if (v === null) synced.delete(k);
      else synced.set(k, v);
    }
    if (!onUnload) emit({ status: dirty.size ? 'saving' : 'saved', lastSaved: new Date(), error: '' });
  } catch (err) {
    // put the changes back (unless something newer replaced them) and retry later
    for (const [k, v] of Object.entries(items)) if (!dirty.has(k)) dirty.set(k, v);
    if (err.status === 401) return signOutLocally();
    if (!onUnload) {
      emit({ status: err.status === 0 ? 'offline' : 'error', error: err.message });
      saveTimer = setTimeout(() => flush(), RETRY_DELAY);
    }
  }
}

// ---------- startup ----------

/** Load the account's saved data into this browser. Runs before the app first renders. */
async function pull() {
  const { items } = await call('/api/sync', { timeout: 6000 });
  const cloudKeys = Object.keys(items || {});
  if (!cloudKeys.length) {
    // brand-new account: keep what's in this browser and upload it
    for (const k of localKeys()) dirty.set(k, localStorage.getItem(k));
    synced.clear();
    return;
  }
  // the account's copy wins: replace this browser's settings with it
  applyingRemote = true;
  try {
    for (const k of localKeys()) if (!(k in items)) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
  } finally {
    applyingRemote = false;
  }
  synced.clear();
  for (const [k, v] of Object.entries(items)) synced.set(k, v);
}

export async function initSession() {
  installHook();
  call('/api/auth/status', { timeout: 4000 })
    .then((s) => emit({ accounts: s }))
    .catch(() => emit({ accounts: { configured: false, connected: false, offline: true } }));

  if (!token()) {
    emit({ user: null, status: 'local' });
    return;
  }
  try {
    const { user } = await call('/api/auth/me', { timeout: 4000 });
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    emit({ user, status: 'saving' });
    await pull();
    emit({ status: 'saved', lastSaved: new Date() });
    if (dirty.size) flush();
  } catch (err) {
    if (err.status === 401) return signOutLocally();
    // backend offline / database down: keep working from this browser's copy, retry saving later
    emit({ user: state.user, status: 'offline', error: err.message });
  }
}

// ---------- sign in / out ----------

async function finishSignIn(data) {
  localStorage.setItem(TOKEN_KEY, data.token);
  localStorage.setItem(USER_KEY, JSON.stringify(data.user));
  window.location.reload(); // startup loads (or uploads) the account's data
}

export async function signIn(email, password) {
  await finishSignIn(await call('/api/auth/login', { method: 'POST', body: { email, password } }));
}

export async function register(name, email, password) {
  await finishSignIn(await call('/api/auth/register', { method: 'POST', body: { name, email, password } }));
}

// ---------- account management ----------

/** Replace this device's sign-in token (after a password change etc.) without reloading */
function applyNewToken(data) {
  localStorage.setItem(TOKEN_KEY, data.token);
  localStorage.setItem(USER_KEY, JSON.stringify(data.user));
  emit({ user: data.user });
}

export async function forgotPassword(email) {
  return call('/api/auth/forgot', { method: 'POST', body: { email }, timeout: 20000 });
}

/** From the emailed link: set a new password and sign in */
export async function resetPassword(resetToken, password) {
  const data = await call('/api/auth/reset', { method: 'POST', body: { token: resetToken, password } });
  window.history.replaceState({}, '', '/');
  await finishSignIn(data);
}

export async function updateProfile(name) {
  const { user } = await call('/api/auth/me', { method: 'PATCH', body: { name } });
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  emit({ user });
  return user;
}

export async function changePassword(current, password) {
  applyNewToken(await call('/api/auth/change-password', { method: 'POST', body: { current, password } }));
}

export async function signOutOtherDevices() {
  applyNewToken(await call('/api/auth/logout-all', { method: 'POST' }));
}

export async function deleteAccount(password) {
  await call('/api/auth/me', { method: 'DELETE', body: { password } });
  dirty.clear();
  signOutLocally();
  clearLocalData();
  window.location.reload();
}

/** Counts of what is saved (for the profile page) */
export function savedSummary() {
  const parse = (k) => {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null');
    } catch {
      return null;
    }
  };
  let drawings = 0;
  let symbols = 0;
  for (const k of localKeys()) {
    if (!k.startsWith(`${PREFIX}drawings:`)) continue;
    const n = (parse(k) || []).length;
    drawings += n;
    if (n) symbols += 1;
  }
  const len = (k) => (Array.isArray(parse(k)) ? parse(k).length : 0);
  return {
    watchlist: len(`${PREFIX}watchlist`),
    indicators: (parse(`${PREFIX}charts`)?.panes || []).reduce((n, p) => n + (p.indicators?.length || 0), 0) || len(`${PREFIX}indicators`),
    alerts: len(`${PREFIX}alerts`),
    templates: len(`${PREFIX}templates`),
    drawings,
    drawingSymbols: symbols,
  };
}

function clearLocalData() {
  applyingRemote = true;
  try {
    for (const k of localKeys()) localStorage.removeItem(k);
  } finally {
    applyingRemote = false;
  }
}

function signOutLocally() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  dirty.clear();
  synced.clear();
  emit({ user: null, status: 'local', error: '' });
}

/** Saves pending changes, then removes this account's data from this browser. */
export async function signOut() {
  await flush();
  signOutLocally();
  clearLocalData();
  window.location.reload();
}
