import { useState } from 'react';
import { db, deleteBook, LANGUAGES, RTL_LANGS, type Book, type Level, type Role } from './db';
import { Field, Modal } from './ui';

const SIZES: Record<Level, string> = { 1: '32px', 2: '26px', 3: '21px', 4: '18px', 5: '15px', 6: '13px' };

export function SettingsModal({ book, onClose, onDeleted }: { book: Book; onClose: () => void; onDeleted: () => void }) {
  const [d, setD] = useState<Book>(() => structuredClone(book));
  const set = (p: Partial<Book>) => setD((x) => ({ ...x, ...p }));
  const knownLang = LANGUAGES.some((l) => l.code === d.language);

  const save = async () => {
    const months = d.calendar.months.filter((m) => m.name.trim()).map((m) => ({ name: m.name.trim(), days: Math.max(1, Math.round(m.days) || 1) }));
    if (d.calendar.type === 'custom' && !months.length) return alert('A custom calendar needs at least one month.');
    await db.books.put({ ...d, title: d.title.trim() || 'Untitled', calendar: { ...d.calendar, months }, updatedAt: Date.now() });
    onClose();
  };
  const del = async () => {
    if (prompt(`Type the storybook title to delete it permanently:\n${book.title}`) !== book.title) return;
    await deleteBook(book.id);
    onDeleted();
  };
  const months = d.calendar.months;
  const setMonths = (m: typeof months) => set({ calendar: { ...d.calendar, months: m } });

  return (
    <Modal title="Storybook settings" onClose={onClose} wide
      footer={<><button className="btn ghost danger" onClick={del}>Delete storybook</button><span className="grow" />
        <button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <Field label="Title"><input dir="auto" value={d.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <div className="grid2">
        <Field label="Story language" hint="Sets writing direction, spellcheck and name detection rules.">
          <select value={knownLang ? d.language : '__other'} onChange={(e) => {
            const code = e.target.value === '__other' ? 'xx' : e.target.value;
            set({ language: code, dir: RTL_LANGS.includes(code) ? 'rtl' : 'ltr' });
          }}>
            {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            <option value="__other">Other…</option>
          </select>
        </Field>
        <Field label="Direction">
          <select value={d.dir} onChange={(e) => set({ dir: e.target.value as Book['dir'] })}>
            <option value="ltr">Left to right</option><option value="rtl">Right to left</option>
          </select>
        </Field>
      </div>
      {!knownLang && <Field label="Language code (BCP-47)"><input value={d.language} onChange={(e) => set({ language: e.target.value.trim() })} /></Field>}

      <h4 className="section-title">Font sizes & structure</h4>
      <Field label="Body text size" hint="Normal paragraphs use this heading's size. This level can't split the story.">
        <select value={d.bodyLevel} onChange={(e) => set({ bodyLevel: Number(e.target.value) as Level })}>
          {([1, 2, 3, 4, 5, 6] as Level[]).map((l) => <option key={l} value={l}>H{l} ({SIZES[l]})</option>)}
        </select>
      </Field>
      <div className="roles">
        {([1, 2, 3, 4, 5, 6] as Level[]).map((l) => (
          <div key={l} className="role-row">
            <span className={`role-sample h${l}`}>H{l}</span>
            {l === d.bodyLevel ? <span className="muted small">Body — not a separator</span> : (
              <select value={d.roles[l]} onChange={(e) => set({ roles: { ...d.roles, [l]: e.target.value as Role } })}>
                <option value="none">Styled text only</option>
                <option value="part">Part</option>
                <option value="chapter">Chapter</option>
                <option value="scene">Scene / sub-part</option>
              </select>
            )}
          </div>
        ))}
      </div>
      <p className="muted small">A section runs from its heading to the next heading of the same or a bigger role (scene &lt; chapter &lt; part).</p>

      <h4 className="section-title">Calendar & timeline</h4>
      <div className="grid2">
        <Field label="Calendar">
          <select value={d.calendar.type} onChange={(e) => set({ calendar: { ...d.calendar, type: e.target.value as 'gregorian' | 'custom' } })}>
            <option value="gregorian">Gregorian</option><option value="custom">Custom</option>
          </select>
        </Field>
        <Field label="Era label (optional)"><input dir="auto" placeholder="e.g. AE, BC" value={d.calendar.era} onChange={(e) => set({ calendar: { ...d.calendar, era: e.target.value } })} /></Field>
      </div>
      {d.calendar.type !== book.calendar.type && <p className="warn small">Existing dates keep their numbers and will be read in the new calendar.</p>}
      {d.calendar.type === 'custom' && (
        <div className="months">
          <span className="field-label">Months ({months.reduce((s, m) => s + (m.days || 0), 0)} days a year)</span>
          {months.map((m, i) => (
            <div key={i} className="month-row">
              <span className="muted small">{i + 1}</span>
              <input dir="auto" value={m.name} onChange={(e) => setMonths(months.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <input type="number" min={1} value={m.days} onChange={(e) => setMonths(months.map((x, j) => (j === i ? { ...x, days: Number(e.target.value) } : x)))} />
              <span className="muted small">days</span>
              <button className="icon-btn sm" disabled={i === 0} onClick={() => { const n = [...months]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setMonths(n); }}>▲</button>
              <button className="icon-btn sm" onClick={() => setMonths(months.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <button className="btn ghost sm" onClick={() => setMonths([...months, { name: `Month ${months.length + 1}`, days: 30 }])}>+ Month</button>
        </div>
      )}
      <Field label="Dashed gap threshold" hint="A timeline gap is dashed when it is longer than this many times the usual (median) gap.">
        <input type="number" min={1.5} step={0.5} value={d.gapFactor} onChange={(e) => set({ gapFactor: Math.max(1.1, Number(e.target.value) || 3) })} />
      </Field>
    </Modal>
  );
}
