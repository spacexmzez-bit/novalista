import { Select } from './Select';
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, DEFAULT_CATEGORY, LANGUAGES, RTL_LANGS, type Book, type Level, type Role, type SplitBy } from './db';
import { Field, Modal } from './ui';
import { useCategories } from './ImportDialog';

export function CategoryInput({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: string[] }) {
  return (
    <>
      <input className="cat-input" dir="auto" value={value} placeholder={DEFAULT_CATEGORY} onChange={(e) => onChange(e.target.value)} />
      {options.some((c) => c !== value) && <span className="cat-picks">{options.filter((c) => c !== value).map((c) => <button key={c} type="button" className="chip" dir="auto" onClick={(e) => { e.preventDefault(); onChange(c); }}>{c}</button>)}</span>}
    </>
  );
}

/** Resizes an image file to fit maxW×maxH and returns a JPEG data URL (keeps storage and sync small). */
export async function resizeImage(file: File, maxW = 600, maxH = 900, quality = 0.82): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('This image could not be read.')); i.src = url; });
    const k = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  } finally { URL.revokeObjectURL(url); }
}

const SIZES: Record<Level, string> = { 1: '32px', 2: '26px', 3: '21px', 4: '18px', 5: '15px', 6: '13px' };

export function SettingsModal({ book, onClose, onDelete }: { book: Book; onClose: () => void; onDelete: () => void }) {
  const [d, setD] = useState<Book>(() => structuredClone(book));
  const categories = useCategories();
  const savedCover = useLiveQuery(() => db.covers.get(book.id), [book.id]);
  const [cover, setCover] = useState<string | null | undefined>(undefined); // undefined = unchanged
  const [coverErr, setCoverErr] = useState('');
  useEffect(() => setCoverErr(''), [cover]);
  const shownCover = cover === undefined ? savedCover?.data : cover;
  const set = (p: Partial<Book>) => setD((x) => ({ ...x, ...p }));
  const knownLang = LANGUAGES.some((l) => l.code === d.language);

  const save = async () => {
    const months = d.calendar.months.filter((m) => m.name.trim()).map((m) => ({ name: m.name.trim(), days: Math.max(1, Math.round(m.days) || 1) }));
    if (d.calendar.type === 'custom' && !months.length) return alert('A custom calendar needs at least one month.');
    await db.books.put({ ...d, title: d.title.trim() || 'Untitled', category: d.category.trim() || DEFAULT_CATEGORY, calendar: { ...d.calendar, months }, updatedAt: Date.now() });
    if (cover === null) await db.covers.delete(book.id);
    else if (cover) await db.covers.put({ bookId: book.id, data: cover, updatedAt: Date.now() });
    onClose();
  };
  const months = d.calendar.months;
  const setMonths = (m: typeof months) => set({ calendar: { ...d.calendar, months: m } });

  return (
    <Modal title="Storybook settings" onClose={onClose} wide
      footer={<><button className="btn ghost danger" onClick={onDelete}>Delete storybook…</button><span className="grow" />
        <button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="settings-top">
        <div className="cover-edit">
          {shownCover ? <img src={shownCover} alt="Cover" /> : <div className="cover-empty">No cover</div>}
          <label className="btn ghost sm file-btn">{shownCover ? 'Change' : 'Add cover'}
            <input type="file" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { setCover(await resizeImage(f)); } catch (x) { setCoverErr((x as Error).message); } }} />
          </label>
          {shownCover && <button className="btn ghost sm danger" onClick={() => setCover(null)}>Remove</button>}
          {coverErr && <span className="danger small">{coverErr}</span>}
        </div>
        <div className="settings-fields">
          <Field label="Title"><input dir="auto" value={d.title} onChange={(e) => set({ title: e.target.value })} /></Field>
          <Field label="Category" hint="Groups storybooks in the library."><CategoryInput value={d.category} onChange={(category) => set({ category })} options={categories} /></Field>
          <div className="field"><span className="field-label">Created</span><span className="readonly">{new Date(book.createdAt).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' })}</span></div>
        </div>
      </div>
      <div className="grid2">
        <Field label="Story language" hint="Sets writing direction, spellcheck and name detection rules.">
          <Select label="Story language" value={knownLang ? d.language : '__other'} onChange={(v) => {
            const code = v === '__other' ? 'xx' : v;
            set({ language: code, dir: RTL_LANGS.includes(code) ? 'rtl' : 'ltr' });
          }} options={[...LANGUAGES.map((l) => ({ value: l.code, label: l.name })), { value: '__other', label: 'Other…' }]} />
        </Field>
        <Field label="Direction">
          <Select label="Direction" value={d.dir} onChange={(v) => set({ dir: v as Book['dir'] })} options={[{ value: 'ltr', label: 'Left to right' }, { value: 'rtl', label: 'Right to left' }]} />
        </Field>
      </div>
      {!knownLang && <Field label="Language code (BCP-47)"><input value={d.language} onChange={(e) => set({ language: e.target.value.trim() })} /></Field>}

      <h4 className="section-title">Font sizes & structure</h4>
      <Field label="Body text size" hint="Normal paragraphs use this heading's size. This level can't split the story.">
        <Select label="Body text size" value={String(d.bodyLevel)} onChange={(v) => set({ bodyLevel: Number(v) as Level })} options={([1, 2, 3, 4, 5, 6] as Level[]).map((l) => ({ value: String(l), label: `H${l}`, hint: SIZES[l] }))} />
      </Field>
      <div className="roles">
        {([1, 2, 3, 4, 5, 6] as Level[]).map((l) => (
          <div key={l} className="role-row">
            <span className={`role-sample h${l}`}>H{l}</span>
            {l === d.bodyLevel ? <span className="muted small">Body — not a separator</span> : (
              <Select label={`H${l} role`} value={d.roles[l]} onChange={(v) => set({ roles: { ...d.roles, [l]: v as Role } })} options={[
                { value: 'none', label: 'Styled text only' }, { value: 'part', label: 'Part' }, { value: 'chapter', label: 'Chapter' }, { value: 'scene', label: 'Scene / sub-part' }]} />
            )}
          </div>
        ))}
      </div>
      <p className="muted small">A section runs from its heading to the next heading of the same or a bigger role (scene &lt; chapter &lt; part).</p>
      <Field label="Open the story by" hint="The Story tab opens one section at a time, which keeps long books fast. Switch sections from the dropdown above the page.">
        <Select label="Open the story by" value={d.splitBy ?? 'auto'} onChange={(v) => set({ splitBy: v as SplitBy })} options={[
          { value: 'auto', label: 'Automatic', hint: 'chapters if there are any' }, { value: 'part', label: 'Part' }, { value: 'chapter', label: 'Chapter' },
          { value: 'scene', label: 'Scene / sub-part' }, { value: 'off', label: 'Whole story at once', hint: 'slow for long books' }]} />
      </Field>

      <h4 className="section-title">Calendar & timeline</h4>
      <div className="grid2">
        <Field label="Calendar">
          <Select label="Calendar" value={d.calendar.type} onChange={(v) => set({ calendar: { ...d.calendar, type: v as 'gregorian' | 'custom' } })} options={[{ value: 'gregorian', label: 'Gregorian' }, { value: 'custom', label: 'Custom' }]} />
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
