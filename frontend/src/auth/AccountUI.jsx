import { useEffect, useRef, useState } from 'react';
import { Modal } from '../chart/Dialogs.jsx';
import {
  getSession,
  subscribeSession,
  signIn,
  register,
  signOut,
  flush,
  clearPrompt,
  forgotPassword,
  resetPassword,
  updateProfile,
  changePassword,
  signOutOtherDevices,
  deleteAccount,
  savedSummary,
} from './session.js';

export function useSession() {
  const [s, setS] = useState(getSession);
  useEffect(() => subscribeSession(setS), []);
  return s;
}

const errText = (err) => (err.status === 0 ? 'Cannot reach the backend. Is it running?' : err.message);

// ---------------- Sign in / Create account / Forgot password ----------------

export function AuthDialog({ onClose, accounts, reason }) {
  const [mode, setMode] = useState('signin'); // signin | register | forgot
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const emailRef = useRef(null);
  useEffect(() => emailRef.current?.focus(), [mode]);

  const unavailable = accounts && (!accounts.configured || !accounts.connected);
  const go = (m) => {
    setMode(m);
    setError('');
    setNotice('');
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (mode === 'signin') await signIn(email, password);
      else if (mode === 'register') await register(name, email, password);
      else {
        const r = await forgotPassword(email);
        setNotice(r.message);
        setBusy(false);
      }
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };

  const title = mode === 'signin' ? 'Sign in to Sanathya Trading' : mode === 'register' ? 'Create your account' : 'Reset your password';

  return (
    <Modal title={title} onClose={onClose} width={400} className="auth-dialog">
      {mode !== 'forgot' && (
        <div className="auth-tabs">
          <button className={mode === 'signin' ? 'active' : ''} onClick={() => go('signin')}>
            Sign in
          </button>
          <button className={mode === 'register' ? 'active' : ''} onClick={() => go('register')}>
            Create account
          </button>
        </div>
      )}

      {reason && mode !== 'forgot' && (
        <div className="auth-reason">
          <b>Sign in to use {reason}.</b> It's free — create an account to unlock drawing tools, indicators, symbol search,
          watchlists and alerts, saved to your account.
        </div>
      )}

      {unavailable && (
        <div className="auth-warn">
          {accounts.offline
            ? 'Cannot reach the backend. Start it with npm run dev in the backend folder.'
            : !accounts.configured
              ? 'Accounts are not set up yet: add MONGODB_URI to backend/.env and restart the backend.'
              : 'The database is not connected. Check MONGODB_URI and MongoDB Atlas → Network Access, then restart the backend.'}
        </div>
      )}

      {mode === 'forgot' && (
        <p className="auth-intro">Enter the email you signed up with. We'll send you a link to choose a new password.</p>
      )}

      <form className="auth-form" onSubmit={submit}>
        {mode === 'register' && (
          <label className="st-row col">
            <span>Name</span>
            <input className="md-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoComplete="name" />
          </label>
        )}
        <label className="st-row col">
          <span>Email</span>
          <input ref={emailRef} className="md-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required />
        </label>
        {mode !== 'forgot' && (
          <label className="st-row col">
            <span className="auth-pwlabel">
              Password
              {mode === 'signin' && (
                <button type="button" className="auth-link" onClick={() => go('forgot')}>
                  Forgot password?
                </button>
              )}
            </span>
            <input
              className="md-input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'At least 6 characters' : ''}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              required
            />
          </label>
        )}
        {error && <div className="auth-error">{error}</div>}
        {notice && <div className="auth-ok">{notice}</div>}
        <button className="md-btn primary auth-submit" type="submit" disabled={busy || unavailable}>
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Send reset link'}
        </button>
      </form>

      {mode === 'forgot' ? (
        <p className="md-hint">
          <button className="auth-link" onClick={() => go('signin')}>
            ← Back to sign in
          </button>
          {accounts && !accounts.email && <span> · Email sending isn't set up on this server: the link appears in the backend window.</span>}
        </p>
      ) : (
        <p className="md-hint">
          {mode === 'register'
            ? 'Your current watchlist, drawings, indicators, alerts and chart settings will be copied into the new account.'
            : 'Your watchlist, drawings, indicators, alerts and chart settings are saved to your account and load on any browser where you sign in.'}
        </p>
      )}
    </Modal>
  );
}

// ---------------- Reset password (opened from the emailed link) ----------------

export function ResetPasswordDialog({ token, onClose }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (password !== confirm) return setError('The two passwords are different.');
    setBusy(true);
    setError('');
    try {
      await resetPassword(token, password);
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="Choose a new password" onClose={onClose} width={400} className="auth-dialog">
      <form className="auth-form" onSubmit={submit}>
        <label className="st-row col">
          <span>New password</span>
          <input className="md-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete="new-password" autoFocus required />
        </label>
        <label className="st-row col">
          <span>Confirm new password</span>
          <input className="md-input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
        </label>
        {error && <div className="auth-error">{error}</div>}
        <button className="md-btn primary auth-submit" type="submit" disabled={busy}>
          {busy ? 'Please wait…' : 'Save password and sign in'}
        </button>
      </form>
      <p className="md-hint">For your security, all other devices will be signed out.</p>
    </Modal>
  );
}

// ---------------- Profile & settings ----------------

const PROFILE_TABS = ['Profile', 'Password', 'Security'];

export function ProfileDialog({ user, onClose }) {
  const [tab, setTab] = useState('Profile');
  const [name, setName] = useState(user.name || '');
  const [msg, setMsg] = useState({ text: '', ok: true });
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [delPw, setDelPw] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const summary = savedSummary();

  const run = async (fn, okText) => {
    setBusy(true);
    setMsg({ text: '', ok: true });
    try {
      await fn();
      if (okText) setMsg({ text: okText, ok: true });
    } catch (err) {
      setMsg({ text: errText(err), ok: false });
    } finally {
      setBusy(false);
    }
  };

  const switchTab = (t) => {
    setTab(t);
    setMsg({ text: '', ok: true });
  };

  const initial = (user.name || user.email || '?').trim()[0].toUpperCase();
  const stat = (n, label) => (
    <div className="pf-stat">
      <b>{n}</b>
      <span>{label}</span>
    </div>
  );

  return (
    <Modal title="Profile & settings" onClose={onClose} width={620} className="st-dialog">
      <div className="st-layout">
        <div className="st-tabs">
          {PROFILE_TABS.map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => switchTab(t)}>
              {t}
            </button>
          ))}
        </div>
        <div className="st-panel">
          {tab === 'Profile' && (
            <>
              <div className="pf-head">
                <div className="acct-big pf-avatar">{initial}</div>
                <div>
                  <div className="acct-name">{user.name || 'Trader'}</div>
                  <div className="acct-email">{user.email}</div>
                  {user.createdAt && <div className="pf-since">Member since {new Date(user.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}</div>}
                </div>
              </div>
              <label className="st-row col">
                <span>Display name</span>
                <div className="pf-inline">
                  <input className="md-input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
                  <button className="md-btn primary" disabled={busy || name.trim() === (user.name || '')} onClick={() => run(() => updateProfile(name), 'Name saved.')}>
                    Save
                  </button>
                </div>
              </label>
              <label className="st-row col">
                <span>Email</span>
                <input className="md-input" value={user.email} disabled />
              </label>
              <div className="st-title">SAVED TO YOUR ACCOUNT</div>
              <div className="pf-stats">
                {stat(summary.watchlist, 'watchlist symbols')}
                {stat(summary.drawings, `drawings on ${summary.drawingSymbols} symbol${summary.drawingSymbols === 1 ? '' : 's'}`)}
                {stat(summary.indicators, 'indicators')}
                {stat(summary.alerts, 'alerts')}
                {stat(summary.templates, 'chart templates')}
              </div>
            </>
          )}

          {tab === 'Password' && (
            <form
              className="auth-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (pw.next !== pw.confirm) return setMsg({ text: 'The two new passwords are different.', ok: false });
                run(async () => {
                  await changePassword(pw.current, pw.next);
                  setPw({ current: '', next: '', confirm: '' });
                }, 'Password changed. Other devices were signed out; this one stays signed in.');
              }}
            >
              <label className="st-row col">
                <span>Current password</span>
                <input className="md-input" type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" required />
              </label>
              <label className="st-row col">
                <span>New password</span>
                <input className="md-input" type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} placeholder="At least 6 characters" autoComplete="new-password" required />
              </label>
              <label className="st-row col">
                <span>Confirm new password</span>
                <input className="md-input" type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" required />
              </label>
              <button className="md-btn primary auth-submit" type="submit" disabled={busy}>
                {busy ? 'Please wait…' : 'Change password'}
              </button>
            </form>
          )}

          {tab === 'Security' && (
            <>
              <div className="st-title">SIGNED-IN DEVICES</div>
              <p className="pf-text">Signed in on another computer or browser you no longer use? Sign it out. This device stays signed in.</p>
              <button className="md-btn ghost" disabled={busy} onClick={() => run(signOutOtherDevices, 'All other devices have been signed out.')}>
                Sign out of all other devices
              </button>

              <div className="st-title pf-danger-title">DELETE ACCOUNT</div>
              <p className="pf-text">
                Permanently deletes your account and everything saved in it — watchlist, drawings, indicators, alerts and templates. This can't be undone.
              </p>
              {!confirmDelete ? (
                <button className="md-btn danger" onClick={() => setConfirmDelete(true)}>
                  Delete my account…
                </button>
              ) : (
                <div className="pf-delete">
                  <input className="md-input" type="password" placeholder="Enter your password to confirm" value={delPw} onChange={(e) => setDelPw(e.target.value)} autoFocus />
                  <div className="pf-inline">
                    <button className="md-btn ghost" onClick={() => (setConfirmDelete(false), setDelPw(''))}>
                      Cancel
                    </button>
                    <button className="md-btn danger solid" disabled={busy || !delPw} onClick={() => run(() => deleteAccount(delPw))}>
                      Delete permanently
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {msg.text && <div className={msg.ok ? 'auth-ok' : 'auth-error'}>{msg.text}</div>}
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Top-bar account button + menu ----------------

const STATUS_TEXT = {
  local: 'Saved in this browser only',
  saving: 'Saving…',
  saved: 'All changes saved to your account',
  offline: 'Offline — changes will be saved when the backend is back',
  error: 'Could not save — retrying',
};

export function AccountButton() {
  const s = useSession();
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(null); // 'auth' | 'profile' | 'reset'
  const [reason, setReason] = useState('');
  const [resetToken] = useState(() => new URLSearchParams(window.location.search).get('reset'));
  const ref = useRef(null);

  // opened from the password-reset email
  useEffect(() => {
    if (resetToken) setDialog('reset');
  }, [resetToken]);

  // the phone Menu tab opens these
  useEffect(() => {
    const on = (e) => {
      if (e.detail === 'profile' && getSession().user) setDialog('profile');
      if (e.detail === 'signin' && !getSession().user) setDialog('auth');
    };
    window.addEventListener('sanathya:account', on);
    return () => window.removeEventListener('sanathya:account', on);
  }, []);

  // a locked feature was clicked -> open the sign-in dialog
  useEffect(() => {
    if (s.prompt && !s.user) {
      setReason(s.prompt.reason);
      setDialog('auth');
    }
  }, [s.prompt, s.user]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const closeDialog = () => {
    if (dialog === 'reset') window.history.replaceState({}, '', '/');
    setDialog(null);
    setReason('');
    clearPrompt();
  };

  const dialogs = (
    <>
      {dialog === 'auth' && <AuthDialog accounts={s.accounts} reason={reason} onClose={closeDialog} />}
      {dialog === 'reset' && <ResetPasswordDialog token={resetToken} onClose={closeDialog} />}
      {dialog === 'profile' && s.user && <ProfileDialog user={s.user} onClose={closeDialog} />}
    </>
  );

  if (!s.user) {
    return (
      <>
        <button className="acct-signin" onClick={() => setDialog('auth')}>
          Sign in
        </button>
        {dialogs}
      </>
    );
  }

  const initial = (s.user.name || s.user.email || '?').trim()[0].toUpperCase();
  return (
    <div className="acct" ref={ref}>
      <button className={`acct-avatar st-${s.status}`} title={`${s.user.email} — ${STATUS_TEXT[s.status]}`} onClick={() => setOpen((o) => !o)}>
        {initial}
        <span className="acct-dot" />
      </button>
      {open && (
        <div className="acct-menu">
          <div className="acct-head">
            <div className="acct-big">{initial}</div>
            <div>
              <div className="acct-name">{s.user.name || 'Trader'}</div>
              <div className="acct-email">{s.user.email}</div>
            </div>
          </div>
          <div className={`acct-status st-${s.status}`}>
            <span className="acct-dot" /> {STATUS_TEXT[s.status]}
            {s.lastSaved && s.status === 'saved' && <span className="acct-time"> · {s.lastSaved.toLocaleTimeString()}</span>}
          </div>
          <button
            className="acct-item"
            onClick={() => {
              setOpen(false);
              setDialog('profile');
            }}
          >
            Profile &amp; settings
          </button>
          <button className="acct-item" onClick={() => flush()}>
            Save now
          </button>
          <button className="acct-item danger" onClick={() => signOut()}>
            Sign out
          </button>
        </div>
      )}
      {dialogs}
    </div>
  );
}
