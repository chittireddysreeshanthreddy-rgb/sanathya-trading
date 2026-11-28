import { useEffect, useRef } from 'react';
import Icon from './icons.jsx';
import { TOOLS } from './tools.js';

const COLORS = ['#2962ff', '#089981', '#f23645', '#ff9800', '#ffeb3b', '#9c27b0', '#00bcd4', '#e91e63', '#d1d4dc', '#787b86'];
const FILLABLE = new Set(['rect', 'circle', 'ellipse', 'triangle', 'channel', 'gannbox']);

/** Floating style bar shown for the selected drawing. */
export default function DrawingProps({ drawing, onChange, onBeginEdit, onDelete, onClone, focusText, onFocused }) {
  const textRef = useRef(null);
  const def = TOOLS[drawing.type];
  const s = drawing.style;

  useEffect(() => {
    if (focusText && textRef.current) {
      textRef.current.focus();
      textRef.current.select();
      onFocused();
    }
  }, [focusText, onFocused]);

  const set = (patch) => {
    onBeginEdit();
    onChange(patch);
  };

  return (
    <div className="dp-bar" onMouseDown={(e) => e.stopPropagation()}>
      <span className="dp-name">{def.name}</span>

      <div className="dp-colors">
        {COLORS.map((c) => (
          <button key={c} className={`dp-color ${s.color === c ? 'active' : ''}`} style={{ background: c }} onClick={() => set({ color: c })} />
        ))}
        <input type="color" value={s.color} onChange={(e) => set({ color: e.target.value })} title="Custom color" />
      </div>

      <select value={s.width} onChange={(e) => set({ width: Number(e.target.value) })} title="Line width">
        {[1, 2, 3, 4, 6, 10, 14].map((w) => (
          <option key={w} value={w}>{w}px</option>
        ))}
      </select>
      <select value={s.dash} onChange={(e) => set({ dash: e.target.value })} title="Line style">
        <option value="solid">━ Solid</option>
        <option value="dashed">╍ Dashed</option>
        <option value="dotted">┅ Dotted</option>
      </select>

      {FILLABLE.has(drawing.type) && (
        <label className="dp-check">
          <input type="checkbox" checked={!!s.fill} onChange={(e) => set({ fill: e.target.checked })} /> Fill
        </label>
      )}

      {def.hasText && (
        <>
          <textarea
            ref={textRef}
            rows={1}
            value={s.text}
            onFocus={onBeginEdit}
            onChange={(e) => onChange({ text: e.target.value })}
            placeholder="Text"
          />
          <select value={s.fontSize} onChange={(e) => set({ fontSize: Number(e.target.value) })} title="Font size">
            {[10, 12, 14, 16, 20, 24, 32].map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
        </>
      )}

      <button className={`dp-icon ${drawing.locked ? 'on' : ''}`} title={drawing.locked ? 'Unlock' : 'Lock'} onClick={() => set({ __locked: !drawing.locked })}>
        <Icon name={drawing.locked ? 'lock' : 'unlock'} size={18} />
      </button>
      <button className="dp-icon" title="Clone" onClick={onClone}>
        <Icon name="clone" size={18} />
      </button>
      <button className="dp-icon danger" title="Delete (Del)" onClick={onDelete}>
        <Icon name="trash" size={18} />
      </button>
    </div>
  );
}
