import { useEffect, useRef, useState, type ReactNode } from 'react';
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
      <select value={m} onChange={(e) => setM(e.target.value)}>
        <option value="">— Month —</option>
        {names.map((n, i) => <option key={i} value={i + 1}>{n}</option>)}
      </select>
      <input type="number" placeholder="Year" value={y} onChange={(e) => setY(e.target.value)} />
      {cal.era && <span className="era">{cal.era}</span>}
    </div>
  );
}

export function TagInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const parts = draft.split(/[,،]/).map((s) => s.trim()).filter(Boolean);
    if (parts.length) onChange([...value, ...parts.filter((p) => !value.includes(p))]);
    setDraft('');
  };
  return (
    <div className="tags">
      {value.map((t) => (
        <span key={t} className="tag">
          {t}
          <button onClick={() => onChange(value.filter((x) => x !== t))} aria-label={`Remove ${t}`}>×</button>
        </span>
      ))}
      <input
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }}
        onBlur={add}
      />
    </div>
  );
}

/** Debounced callback that flushes on unmount. */
export function useDebounced<T>(fn: (v: T) => void, ms: number) {
  const t = useRef<number | null>(null);
  const pending = useRef<{ v: T } | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => () => {
    if (t.current) clearTimeout(t.current);
    if (pending.current) fnRef.current(pending.current.v);
  }, []);
  return (v: T) => {
    pending.current = { v };
    if (t.current) clearTimeout(t.current);
    t.current = window.setTimeout(() => { t.current = null; const p = pending.current; pending.current = null; if (p) fnRef.current(p.v); }, ms);
  };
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
};
