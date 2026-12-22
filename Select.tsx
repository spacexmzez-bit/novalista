import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface Opt {
  value: string;
  label: string;
  hint?: string;          // small text at the end of the row
  group?: string | null;  // rows with the same group are listed under one title
  depth?: number;
}

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[أإآ]/g, 'ا');

/** The app's own dropdown (used instead of the browser's everywhere). */
export function Select({ value, options, onChange, label, className, disabled, placeholder, filter, keepFocus, always, button }: {
  value: string; options: Opt[]; onChange: (v: string) => void; label?: string; className?: string; disabled?: boolean;
  placeholder?: string; filter?: boolean; keepFocus?: boolean; always?: boolean; button?: ReactNode;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; maxHeight: number } | null>(null);
  const showFilter = filter ?? options.length > 12;
  const shown = useMemo(() => { const f = fold(q.trim()); return f ? options.filter((o) => fold(`${o.label} ${o.group ?? ''}`).includes(f)) : options; }, [options, q]);
  const cur = options.find((o) => o.value === value);

  const openIt = () => {
    if (disabled) return;
    setQ('');
    setHi(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const close = () => { setOpen(false); if (!keepFocus) btn.current?.focus(); };
  const pick = (o: Opt | undefined) => { if (!o) return; close(); if (always || o.value !== value) onChange(o.value); };

  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    const place = () => {
      const r = btn.current!.getBoundingClientRect();
      const vv = window.visualViewport;
      const vw = window.innerWidth, vh = vv ? vv.height + vv.offsetTop : window.innerHeight;
      const width = Math.min(vw - 16, Math.max(r.width, showFilter ? 300 : 180));
      const rtl = getComputedStyle(btn.current!).direction === 'rtl';
      const left = Math.min(Math.max(8, rtl ? r.right - width : r.left), vw - width - 8);
      const below = vh - r.bottom - 12, above = r.top - 12;
      if (below >= 240 || below >= above) setPos({ left, top: r.bottom + 4, width, maxHeight: Math.max(120, Math.min(460, below)) });
      else setPos({ left, bottom: window.innerHeight - r.top + 4, width, maxHeight: Math.max(120, Math.min(460, above)) });
    };
    place();
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    return () => { window.removeEventListener('resize', place); window.visualViewport?.removeEventListener('resize', place); };
  }, [open, showFilter]);

  useEffect(() => { if (open && pos) pop.current?.querySelector('.sel-opt.hi')?.scrollIntoView({ block: 'nearest' }); }, [open, hi, !!pos]);
  useEffect(() => setHi(q ? 0 : Math.max(0, shown.findIndex((o) => o.value === value))), [q]); // eslint-disable-line react-hooks/exhaustive-deps

  // captured on window so that Escape closes only the dropdown, not the dialog behind it
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (e.key === 'Escape') { stop(); close(); }
      else if (e.key === 'ArrowDown') { stop(); setHi((h) => Math.min(shown.length - 1, h + 1)); }
      else if (e.key === 'ArrowUp') { stop(); setHi((h) => Math.max(0, h - 1)); }
      else if (e.key === 'Enter') { stop(); pick(shown[hi]); }
      else if (e.key === 'Tab') close();
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  });

  let lastGroup: string | null | undefined;
  return (
    <>
      <button ref={btn} type="button" className={'sel ' + (className ?? '')} disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={label}
        onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
        onClick={(e) => { e.preventDefault(); open ? close() : openIt(); }}
        onKeyDown={(e) => { if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); openIt(); } }}>
        {button ?? <span className={'sel-val' + (cur ? '' : ' muted')} dir="auto">{cur ? cur.label : placeholder ?? 'Choose…'}</span>}
        <svg className="sel-chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && createPortal(
        <div className="sel-layer" onClick={(e) => e.stopPropagation()}>
          <div className="sel-back" onMouseDown={(e) => { e.preventDefault(); close(); }} />
          {pos && (
            <div ref={pop} className="sel-pop" style={pos}>
              {showFilter && <input className="sel-filter" placeholder="Filter…" value={q} dir="auto" autoFocus={!matchMedia('(pointer: coarse)').matches} onChange={(e) => setQ(e.target.value)} />}
              <div className="sel-list" role="listbox" aria-label={label} onMouseDown={(e) => { if (keepFocus) e.preventDefault(); }}>
                {shown.map((o, i) => {
                  const head = o.group && o.group !== lastGroup ? o.group : null;
                  lastGroup = o.group;
                  return (
                    <div key={o.value}>
                      {head && <div className="sel-group" dir="auto">{head}</div>}
                      <button type="button" role="option" aria-selected={o.value === value} className={'sel-opt' + (o.value === value ? ' on' : '') + (i === hi ? ' hi' : '')}
                        style={{ paddingInlineStart: 12 + (o.depth ?? 0) * 16 }} onMouseMove={() => i !== hi && setHi(i)} onClick={() => pick(o)}>
                        <span className="grow" dir="auto">{o.label}</span>
                        {o.hint && <span className="sel-hint">{o.hint}</span>}
                      </button>
                    </div>
                  );
                })}
                {!shown.length && <p className="muted small pad">Nothing matches.</p>}
              </div>
            </div>
          )}
        </div>, document.body)}
    </>
  );
}
