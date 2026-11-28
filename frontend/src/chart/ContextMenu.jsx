import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import MenuIcon from './MenuIcons.jsx';

/**
 * TradingView-style right-click menu.
 * items: [{ label, icon, shortcut, onClick, disabled, danger, submenu: [...] } | { divider: true } | { header: '...' }]
 */
export default function ContextMenu({ x, y, items, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [openSub, setOpenSub] = useState(null);

  // keep the menu inside the chart area
  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.offsetParent;
    if (!el || !parent) return;
    const maxL = parent.clientWidth - el.offsetWidth - 6;
    const maxT = parent.clientHeight - el.offsetHeight - 6;
    setPos({ left: Math.max(6, Math.min(x, maxL)), top: Math.max(6, Math.min(y, maxT)) });
  }, [x, y]);

  useEffect(() => {
    const close = (e) => !ref.current?.contains(e.target) && onClose();
    const key = (e) => e.key === 'Escape' && onClose();
    setTimeout(() => {
      document.addEventListener('mousedown', close);
      document.addEventListener('contextmenu', close);
    });
    window.addEventListener('keydown', key);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('contextmenu', close);
      window.removeEventListener('keydown', key);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const run = (it) => {
    if (it.disabled || it.submenu) return;
    onClose();
    it.onClick?.();
  };

  const renderItems = (list, isSub) =>
    list.map((it, i) => {
      if (it.divider) return <div key={`d${i}`} className="cm-divider" />;
      if (it.header) return <div key={`h${i}`} className="cm-header">{it.header}</div>;
      const key = `${isSub ? 's' : 'm'}${i}`;
      return (
        <div
          key={key}
          className={`cm-item ${it.disabled ? 'disabled' : ''} ${it.danger ? 'danger' : ''} ${openSub === key ? 'open' : ''}`}
          onMouseEnter={() => !isSub && setOpenSub(it.submenu ? key : null)}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => (it.submenu ? setOpenSub(key) : run(it))}
        >
          <span className={`cm-icon ${it.check ? 'cm-check' : ''}`}>
            {it.check != null ? (it.check ? '✓' : '') : it.icon && <MenuIcon name={it.icon} />}
          </span>
          <span className="cm-label">{it.label}</span>
          {it.shortcut && <span className="cm-shortcut">{it.shortcut}</span>}
          {it.submenu && <span className="cm-arrow">›</span>}
          {it.submenu && openSub === key && <div className="cm-menu cm-sub">{renderItems(it.submenu, true)}</div>}
        </div>
      );
    });

  return (
    <div ref={ref} className="cm-menu" style={{ left: pos.left, top: pos.top }} onContextMenu={(e) => e.preventDefault()}>
      {renderItems(items, false)}
    </div>
  );
}
