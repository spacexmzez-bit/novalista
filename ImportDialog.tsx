import { useEffect, useMemo, useState, type JSX } from 'react';
import { createBook, db, DEFAULT_CATEGORY, insertBookData, isRTLText, LANGUAGES, storyDocId, BACKUP_FORMAT, type BackupData, type Book } from './db';
import { appendDocs, docText, fileToDoc, levelsFor, TEXT_EXTENSIONS, type ConvertOptions, type J, type SourceFormat } from './convert';
import { docFromJSON } from './extensions';
import { getOutline } from './outline';
import { replaceStory } from './history';
import { applyPlan, buildPlan, buildPrompt, parseLoose, planCount, prepareStory, type CardPlan, type Ctx, type Mode, type Plan } from './jsonImport';
import { formatDate } from './calendar';
import { Field, Modal } from './ui';
import { CategoryInput } from './SettingsModal';

type Target = 'append' | 'replace' | 'new';

/**
 * Import dialog.
 * - Inside a storybook: text files (append / replace / new storybook) and JSON (LLM format or a backup).
 * - In the library: text files and backups, always as a new storybook.
 */
export function ImportDialog({ book, onClose, onCreated, runExclusive }: {
  book: Book | null;
  onClose: () => void;
  onCreated: (id: string) => void;
  runExclusive?: (fn: () => Promise<void>) => Promise<void>;
}) {
  const [tab, setTab] = useState<'file' | 'json'>('file');
  return (
    <Modal title="Import" onClose={onClose} wide>
      <div className="seg">
        <button className={tab === 'file' ? 'on' : ''} onClick={() => setTab('file')}>Text file</button>
        <button className={tab === 'json' ? 'on' : ''} onClick={() => setTab('json')}>{book ? 'JSON / AI helper' : 'Backup (.json)'}</button>
      </div>
      {tab === 'file' ? <FileImport book={book} onClose={onClose} onCreated={onCreated} runExclusive={runExclusive} />
        : book ? <JsonImport book={book} onClose={onClose} runExclusive={runExclusive} />
          : <BackupRestore onCreated={onCreated} />}
    </Modal>
  );
}

const exclusive = (r?: (fn: () => Promise<void>) => Promise<void>) => r ?? ((fn: () => Promise<void>) => fn());

/* ---------------- text files ---------------- */
function FileImport({ book, onClose, onCreated, runExclusive }: { book: Book | null; onClose: () => void; onCreated: (id: string) => void; runExclusive?: (fn: () => Promise<void>) => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [opts, setOpts] = useState<ConvertOptions>({ format: 'auto', detectHeadings: true, convertQuotes: false, ...levelsFor(book) });
  const [res, setRes] = useState<{ doc: J; format: string } | null>(null);
  const [err, setErr] = useState('');
  const [target, setTarget] = useState<Target>(book ? 'append' : 'new');
  const [title, setTitle] = useState('');
  const [lang, setLang] = useState(book?.language ?? 'en');
  const [category, setCategory] = useState(book?.category ?? DEFAULT_CATEGORY);
  const [cal, setCal] = useState<'gregorian' | 'custom'>('gregorian');
  const [busy, setBusy] = useState(false);
  const categories = useCategories();

  useEffect(() => {
    if (!file) return;
    let live = true;
    setErr('');
    fileToDoc(file, opts).then((r) => {
      if (!live) return;
      setRes(r);
      if (!book) setLang(isRTLText(docText(r.doc).slice(0, 4000)) ? 'ar' : 'en');
    }).catch((e) => live && (setRes(null), setErr(String(e?.message ?? e))));
    return () => { live = false; };
  }, [file, opts, book]);

  const stats = useMemo(() => {
    if (!res) return null;
    const pm = docFromJSON(res.doc);
    const text = docText(res.doc);
    const fake = { ...(book ?? {}), roles: book?.roles ?? { 1: 'part', 2: 'chapter', 3: 'scene', 4: 'none', 5: 'none', 6: 'none' }, bodyLevel: book?.bodyLevel ?? 4 } as Book;
    return { words: (text.match(/[\p{L}\p{N}]+/gu) ?? []).length, sections: pm ? getOutline(pm, fake).length : 0, preview: text.slice(0, 400) };
  }, [res, book]);

  const go = async () => {
    if (!res || !file) return;
    setBusy(true);
    try {
      if (target === 'new' || !book) {
        const id = await createBook(title || file.name.replace(/\.[^.]+$/, ''), lang, cal, category, res.doc);
        onCreated(id);
        return;
      }
      await exclusive(runExclusive)(async () => {
        const cur = (await db.docs.get(storyDocId(book.id)))?.content as J | null;
        const content = target === 'replace' ? res.doc : appendDocs(cur, res.doc);
        await replaceStory(book, content, 'import', `Imported ${file.name} (${target === 'replace' ? 'replaced the story' : 'added at the end'})`);
      });
      onClose();
    } catch (e) { setErr(String((e as Error).message ?? e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="import-body">
      <label className="file-drop">
        <input type="file" accept={TEXT_EXTENSIONS.filter((e) => e !== '.json').join(',') + ',text/*'} onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f) setTitle(f.name.replace(/\.[^.]+$/, '')); }} />
        <span>{file ? file.name : 'Choose a file — .txt, .md, .html or .docx'}</span>
      </label>
      {file && <>
        <div className="grid2">
          <Field label="Read as">
            <select value={opts.format} onChange={(e) => setOpts({ ...opts, format: e.target.value as SourceFormat })}>
              <option value="auto">Automatic (by file type)</option>
              <option value="text">Plain text</option>
              <option value="markdown">Markdown</option>
              <option value="html">HTML</option>
              <option value="docx">Word (.docx)</option>
            </select>
          </Field>
          <div className="field">
            <span className="field-label">Options</span>
            <label className="check"><input type="checkbox" checked={opts.detectHeadings} onChange={(e) => setOpts({ ...opts, detectHeadings: e.target.checked })} /> Detect "Chapter / الفصل" lines as headings (plain text)</label>
            <label className="check"><input type="checkbox" checked={opts.convertQuotes} onChange={(e) => setOpts({ ...opts, convertQuotes: e.target.checked })} /> Turn “quoted speech” into Quotation style</label>
          </div>
        </div>
        {err && <p className="error-box">{err}</p>}
        {stats && (
          <div className="preview-box">
            <div className="muted small">{res?.format} · {stats.words.toLocaleString()} words · {stats.sections} part/chapter headings found</div>
            <p dir="auto">{stats.preview}{stats.preview.length >= 400 ? '…' : ''}</p>
          </div>
        )}
        {book && (
          <div className="choice-list">
            <span className="field-label">Put it</span>
            <label className="choice"><input type="radio" checked={target === 'append'} onChange={() => setTarget('append')} /> At the end of “{book.title}”</label>
            <label className="choice"><input type="radio" checked={target === 'replace'} onChange={() => setTarget('replace')} /> Replace the story of “{book.title}” <span className="muted small">(current text is kept in History)</span></label>
            <label className="choice"><input type="radio" checked={target === 'new'} onChange={() => setTarget('new')} /> In a new storybook</label>
          </div>
        )}
        {(target === 'new' || !book) && (
          <div className="grid2">
            <Field label="Title"><input dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
            <Field label="Category"><CategoryInput value={category} onChange={setCategory} options={categories} /></Field>
            <Field label="Story language"><select value={lang} onChange={(e) => setLang(e.target.value)}>{LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select></Field>
            <Field label="Calendar"><select value={cal} onChange={(e) => setCal(e.target.value as 'gregorian' | 'custom')}><option value="gregorian">Gregorian</option><option value="custom">Custom (fictional)</option></select></Field>
          </div>
        )}
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!res || busy} onClick={go}>{busy ? 'Importing…' : 'Import'}</button>
        </div>
      </>}
    </div>
  );
}

export function useCategories() {
  const [cats, setCats] = useState<string[]>([]);
  useEffect(() => { db.books.toArray().then((b) => setCats([...new Set([DEFAULT_CATEGORY, ...b.map((x) => x.category || DEFAULT_CATEGORY)])].sort())); }, []);
  return cats;
}

/* ---------------- backups (library) ---------------- */
function BackupRestore({ onCreated }: { onCreated: (id: string) => void }) {
  const [err, setErr] = useState('');
  const [data, setData] = useState<BackupData | null>(null);
  const read = async (f: File) => {
    setErr(''); setData(null);
    const r = parseLoose(await f.text());
    if (r.error) return setErr(r.error);
    const d = r.data as BackupData;
    if (!d || d.format !== BACKUP_FORMAT || !d.book) return setErr('This file is not a Storybook backup. To add characters or events from an AI, open a storybook and use Import → JSON / AI helper.');
    setData(d);
  };
  return (
    <div className="import-body">
      <label className="file-drop">
        <input type="file" accept=".json,application/json" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
        <span>Choose a backup file (.storybook.json)</span>
      </label>
      {err && <p className="error-box">{err}</p>}
      {data && (
        <div className="preview-box">
          <b dir="auto">{data.book.title}</b>
          <div className="muted small">{data.characters.length} characters · {data.events.length} events · {data.infoCards.length} info cards · exported {new Date(data.exportedAt).toLocaleString()}</div>
          <p className="small">It will be added as a new storybook. Your existing storybooks are not changed. Edit history is not part of backups.</p>
          <div className="modal-actions"><button className="btn primary" onClick={async () => onCreated(await insertBookData(data, data.book.title))}>Restore as new storybook</button></div>
        </div>
      )}
    </div>
  );
}

/* ---------------- JSON / AI helper ---------------- */
function JsonImport({ book, onClose, runExclusive }: { book: Book; onClose: () => void; runExclusive?: (fn: () => Promise<void>) => Promise<void> }) {
  const [text, setText] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [incChars, setIncChars] = useState(true);
  const [incSecs, setIncSecs] = useState(true);
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState(false);
  const [, force] = useState(0);
  const rerender = () => force((x) => x + 1);

  const loadCtx = async (): Promise<Ctx> => {
    const b = (await db.books.get(book.id))!;
    const doc = docFromJSON((await db.docs.get(storyDocId(book.id)))?.content);
    const c: Ctx = {
      book: b,
      outline: doc ? getOutline(doc, b) : [],
      chars: await db.characters.where('bookId').equals(book.id).toArray(),
      events: await db.events.where('bookId').equals(book.id).toArray(),
      cards: await db.infoCards.where('bookId').equals(book.id).toArray(),
    };
    setCtx(c);
    return c;
  };

  const copyFormat = async () => {
    const p = buildPrompt(await loadCtx(), { characters: incChars, sections: incSecs });
    try { await navigator.clipboard.writeText(p); setCopied('Copied. Paste it into your AI chat, then paste its answer below.'); }
    catch { setText(p); setCopied('Copying was blocked — the format was put in the box below; select it and copy it manually.'); }
  };
  const check = async (src = text) => {
    const r = parseLoose(src);
    const c = await loadCtx();
    if (r.error) { setPlan({ source: 'import', characters: [], events: [], times: [], cards: [], direction: [], story: null, storyMode: 'ignore', errors: [r.error], warnings: [] }); return; }
    setPlan(await buildPlan(r.data, c));
  };
  const apply = async () => {
    if (!plan || !ctx) return;
    setBusy(true);
    try {
      await exclusive(runExclusive)(async () => {
        if (plan.story && plan.storyMode !== 'ignore') {
          const cur = (await db.docs.get(storyDocId(book.id)))?.content as J | null;
          const doc = prepareStory(plan.story);
          await replaceStory(ctx.book, plan.storyMode === 'replace' ? doc : appendDocs(cur, doc), 'import', `JSON import (${plan.storyMode === 'replace' ? 'replaced the story' : 'added story text'})`);
        }
        await applyPlan(plan, ctx);
      });
      onClose();
    } finally { setBusy(false); }
  };

  const modeSel = (p: { mode: Mode }, disabled = false) => (
    <select className="mode-sel" value={p.mode} disabled={disabled} onChange={(e) => { p.mode = e.target.value as Mode; rerender(); }}>
      <option value="merge">Merge</option><option value="replace">Replace</option><option value="skip">Skip</option>
    </select>
  );
  const cardRows = (items: CardPlan[], depth: number): JSX.Element[] => items.flatMap((c) => [
    <li key={c.key} style={{ paddingInlineStart: depth * 16 }}>
      <span className={'badge-k ' + (c.match ? 'upd' : 'new')}>{c.match ? 'Update' : 'New'}</span>
      <span className="grow"><bdi>{c.title}</bdi></span>
      {c.match && modeSel(c)}
      {c.issues.map((i, k) => <div key={k} className="issue">{i}</div>)}
    </li>,
    ...(c.mode === 'skip' ? [] : cardRows(c.children, depth + 1)),
  ]);

  return (
    <div className="import-body">
      <div className="ai-box">
        <p className="small">Ask an AI to fill in your storybook: copy the format, paste it into the AI chat where you discussed your story, then paste the AI's answer below.</p>
        <div className="row wrap">
          <button className="btn" onClick={copyFormat}>Copy format</button>
          <label className="check"><input type="checkbox" checked={incChars} onChange={(e) => setIncChars(e.target.checked)} /> Include existing character names</label>
          <label className="check"><input type="checkbox" checked={incSecs} onChange={(e) => setIncSecs(e.target.checked)} /> Include part/chapter list</label>
        </div>
        {copied && <p className="ok small">{copied}</p>}
      </div>
      <textarea className="mono" rows={8} dir="auto" placeholder="Paste JSON here (code fences are fine)…" value={text} onChange={(e) => { setText(e.target.value); setPlan(null); }} />
      <div className="row wrap">
        <label className="btn ghost file-btn">Open file…<input type="file" accept=".json,.txt,.md,application/json,text/*" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const t = await f.text(); setText(t); check(t); } }} /></label>
        <span className="grow" />
        <button className="btn" disabled={!text.trim()} onClick={() => check()}>Check</button>
      </div>

      {plan && (
        <div className="plan">
          {plan.errors.map((e, i) => <p key={'e' + i} className="error-box">{e}</p>)}
          {plan.warnings.length > 0 && <div className="warn-box">{plan.warnings.map((w, i) => <div key={i}>{w}</div>)}</div>}
          {plan.source === 'backup' && <p className="muted small">This is a full backup. Records are matched by their saved ids first, so importing it again updates the same characters, events and cards.</p>}

          {plan.characters.length > 0 && <section><h4>Characters</h4><ul className="plan-list">
            {plan.characters.map((c) => (
              <li key={c.key}>
                <span className={'badge-k ' + (c.conflict.length ? 'bad' : c.match ? 'upd' : 'new')}>{c.conflict.length ? 'Conflict' : c.match ? 'Update' : 'New'}</span>
                <span className="grow"><bdi>{c.data.name}</bdi>{c.match && c.matchedBy !== 'name' ? <span className="muted small"> → {c.match.name} (by {c.matchedBy})</span> : null}</span>
                {c.match && modeSel(c)}
                {c.conflict.length > 0 && <div className="issue">Matches more than one existing character ({c.conflict.join(', ')}) — skipped.</div>}
                {c.issues.map((i, k) => <div key={k} className="issue">{i}</div>)}
              </li>))}
          </ul></section>}

          {plan.events.length > 0 && <section><h4>Timeline events</h4><ul className="plan-list">
            {plan.events.map((e) => (
              <li key={e.key}>
                <span className={'badge-k ' + (e.match ? 'upd' : 'new')}>{e.match ? 'Update' : 'New'}</span>
                <span className="grow"><bdi>{e.data.title}</bdi> <span className="muted small">· {formatDate(book.calendar, e.data.date)}</span></span>
                {e.match && modeSel(e)}
                {e.issues.map((i, k) => <div key={k} className="issue">{i}</div>)}
              </li>))}
          </ul></section>}

          {plan.times.length > 0 && <section><h4>Chapter times</h4><ul className="plan-list">
            {plan.times.map((t) => (
              <li key={t.key}>
                <span className={'badge-k ' + (t.existing ? 'upd' : 'new')}>{t.existing ? 'Has time' : 'New'}</span>
                <span className="grow"><bdi>{t.label}</bdi> <span className="muted small">→ {formatDate(book.calendar, t.date)}{t.existing ? ` (now ${formatDate(book.calendar, t.existing)})` : ''}</span></span>
                {t.existing && modeSel(t)}
                {t.existing && t.mode === 'merge' && <div className="issue">Merge keeps the current time. Choose Replace to use the new one.</div>}
              </li>))}
          </ul></section>}

          {plan.cards.length > 0 && <section><h4>General info cards</h4><ul className="plan-list">{cardRows(plan.cards, 0)}</ul></section>}
          {plan.direction.length > 0 && <section><h4>Direction notes</h4><p className="small">{plan.direction.length} note(s) will be added at the end of the Direction tab ({plan.direction.filter((d) => d.sid).length} connected to a section).</p></section>}
          {plan.story && <section><h4>Story text</h4>
            <div className="choice-list">
              <label className="choice"><input type="radio" checked={plan.storyMode === 'ignore'} onChange={() => { plan.storyMode = 'ignore'; rerender(); }} /> Don't change the story</label>
              <label className="choice"><input type="radio" checked={plan.storyMode === 'append'} onChange={() => { plan.storyMode = 'append'; rerender(); }} /> Add it at the end of the story</label>
              <label className="choice"><input type="radio" checked={plan.storyMode === 'replace'} onChange={() => { plan.storyMode = 'replace'; rerender(); }} /> Replace the story <span className="muted small">(current text is kept in History)</span></label>
            </div>
          </section>}

          {(planCount(plan) > 0) && (
            <div className="modal-actions">
              <span className="muted small grow">Merge fills only empty fields and adds new names, traits and connections. Replace overwrites the fields present in the JSON. Missing fields are never cleared.</span>
              <button className="btn ghost" onClick={onClose}>Cancel</button>
              <button className="btn primary" disabled={busy} onClick={apply}>{busy ? 'Importing…' : `Import ${planCount(plan)} item(s)`}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
