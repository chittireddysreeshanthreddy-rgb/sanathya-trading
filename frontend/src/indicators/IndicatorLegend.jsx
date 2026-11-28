import { useState } from 'react';
import { INDICATORS, instanceLabel } from './definitions.js';

function fmtVal(v, precision) {
  if (v == null || !Number.isFinite(v)) return '∅';
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4 && precision <= 2) return v.toFixed(0);
  return v.toFixed(precision);
}

function Settings({ inst, onChange, onClose }) {
  const def = INDICATORS[inst.type];
  const setParam = (key, value) => onChange({ ...inst, params: { ...inst.params, [key]: value } });
  const setColor = (key, value) => onChange({ ...inst, colors: { ...(inst.colors || {}), [key]: value } });
  return (
    <div className="ind-settings" onMouseDown={(e) => e.stopPropagation()}>
      <div className="is-head">
        {def.name}
        <button onClick={onClose}>✕</button>
      </div>
      {def.params.map((p) => (
        <label key={p.key} className="is-row">
          <span>{p.label}</span>
          {p.type === 'select' ? (
            <select value={inst.params[p.key]} onChange={(e) => setParam(p.key, e.target.value)}>
              {p.options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          ) : (
            <input
              type="number"
              min={p.min}
              step={p.step || 1}
              value={inst.params[p.key]}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= (p.min ?? -Infinity)) setParam(p.key, p.step ? v : Math.round(v));
              }}
            />
          )}
        </label>
      ))}
      {def.outputs.map((o) => (
        <label key={o.key} className="is-row">
          <span>{o.label} color</span>
          <input type="color" value={inst.colors?.[o.key] || o.color} onChange={(e) => setColor(o.key, e.target.value)} />
        </label>
      ))}
    </div>
  );
}

/** One legend row per indicator, placed at the top of the pane it lives in. */
export default function IndicatorLegend({ instances, values, paneTops, precision, onChange, onRemove }) {
  const [editing, setEditing] = useState(null);

  const overlays = instances.filter((i) => INDICATORS[i.type]?.overlay);
  const panes = instances.filter((i) => INDICATORS[i.type] && !INDICATORS[i.type].overlay);

  const row = (inst, isOverlay) => {
    const vals = values[inst.id] || [];
    return (
      <div key={inst.id} className={`ind-row ${inst.hidden ? 'hidden' : ''}`}>
        <span className="ind-name">{instanceLabel(inst)}</span>
        {!inst.hidden &&
          vals.map((v) => (
            <span key={v.key} className="ind-val" style={{ color: v.color }}>
              {fmtVal(v.value, isOverlay ? precision : 2)}
            </span>
          ))}
        <span className="ind-actions">
          <button title={inst.hidden ? 'Show' : 'Hide'} onClick={() => onChange({ ...inst, hidden: !inst.hidden })}>
            {inst.hidden ? '◌' : '◉'}
          </button>
          <button title="Settings" onClick={() => setEditing(editing === inst.id ? null : inst.id)}>⚙</button>
          <button title="Remove" onClick={() => onRemove(inst.id)}>✕</button>
        </span>
        {editing === inst.id && <Settings inst={inst} onChange={onChange} onClose={() => setEditing(null)} />}
      </div>
    );
  };

  return (
    <>
      {overlays.length > 0 && <div className="ind-legend overlay-legend">{overlays.map((i) => row(i, true))}</div>}
      {panes.map((inst, idx) => (
        <div key={inst.id} className="ind-legend" style={{ top: (paneTops[idx + 1] ?? -999) + 4 }}>
          {row(inst, false)}
        </div>
      ))}
    </>
  );
}
