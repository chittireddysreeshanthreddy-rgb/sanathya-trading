import { useEffect, useRef, useState } from 'react';
import Icon from './icons.jsx';
import { GROUPS, TOOLS } from './tools.js';
import { guard } from '../auth/session.js';

const CURSORS = [
  { id: 'cross', name: 'Cross' },
  { id: 'pointer', name: 'Arrow' },
  { id: 'eraser', name: 'Eraser' },
];

export default function DrawingToolbar({ ui, setUi, onRemoveAll, onUndo, count }) {
  const [open, setOpen] = useState(null); // group id with an open flyout
  const [flyPos, setFlyPos] = useState({ top: 0, left: 0 });
  const [last, setLast] = useState(() => ({
    cursor: 'cross',
    ...Object.fromEntries(GROUPS.map((g) => [g.id, g.sections[0].tools[0]])),
  }));
  const barRef = useRef(null);

  useEffect(() => {
    const close = (e) => !barRef.current?.contains(e.target) && setOpen(null);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const pick = (groupId, toolId) => {
    if (groupId !== 'cursor' && !guard('drawing tools')) {
      setOpen(null);
      return;
    }
    setLast((l) => ({ ...l, [groupId]: toolId }));
    setUi((u) => ({ ...u, tool: toolId }));
    setOpen(null);
  };

  const toggle = (key) => guard('drawing tools') && setUi((u) => ({ ...u, [key]: !u[key] }));

  const groupButton = (groupId, title, items, renderItems) => {
    const current = last[groupId];
    const active = items.includes(ui.tool);
    return (
      <div className="dt-group" key={groupId}>
        <button
          className={`dt-btn ${active ? 'active' : ''}`}
          title={groupId === 'cursor' ? CURSORS.find((c) => c.id === current)?.name : TOOLS[current]?.name}
          onClick={() => pick(groupId, current)}
        >
          <Icon name={current} />
        </button>
        <button
          className={`dt-more ${open === groupId ? 'open' : ''}`}
          title={title}
          onClick={(e) => {
            if (groupId !== 'cursor' && !guard('drawing tools')) return;
            const r = e.currentTarget.parentElement.getBoundingClientRect();
            setFlyPos({ top: Math.max(8, Math.min(r.top, window.innerHeight - 440)), left: r.right + 6 });
            setOpen(open === groupId ? null : groupId);
          }}
        >
          ›
        </button>
        {open === groupId && (
          <div className="dt-flyout" style={{ top: flyPos.top, left: flyPos.left }}>
            <div className="dt-fly-title">{title}</div>
            {renderItems()}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="dt-bar" ref={barRef}>
      {groupButton('cursor', 'Cursors', CURSORS.map((c) => c.id), () =>
        CURSORS.map((c) => (
          <button key={c.id} className={`dt-item ${ui.tool === c.id ? 'active' : ''}`} onClick={() => pick('cursor', c.id)}>
            <Icon name={c.id} size={20} /> {c.name}
          </button>
        )),
      )}
      <div className="dt-sep" />
      {GROUPS.map((g) =>
        groupButton(g.id, g.title, g.sections.flatMap((s) => s.tools), () =>
          g.sections.map((s) => (
            <div key={s.title}>
              <div className="dt-section">{s.title}</div>
              {s.tools.map((t) => (
                <button key={t} className={`dt-item ${ui.tool === t ? 'active' : ''}`} onClick={() => pick(g.id, t)}>
                  <Icon name={t} size={20} /> {TOOLS[t].name}
                </button>
              ))}
            </div>
          )),
        ),
      )}
      <div className="dt-sep" />
      <button className={`dt-btn ${ui.magnet ? 'on' : ''}`} title="Magnet mode (snap to OHLC)" onClick={() => toggle('magnet')}>
        <Icon name="magnet" />
      </button>
      <button className={`dt-btn ${ui.stay ? 'on' : ''}`} title="Stay in drawing mode" onClick={() => toggle('stay')}>
        <Icon name="stay" />
      </button>
      <button className={`dt-btn ${ui.locked ? 'on' : ''}`} title="Lock all drawings" onClick={() => toggle('locked')}>
        <Icon name={ui.locked ? 'lock' : 'unlock'} />
      </button>
      <button className={`dt-btn ${ui.hidden ? 'on' : ''}`} title="Hide all drawings" onClick={() => toggle('hidden')}>
        <Icon name={ui.hidden ? 'eyeoff' : 'eye'} />
      </button>
      <button className="dt-btn" title="Undo (Ctrl+Z)" onClick={() => guard('drawing tools') && onUndo()}>
        <Icon name="undo" />
      </button>
      <button className="dt-btn" title={`Remove all drawings (${count})`} onClick={() => guard('drawing tools') && onRemoveAll()} disabled={!count}>
        <Icon name="trash" />
      </button>
    </div>
  );
}
