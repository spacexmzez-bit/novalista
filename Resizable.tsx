import { useEffect, useRef, useState, type ReactNode } from 'react';

const KEY = 'sb.h.';
const read = (id: string) => { try { return Number(localStorage.getItem(KEY + id)) || null; } catch { return null; } };
const write = (id: string, h: number | null) => { try { h ? localStorage.setItem(KEY + id, String(h)) : localStorage.removeItem(KEY + id); } catch { /* private mode */ } };

/**
 * Wraps a text field and adds a bar under it that changes its height (mouse, touch, or arrow keys).
 * Double-click / double-tap the bar: fit the whole text, or go back to the normal height.
 * The height is remembered per field on this device.
 */
export function Resizable({ id, min = 60, children }: { id: string; min?: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [h, setH] = useState<number | null>(() => read(id));
  const drag = useRef<{ y: number; h: number; moved: boolean } | null>(null);
  const last = useRef(h);
  const lastTap = useRef(0);
  useEffect(() => { setH(read(id)); }, [id]);
  last.current = h;

  const contentHeight = () => {
    const el = box.current!;
    const t = el.querySelector('textarea');
    if (t) {
      const old = t.style.height;
      t.style.height = '0px';
      const n = t.scrollHeight + 4;
      t.style.height = old;
      return n;
    }
    const old = el.style.height;
    el.style.height = 'auto';
    const n = el.scrollHeight;
    el.style.height = old;
    return n;
  };
  const fit = () => { const n = last.current ? null : Math.max(min, contentHeight()); setH(n); write(id, n); };

  return (
    <div className="resizable">
      <div ref={box} className={'rz-box' + (h ? ' sized' : '')} style={h ? { height: h } : undefined}>{children}</div>
      <div className="rz-bar" role="separator" aria-orientation="horizontal" aria-label="Resize this field" tabIndex={0}
        title="Drag to resize. Double-click to fit the text or reset."
        onClick={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          e.preventDefault();
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, h: box.current!.offsetHeight, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dy = e.clientY - d.y;
          if (!d.moved && Math.abs(dy) < 4) return;
          d.moved = true;
          setH(Math.max(min, Math.round(d.h + dy)));
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          if (d?.moved) { write(id, last.current); return; }
          const now = Date.now();
          if (now - lastTap.current < 400) { lastTap.current = 0; fit(); } else lastTap.current = now;
        }}
        onPointerCancel={() => { drag.current = null; }}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          const n = Math.max(min, box.current!.offsetHeight + (e.key === 'ArrowDown' ? 24 : -24));
          setH(n); write(id, n);
        }}><span /></div>
    </div>
  );
}
