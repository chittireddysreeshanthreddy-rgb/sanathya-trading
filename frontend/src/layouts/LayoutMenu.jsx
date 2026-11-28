import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '../chart/Dialogs.jsx';
import { TF_LABEL } from '../chart/ChartToolbar.jsx';
import { guard } from '../auth/session.js';
import {
  readIndex,
  writeIndex,
  captureState,
  blankState,
  applyState,
  readLayout,
  saveLayout,
  deleteLayout,
  newLayoutId,
  drawingCount,
  indicatorCount,
} from './layouts.js';

const when = (t) => {
  if (!t) return '';
  const d = new Date(t);
  const today = new Date().toDateString() === d.toDateString();
  return today ? `Today ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

// ---------------- small dialogs ----------------

function NameDialog({ title, initial = '', button, onSave, onClose }) {
  const [name, setName] = useState(initial);
  const submit = (e) => {
    e.preventDefault();
    if (name.trim()) onSave(name.trim().slice(0, 60));
  };
  return (
    <Modal title={title} onClose={onClose} width={380}>
      <form onSubmit={submit}>
        <label className="st-row col">
          <span>Layout name</span>
          <input className="md-input" value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} placeholder="e.g. Gold swing, BTC scalping" autoFocus maxLength={60} />
        </label>
        <div className="lo-actions">
          <button type="button" className="md-btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="md-btn primary" disabled={!name.trim()}>
            {button}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function OpenLayoutDialog({ index, onOpen, onDelete, onClose }) {
  const [q, setQ] = useState('');
  const [confirmId, setConfirmId] = useState(null);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return [...index.items]
      .filter((i) => !s || i.name.toLowerCase().includes(s) || (i.display || '').toLowerCase().includes(s))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }, [index.items, q]);

  return (
    <Modal title="Open layout" onClose={onClose} width={560} className="lo-dialog">
      <input className="md-input lo-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" autoFocus />
      <div className="lo-head">
        <span>Layout name</span>
        <span>Symbol</span>
        <span>Modified</span>
        <span />
      </div>
      <div className="lo-list">
        {!list.length && <div className="lo-empty">{index.items.length ? 'No layouts match your search.' : 'You have no saved layouts yet. Use "Save layout" (Ctrl+S) to save this chart.'}</div>}
        {list.map((i) => (
          <div key={i.id} className={`lo-row ${i.id === index.activeId ? 'active' : ''}`} onClick={() => onOpen(i.id)}>
            <span className="lo-name">
              {i.name}
              {i.id === index.activeId && <em> · open</em>}
            </span>
            <span className="lo-sym">
              {i.charts > 1 ? `${i.charts} charts · ` : ''}
              {i.display || '—'}
              {i.tf && `, ${TF_LABEL[i.tf] || i.tf}`}
            </span>
            <span className="lo-when">{when(i.updatedAt)}</span>
            <span className="lo-del" onClick={(e) => e.stopPropagation()}>
              {confirmId === i.id ? (
                <>
                  <button className="lo-yes" onClick={() => (onDelete(i.id), setConfirmId(null))}>
                    Delete
                  </button>
                  <button className="lo-no" onClick={() => setConfirmId(null)}>
                    Keep
                  </button>
                </>
              ) : (
                <button className="lo-trash" title="Delete layout" onClick={() => setConfirmId(i.id)}>
                  <svg width="16" height="16" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                    <path d="M7 9h14M11 9V6.5h6V9M9 9l1 13h8l1-13M12.5 12.5v6M15.5 12.5v6" />
                  </svg>
                </button>
              )}
            </span>
          </div>
        ))}
      </div>
    </Modal>
  );
}

// ---------------- top-bar layout menu ----------------

/**
 * props.selected  - the symbol on the chart
 * props.onApply(state) - load a layout's chart state into the app (the app re-mounts the chart)
 */
export default function LayoutMenu({ selected, onApply }) {
  const [index, setIndexState] = useState(readIndex);
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(null); // { kind: 'save' | 'rename' | 'copy' | 'new' | 'open' }
  const [modified, setModified] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const savedJson = useRef(index.activeId ? JSON.stringify(readLayout(index.activeId)) : null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const lastTick = useRef(null);
  const ref = useRef(null);

  const active = index.items.find((i) => i.id === index.activeId) || null;

  const setIndex = useCallback((idx) => {
    writeIndex(idx);
    setIndexState(idx);
  }, []);

  // the active layout was deleted on another device / index missing its file
  useEffect(() => {
    if (index.activeId && !active) setIndex({ ...index, activeId: null });
  }, [index, active, setIndex]);

  const flashSaved = () => {
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1500);
  };

  /** Save the current chart into layout `id` (new or existing) */
  const store = useCallback(
    (idx, id, name, makeActive = true) => {
      const state = captureState(selectedRef.current);
      let next = saveLayout(idx, id, name, state);
      if (makeActive) {
        next = { ...next, activeId: id };
        savedJson.current = JSON.stringify(state);
        setModified(false);
      }
      setIndex(next);
      return next;
    },
    [setIndex],
  );

  // Watch the chart for changes: shows the "unsaved" dot and does the autosave
  useEffect(() => {
    const t = setInterval(() => {
      if (!index.activeId || !savedJson.current) {
        setModified(false);
        return;
      }
      const now = JSON.stringify(captureState(selectedRef.current));
      const changed = now !== savedJson.current;
      setModified(changed);
      // autosave once the chart has stopped changing for a moment
      if (changed && index.autosave && now === lastTick.current && active) store(index, active.id, active.name);
      lastTick.current = now;
    }, 1200);
    return () => clearInterval(t);
  }, [index, active, store]);

  // Close the menu on outside click
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const save = useCallback(() => {
    setOpen(false);
    if (!guard('saved layouts')) return;
    if (!active) return setDialog({ kind: 'save' });
    store(index, active.id, active.name);
    flashSaved();
  }, [active, index, store]);

  // Ctrl+S saves the layout (instead of the browser's "Save page")
  useEffect(() => {
    const key = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!dialog) save();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [save, dialog]);

  // the phone Menu tab triggers these (save / open / new / copy / rename / autosave)
  useEffect(() => {
    const on = (e) => {
      const k = e.detail;
      if (k === 'save') save();
      else if (k === 'autosave') guard('saved layouts') && setIndex({ ...index, autosave: !index.autosave });
      else if (['open', 'new', 'copy', 'rename'].includes(k)) {
        if (k === 'rename' && !active) return;
        if (guard('saved layouts')) setDialog({ kind: k });
      }
    };
    window.addEventListener('sanathya:layout', on);
    return () => window.removeEventListener('sanathya:layout', on);
  }, [save, index, active, setIndex]);
  // tell the Menu tab which layout is open
  useEffect(() => {
    window.__layoutInfo = { name: active?.name || 'Unnamed', autosave: index.autosave, count: index.items.length, hasActive: Boolean(active) };
    window.dispatchEvent(new Event('sanathya:layoutinfo'));
  }, [active, index]);

  /**
   * Before switching away: autosave pending changes, or ask before throwing away changes
   * that aren't saved anywhere. Returns the (possibly updated) index, or null to cancel.
   */
  const leave = () => {
    if (active && modified) {
      if (index.autosave) return store(index, active.id, active.name, false);
      return window.confirm(`"${active.name}" has unsaved changes. Discard them?`) ? index : null;
    }
    if (!active) {
      const s = captureState(selectedRef.current);
      if (drawingCount(s) || indicatorCount(s)) {
        return window.confirm('This chart is not saved in a layout. Its drawings and indicators will be replaced. Continue?') ? index : null;
      }
    }
    return index;
  };

  const openLayout = (id) => {
    if (id === index.activeId) return setDialog(null);
    const state = readLayout(id);
    if (!state) return setIndex(deleteLayout(index, id));
    const idx = leave();
    if (!idx) return;
    applyState(state);
    onApply(state);
    savedJson.current = JSON.stringify(state);
    lastTick.current = null;
    setModified(false);
    setIndex({ ...idx, activeId: id });
    setDialog(null);
  };

  const menuAction = (kind) => {
    setOpen(false);
    if (guard('saved layouts')) setDialog({ kind });
  };

  const onName = (name) => {
    const kind = dialog.kind;
    if (kind === 'save' || kind === 'copy') {
      store(index, newLayoutId(), name);
      flashSaved();
    } else if (kind === 'rename') {
      setIndex({ ...index, items: index.items.map((i) => (i.id === active.id ? { ...i, name } : i)) });
    } else if (kind === 'new') {
      const idx = leave();
      if (!idx) return;
      const state = blankState(selectedRef.current);
      applyState(state);
      onApply(state);
      const id = newLayoutId();
      setIndex({ ...saveLayout(idx, id, name, state), activeId: id });
      savedJson.current = JSON.stringify(state);
      lastTick.current = null;
      setModified(false);
    }
    setDialog(null);
  };

  const recent = [...index.items]
    .filter((i) => i.id !== index.activeId)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 5);
  const name = active?.name || 'Unnamed';

  return (
    <div className="lo" ref={ref}>
      <button className={`lo-btn ${open ? 'open' : ''}`} onClick={() => setOpen((o) => !o)} title="Manage layouts">
        <svg width="18" height="18" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="5" y="5" width="18" height="18" rx="2" />
          <path d="M5 11h18M12 11v12" />
        </svg>
        <span className="lo-title">{name}</span>
        <svg className="lo-caret" width="10" height="10" viewBox="0 0 10 10">
          <path d="M2 3.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      <button
        className={`lo-save ${modified ? 'dirty' : ''} ${justSaved ? 'done' : ''}`}
        onClick={save}
        title={justSaved ? 'Saved' : active ? (modified ? 'Save layout (Ctrl+S) — unsaved changes' : index.autosave ? 'Layout saved — autosave is on' : 'Layout saved') : 'Save layout (Ctrl+S)'}
      >
        {justSaved ? (
          <svg width="18" height="18" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M7 14.5l4.5 4.5L21 9.5" />
          </svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
            <path d="M8.5 21h11a4.5 4.5 0 0 0 .8-8.93A6.5 6.5 0 0 0 7.6 13.6 3.75 3.75 0 0 0 8.5 21z" />
            <path d="M14 18v-5.5M11.5 14.5L14 12l2.5 2.5" strokeLinecap="round" />
          </svg>
        )}
        {modified && <span className="lo-dot" />}
      </button>

      {open && (
        <div className="lo-menu">
          <button className="lo-item" onClick={save}>
            Save layout <kbd>Ctrl + S</kbd>
          </button>
          <button className="lo-item" disabled={!active} onClick={() => menuAction('rename')}>
            Rename…
          </button>
          <button className="lo-item" onClick={() => menuAction('copy')}>
            Make a copy…
          </button>
          <div className="lo-sep" />
          <label className="lo-item lo-toggle">
            Autosave
            <input
              type="checkbox"
              checked={index.autosave}
              onChange={(e) => guard('saved layouts') && setIndex({ ...index, autosave: e.target.checked })}
            />
            <span className="lo-switch" />
          </label>
          <div className="lo-sep" />
          <button className="lo-item" onClick={() => menuAction('new')}>
            Create new layout…
          </button>
          <button className="lo-item" onClick={() => menuAction('open')}>
            Open layout…
          </button>
          {recent.length > 0 && (
            <>
              <div className="lo-sep" />
              <div className="lo-group">RECENTLY USED</div>
              {recent.map((i) => (
                <button
                  key={i.id}
                  className="lo-item lo-recent"
                  onClick={() => {
                    setOpen(false);
                    if (guard('saved layouts')) openLayout(i.id);
                  }}
                >
                  <span>{i.name}</span>
                  <small>
                    {i.charts > 1 ? `${i.charts} charts · ` : ''}
                    {i.display}
                    {i.tf && `, ${TF_LABEL[i.tf] || i.tf}`}
                  </small>
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {dialog?.kind === 'save' && <NameDialog title="Save new chart layout" button="Save" onSave={onName} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'copy' && <NameDialog title="Copy chart layout" initial={active ? `${active.name} (copy)` : ''} button="Save copy" onSave={onName} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'rename' && active && <NameDialog title="Rename chart layout" initial={active.name} button="Rename" onSave={onName} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'new' && <NameDialog title="Create new layout" button="Create" onSave={onName} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'open' && (
        <OpenLayoutDialog index={index} onOpen={openLayout} onDelete={(id) => setIndex(deleteLayout(index, id))} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
