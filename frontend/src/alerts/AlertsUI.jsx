import { useState } from 'react';
import { Modal } from '../chart/Dialogs.jsx';
import MenuIcon from '../chart/MenuIcons.jsx';
import { CONDITIONS } from './useAlerts.js';
import { useSession } from '../auth/AccountUI.jsx';

// ---------------- Create / edit alert (TradingView "Create alert" dialog) ----------------

export function AlertDialog({ draft, onSave, onClose }) {
  const [condition, setCondition] = useState(draft.condition || 'cross');
  const [price, setPrice] = useState(String(draft.price ?? ''));
  const [once, setOnce] = useState(draft.once ?? true);
  const [message, setMessage] = useState(draft.message || '');
  const [email, setEmail] = useState(draft.email ?? true);
  const session = useSession();
  const emailReady = Boolean(session.user && session.accounts?.email);
  const value = Number(price);
  const ok = Number.isFinite(value) && price.trim() !== '';
  const auto = `${draft.display} ${CONDITIONS[condition]} ${ok ? value : '…'}`;

  const save = () => {
    if (!ok) return;
    onSave({ symbol: draft.symbol, display: draft.display, condition, price: value, once, email, message: message.trim() || auto });
    onClose();
  };

  return (
    <Modal
      title={`${draft.id ? 'Edit' : 'Create'} alert on ${draft.display}`}
      onClose={onClose}
      width={440}
      footer={
        <>
          <span className="md-grow" />
          <button className="md-btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="md-btn primary" disabled={!ok} onClick={save}>
            {draft.id ? 'Save' : 'Create'}
          </button>
        </>
      }
    >
      <div className="al-form">
        <label className="st-row col">
          <span>Condition</span>
          <div className="al-cond">
            <span className="al-sym">{draft.display}</span>
            <select value={condition} onChange={(e) => setCondition(e.target.value)}>
              {Object.entries(CONDITIONS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        </label>
        <label className="st-row col">
          <span>Value</span>
          <input className="md-input" type="number" step="any" value={price} onChange={(e) => setPrice(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} autoFocus />
        </label>
        <div className="st-row col">
          <span>Trigger</span>
          <div className="al-seg">
            <button className={once ? 'active' : ''} onClick={() => setOnce(true)}>
              Only once
            </button>
            <button className={!once ? 'active' : ''} onClick={() => setOnce(false)}>
              Every time
            </button>
          </div>
        </div>
        <label className="st-row col">
          <span>Message</span>
          <textarea className="md-input" rows={2} value={message} placeholder={auto} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <label className="al-email">
          <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} />
          <span>
            Send email
            {session.user && <small> to {session.user.email}</small>}
          </span>
        </label>
        {email && !emailReady && (
          <p className="al-warn">
            {!session.user
              ? 'Sign in to get alert emails.'
              : "Email isn't set up on the server yet (SMTP in backend/.env) — the alert will still pop up in the app."}
          </p>
        )}
        <p className="md-hint">
          {email && emailReady
            ? 'You get an email even when the app is closed (the backend must be running). In the app you also get a sound and a pop-up.'
            : "You'll get a sound and an on-screen notification while Sanathya Trading is open in your browser."}
        </p>
      </div>
    </Modal>
  );
}

// ---------------- Alerts side panel ----------------

export function AlertsPanel({ alerts, onCreate, onEdit, onToggle, onRemove, onOpen }) {
  const [filter, setFilter] = useState('all');
  const list = alerts.filter((a) => filter === 'all' || (filter === 'active' ? a.active : !a.active)).slice().reverse();
  return (
    <aside className="watchlist alerts-panel">
      <div className="wl-head">
        <span className="wl-title">Alerts</span>
        <button className="wl-add" title="Create alert on this chart" onClick={onCreate}>
          +
        </button>
      </div>
      <div className="al-filters">
        {['all', 'active', 'stopped'].map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
            {f[0].toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>
      <div className="wl-list">
        {list.map((a) => (
          <div key={a.id} className={`al-row ${a.active ? '' : 'stopped'}`} onClick={() => onOpen(a)}>
            <div className="al-line1">
              <span className="al-name">{a.display}</span>
              <span className={`al-status ${a.active ? 'on' : ''}`}>{a.active ? 'Active' : a.triggeredAt ? 'Triggered' : 'Stopped'}</span>
            </div>
            <div className="al-line2">
              {CONDITIONS[a.condition]} <b>{a.price}</b> · {a.once ? 'Only once' : 'Every time'}
              {a.email !== false && a.email !== undefined && (
                <span className="al-mail" title="Sends an email">
                  {' '}
                  · ✉
                </span>
              )}
            </div>
            {a.triggeredAt && <div className="al-line3">Last triggered {new Date(a.triggeredAt).toLocaleString()}</div>}
            <div className="al-actions" onClick={(e) => e.stopPropagation()}>
              <button title={a.active ? 'Stop' : 'Restart'} onClick={() => onToggle(a)}>
                {a.active ? '❚❚' : '▶'}
              </button>
              <button title="Edit" onClick={() => onEdit(a)}>
                <MenuIcon name="settings" size={14} />
              </button>
              <button title="Remove" onClick={() => onRemove(a.id)}>
                <MenuIcon name="trash" size={14} />
              </button>
            </div>
          </div>
        ))}
        {!list.length && <div className="wl-empty">No alerts yet. Right-click the chart → “Add alert”, or press Alt+A.</div>}
      </div>
    </aside>
  );
}

// ---------------- Toast notifications ----------------

export function Toasts({ toasts, onDismiss }) {
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          <div className="toast-icon">
            <MenuIcon name="alert" size={18} />
          </div>
          <div className="toast-body">
            <div className="toast-title">{t.title}</div>
            <div className="toast-text">{t.text}</div>
            <div className="toast-time">
              Price {t.price} · {t.at.toLocaleTimeString()}
            </div>
          </div>
          <button className="toast-close" onClick={() => onDismiss(t.id)}>
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
