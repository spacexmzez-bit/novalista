import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, deleteBook, storyDocId, type Book } from './db';
import { docFromJSON } from './extensions';
import { getOutline } from './outline';
import { EXPORT_FORMATS, FULL_TEXT_EXPORT, runExport, type ExportFormat, type ExportOptions } from './exporter';
import { flushEditor } from './history';
import { Modal } from './ui';

export function ExportDialog({ book, onClose }: { book: Book; onClose: () => void }) {
  const row = useLiveQuery(() => db.docs.get(storyDocId(book.id)), [book.id]);
  const hasCover = useLiveQuery(async () => !!(await db.covers.get(book.id)), [book.id]);
  const outline = useMemo(() => { const d = docFromJSON(row?.content); return d ? getOutline(d, book) : []; }, [row, book]);
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [whole, setWhole] = useState(true);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [ap, setAp] = useState<ExportOptions['appendix']>({ characters: false, timeline: false, info: false, direction: false });
  const [cover, setCover] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const toggle = (sid: string) => {
    // selecting a part selects everything inside it
    const s = outline.find((x) => x.sid === sid)!;
    const inside = outline.filter((x) => x.pos >= s.pos && x.pos < s.end).map((x) => x.sid);
    const n = new Set(sel);
    if (n.has(sid)) inside.forEach((i) => n.delete(i)); else inside.forEach((i) => n.add(i));
    setSel(n);
  };
  const go = async () => {
    setBusy(true); setErr('');
    try {
      await flushEditor(book.id);
      await runExport(book.id, { format, sids: whole ? null : [...sel], appendix: ap, cover: cover && !!hasCover });
      if (format !== 'pdf') onClose();
    } catch (e) { setErr(String((e as Error).message ?? e)); }
    finally { setBusy(false); }
  };
  const isBackup = format === 'json';
  return (
    <Modal title="Export" onClose={onClose} wide
      footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Close</button>
        <button className="btn primary" disabled={busy || (!whole && !sel.size && !isBackup)} onClick={go}>{busy ? 'Exporting…' : format === 'pdf' ? 'Open print dialog' : 'Export'}</button></>}>
      <div className="fmt-grid">
        {EXPORT_FORMATS.map((f) => (
          <label key={f.id} className={'fmt' + (format === f.id ? ' on' : '')}>
            <input type="radio" checked={format === f.id} onChange={() => setFormat(f.id)} />
            <b>{f.label}</b><span className="muted small">{f.hint}</span>
          </label>
        ))}
      </div>
      {!isBackup && <>
        <div className="choice-list">
          <span className="field-label">What to export</span>
          <label className="choice"><input type="radio" checked={whole} onChange={() => setWhole(true)} /> The whole story</label>
          <label className="choice"><input type="radio" checked={!whole} disabled={!outline.length} onChange={() => setWhole(false)} /> Selected parts / chapters {!outline.length && <span className="muted small">(the story has no headings yet)</span>}</label>
        </div>
        {!whole && (
          <ul className="pick-list checks">
            {outline.map((s) => (
              <li key={s.sid} style={{ paddingInlineStart: 8 + s.depth * 16 }}>
                <label className="check"><input type="checkbox" checked={sel.has(s.sid)} onChange={() => toggle(s.sid)} /> <span className="muted small">{s.role} {s.index}</span> <span dir="auto">{s.title || 'Untitled'}</span></label>
              </li>
            ))}
          </ul>
        )}
        <div className="field">
          <span className="field-label">Add at the end</span>
          <div className="row wrap">
            {(['characters', 'timeline', 'info', 'direction'] as const).map((k) => (
              <label key={k} className="check"><input type="checkbox" checked={ap[k]} onChange={(e) => setAp({ ...ap, [k]: e.target.checked })} /> {{ characters: 'Characters', timeline: 'Timeline', info: 'General info', direction: 'Direction notes' }[k]}</label>
            ))}
          </div>
        </div>
        {hasCover && ['pdf', 'html', 'epub'].includes(format) && <label className="check"><input type="checkbox" checked={cover} onChange={(e) => setCover(e.target.checked)} /> Include the cover</label>}
      </>}
      {isBackup && <p className="small">The backup contains the story, direction notes, characters, timeline, general info, settings and cover. Restore it from Import (in the library as a new storybook, or inside a storybook to merge characters, events and cards).</p>}
      {format === 'pdf' && <p className="muted small">In the print dialog choose “Save as PDF” as the printer. Parts and chapters start on a new page.</p>}
      {err && <p className="error-box">{err}</p>}
    </Modal>
  );
}

export function DeleteDialog({ book, onClose, onDeleted }: { book: Book; onClose: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = typed.trim() === book.title.trim();
  return (
    <Modal title="Delete storybook" onClose={onClose}
      footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn danger-solid" disabled={!ok || busy} onClick={async () => { setBusy(true); await deleteBook(book.id); onDeleted(); }}>Delete forever</button></>}>
      <p>“<b dir="auto">{book.title}</b>” and everything in it — story, characters, timeline, general info, direction, cover and history — will be deleted from this device. This can't be undone.</p>
      <div className="field">
        <span className="field-label">Keep a copy first</span>
        <div className="row wrap">
          <button className="btn" onClick={async () => { await flushEditor(book.id); await runExport(book.id, FULL_TEXT_EXPORT); }}>Export as .txt</button>
          <button className="btn" onClick={async () => { await flushEditor(book.id); await runExport(book.id, { ...FULL_TEXT_EXPORT, format: 'json' }); }}>Full backup (.json)</button>
        </div>
        <span className="field-hint">The .txt holds all text (story, characters, timeline, info, direction). Only the .json backup can be imported back.</span>
      </div>
      <label className="field">
        <span className="field-label">Type the title to confirm</span>
        <input dir="auto" value={typed} placeholder={book.title} onChange={(e) => setTyped(e.target.value)} />
      </label>
    </Modal>
  );
}
