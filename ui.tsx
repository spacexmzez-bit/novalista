import { Select } from './Select';
import { useEffect, useRef, useState, type ReactNode } from 'react';

export function Menu({ items, onClose, anchor }: { items: { label: string; onClick: () => void; danger?: boolean }[]; onClose: () => void; anchor: DOMRect }) {
  const right = Math.min(Math.max(8, window.innerWidth - anchor.right), Math.max(8, window.innerWidth - 216));
  const below = window.innerHeight - anchor.bottom > items.length * 44 + 20;
  return (
    <>
      <div className="pop-back" onMouseDown={onClose} />
      <div className="menu" role="menu" style={below ? { top: anchor.bottom + 4, right } : { bottom: Math.max(8, Math.min(window.innerHeight - anchor.top + 4, window.innerHeight - items.length * 44 - 20)), right }}>
        {items.map((it) => (
          <button key={it.label} role="menuitem" className={'menu-item' + (it.danger ? ' danger' : '')} onClick={() => { onClose(); it.onClick(); }}>{it.label}</button>
        ))}
      </div>
    </>
  );
}

export function download(name: string, data: BlobPart, type: string) {
  const blob = new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const safeName = (s: string) => (s.trim() || 'storybook').replace(/[\\/:*?"<>|#%&{}$!'@+`=]+/g, '').replace(/\s+/g, ' ').slice(0, 80);

import type { CalendarDef, SDate } from './db';
import { daysInMonth, monthNames } from './calendar';

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/** Day / month / year entry for Gregorian or custom calendars. Day and month are optional. */
export function DateInput({ cal, value, onChange }: { cal: CalendarDef; value: SDate | null; onChange: (v: SDate | null) => void }) {
  const names = monthNames(cal);
  const [y, setY] = useState(value ? String(value.y) : '');
  const [m, setM] = useState(value?.m ? String(value.m) : '');
  const [d, setD] = useState(value?.d ? String(value.d) : '');
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const yy = parseInt(y, 10);
    if (!Number.isFinite(yy)) return onChange(null);
    const mm = m ? parseInt(m, 10) : undefined;
    let dd = d && mm ? parseInt(d, 10) : undefined;
    if (dd && mm) dd = Math.min(Math.max(1, dd), daysInMonth(cal, yy, mm));
    onChange({ y: yy, ...(mm ? { m: mm } : {}), ...(dd ? { d: dd } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [y, m, d]);
  const maxD = m ? daysInMonth(cal, parseInt(y, 10) || 1, parseInt(m, 10)) : 31;
  return (
    <div className="date-input">
      <input type="number" placeholder="Day" min={1} max={maxD} value={d} disabled={!m} onChange={(e) => setD(e.target.value)} />
      <Select label="Month" value={m} onChange={setM} filter={false} options={[{ value: '', label: '— Month —' }, ...names.map((n, i) => ({ value: String(i + 1), label: n, hint: String(i + 1) }))]} />
      <input type="number" placeholder="Year" value={y} onChange={(e) => setY(e.target.value)} />
      {cal.era && <span className="era">{cal.era}</span>}
    </div>
  );
}

export function TagInput({ value, onChange, placeholder, dir }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; dir?: 'rtl' | 'ltr' }) {
  const [draft, setDraft] = useState('');
  const inp = useRef<HTMLInputElement>(null);
  const commit = (text: string) => {
    const parts = text.split(/[,،\n]/).map((s) => s.trim()).filter(Boolean);
    const lower = value.map((v) => v.toLowerCase());
    const add = parts.filter((p, i) => !lower.includes(p.toLowerCase()) && parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i);
    if (add.length) onChange([...value, ...add]);
  };
  return (
    // A form makes Enter work on every phone keyboard (Android often sends no usable key code).
    <form className="tags" dir={dir} onSubmit={(e) => { e.preventDefault(); commit(draft); setDraft(''); inp.current?.focus(); }}>
      {value.map((t) => (
        <span key={t} className="tag">
          {t}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== t))} aria-label={`Remove ${t}`}>×</button>
        </span>
      ))}
      <input
        ref={inp}
        value={draft}
        placeholder={placeholder}
        enterKeyHint="next"
        autoCapitalize="words"
        onChange={(e) => {
          const v = e.target.value;
          // comma typed (incl. Arabic comma): commit everything before it, keep typing
          if (/[,،]/.test(v)) { const i = Math.max(v.lastIndexOf(','), v.lastIndexOf('،')); commit(v.slice(0, i)); setDraft(v.slice(i + 1)); }
          else setDraft(v);
        }}
        onBlur={() => { if (draft.trim()) { commit(draft); setDraft(''); } }}
      />
      <button type="submit" className="tag-add" aria-label="Add" disabled={!draft.trim()} onMouseDown={(e) => e.preventDefault()}>+</button>
    </form>
  );
}

export interface Debounced<T> { (v: T): void; flush: () => void; cancel: () => void }
/** Debounced callback that flushes on unmount. Has .flush() and .cancel(). */
export function useDebounced<T>(fn: (v: T) => void, ms: number): Debounced<T> {
  const t = useRef<number | null>(null);
  const pending = useRef<{ v: T } | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const api = useRef<Debounced<T> | null>(null);
  if (!api.current) {
    const run = () => { if (t.current) clearTimeout(t.current); t.current = null; const p = pending.current; pending.current = null; if (p) fnRef.current(p.v); };
    const f = ((v: T) => {
      pending.current = { v };
      if (t.current) clearTimeout(t.current);
      t.current = window.setTimeout(run, ms);
    }) as Debounced<T>;
    f.flush = run;
    f.cancel = () => { if (t.current) clearTimeout(t.current); t.current = null; pending.current = null; };
    api.current = f;
  }
  useEffect(() => () => api.current?.flush(), []);
  return api.current;
}

export const I = {
  alignLeft: <svg viewBox="0 0 24 24"><path d="M4 6h16M4 10h10M4 14h16M4 18h10" /></svg>,
  alignCenter: <svg viewBox="0 0 24 24"><path d="M4 6h16M7 10h10M4 14h16M7 18h10" /></svg>,
  alignRight: <svg viewBox="0 0 24 24"><path d="M4 6h16M10 10h10M4 14h16M10 18h10" /></svg>,
  alignJustify: <svg viewBox="0 0 24 24"><path d="M4 6h16M4 10h16M4 14h16M4 18h16" /></svg>,
  bullets: <svg viewBox="0 0 24 24"><circle cx="5" cy="7" r="1.3" /><circle cx="5" cy="12" r="1.3" /><circle cx="5" cy="17" r="1.3" /><path d="M9 7h11M9 12h11M9 17h11" /></svg>,
  numbers: <svg viewBox="0 0 24 24"><path d="M4 5h2v4M4 9h3M4 14c0-1 3-1 3 0s-3 2-3 3h3M9 7h11M9 12h11M9 17h11" /></svg>,
  undo: <svg viewBox="0 0 24 24"><path d="M9 7 4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2" /></svg>,
  redo: <svg viewBox="0 0 24 24"><path d="m15 7 5 5-5 5M20 12H9a5 5 0 0 0 0 10h2" /></svg>,
  clock: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></svg>,
  link: <svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>,
  menu: <svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16" /></svg>,
  gear: <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></svg>,
  back: <svg viewBox="0 0 24 24"><path d="M15 5 8 12l7 7" /></svg>,
  more: <svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></svg>,
  download: <svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>,
  upload: <svg viewBox="0 0 24 24"><path d="M12 20V9M7 14l5-5 5 5M5 4h14" /></svg>,
  chevron: <svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg>,
  up: <svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6" /></svg>,
  down: <svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></svg>,
  search: <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>,
  userPlus: <svg viewBox="0 0 24 24"><circle cx="10" cy="8" r="3.6" /><path d="M3.5 20c.4-4 3-6 6.500-6 1.300 0 2.500.3 3.500.9M18 14v6M15 17h6" /></svg>,
  plus: <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>,
  cloud: <svg viewBox="0 0 24 24"><path d="M7 18a4 4 0 0 1-.5-7.97A6 6 0 0 1 18 9.5a4.2 4.2 0 0 1-.5 8.5H7z" /></svg>,
  copy: <svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></svg>,
};
