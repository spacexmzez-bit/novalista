import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { createBook, db, DEFAULT_CATEGORY, LANGUAGES } from './db';
import { BookPage, TABS, type Tab } from './BookPage';
import { ImportDialog, useCategories } from './ImportDialog';
import { CategoryInput } from './SettingsModal';
import { useInstall } from './install';
import { SyncDialog } from './SyncDialog';
import { Field, I, Modal } from './ui';

function parseHash(h: string): { bookId: string | null; tab: Tab } {
  const m = h.match(/^#\/book\/([^/]+)(?:\/(\w+))?/);
  if (!m) return { bookId: null, tab: 'story' };
  return { bookId: m[1], tab: TABS.some((t) => t.id === m[2]) ? (m[2] as Tab) : 'story' };
}

export default function App() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const f = () => setHash(location.hash);
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  const go = (h: string) => { if (location.hash !== h) location.hash = h; else setHash(h); };
  const r = parseHash(hash);
  return r.bookId ? <BookPage key={r.bookId} bookId={r.bookId} tab={r.tab} go={go} /> : <Library go={go} />;
}

const FILTER_KEY = 'sb.libraryFilter';

function Library({ go }: { go: (h: string) => void }) {
  const books = useLiveQuery(() => db.books.orderBy('updatedAt').reverse().toArray(), []);
  const covers = useLiveQuery(() => db.covers.toArray(), []);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [installHelp, setInstallHelp] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [filter, setFilterState] = useState<string>(() => { try { return localStorage.getItem(FILTER_KEY) ?? ''; } catch { return ''; } });
  const setFilter = (f: string) => { setFilterState(f); try { localStorage.setItem(FILTER_KEY, f); } catch { /* private mode */ } };
  const inst = useInstall();
  const coverOf = useMemo(() => new Map((covers ?? []).map((c) => [c.bookId, c.data])), [covers]);

  const groups = useMemo(() => {
    const m = new Map<string, NonNullable<typeof books>>();
    for (const b of books ?? []) {
      const c = b.category || DEFAULT_CATEGORY;
      m.set(c, [...(m.get(c) ?? []), b]);
    }
    // Uncategorized last, others alphabetical
    return [...m].sort((a, b) => (a[0] === DEFAULT_CATEGORY ? 1 : b[0] === DEFAULT_CATEGORY ? -1 : a[0].localeCompare(b[0])));
  }, [books]);
  const activeFilter = groups.some(([c]) => c === filter) ? filter : '';
  const shown = activeFilter ? groups.filter(([c]) => c === activeFilter) : groups;

  return (
    <div className="library">
      <header className="lib-head">
        <div>
          <h1>Storybook</h1>
          <p className="muted">Your novels and stories</p>
        </div>
        <div className="row wrap end">
          {inst.mode && <button className="btn ghost" onClick={() => (inst.mode === 'prompt' ? inst.install() : setInstallHelp(true))}>{I.download} Install app</button>}
          <button className="btn ghost" onClick={() => setSyncing(true)}>{I.cloud} Sync</button>
          <button className="btn ghost" onClick={() => setImporting(true)}>{I.upload} Import</button>
          <button className="btn primary" onClick={() => setCreating(true)}>+ New storybook</button>
        </div>
      </header>

      {groups.length > 1 && (
        <div className="chips" role="tablist" aria-label="Categories">
          <button className={'chip' + (!activeFilter ? ' on' : '')} onClick={() => setFilter('')}>All <span>{books?.length}</span></button>
          {groups.map(([c, l]) => <button key={c} className={'chip' + (activeFilter === c ? ' on' : '')} onClick={() => setFilter(c)} dir="auto">{c} <span>{l.length}</span></button>)}
        </div>
      )}

      {books && books.length === 0 && (
        <div className="empty">
          <p>No storybooks yet.</p>
          <div className="row wrap center-row">
            <button className="btn primary" onClick={() => setCreating(true)}>Create your first storybook</button>
            <button className="btn" onClick={() => setImporting(true)}>Import a file</button>
          </div>
        </div>
      )}
      {shown.map(([cat, list]) => (
        <section key={cat} className="shelf-group">
          {groups.length > 1 && !activeFilter && <h2 className="shelf-title" dir="auto">{cat}</h2>}
          <div className="shelf">
            {list.map((b) => {
              const cover = coverOf.get(b.id);
              return (
                <button key={b.id} className={'book-card' + (cover ? ' has-cover' : '')} onClick={() => go(`#/book/${b.id}/story`)}>
                  {cover ? <img className="bc-cover" src={cover} alt="" /> : <span className="spine" />}
                  <span className="bc-text">
                    <span className="bc-title" dir={b.dir}>{b.title}</span>
                    <span className="bc-meta">{LANGUAGES.find((l) => l.code === b.language)?.name ?? b.language} · {b.calendar.type === 'gregorian' ? 'Gregorian' : 'Custom calendar'}</span>
                    <span className="bc-meta">Edited {new Date(b.updatedAt).toLocaleDateString()}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      <p className="muted small foot-note">Everything is saved on this device. Use Sync to keep your own copy on your server.</p>
      {creating && <CreateModal onClose={() => setCreating(false)} onCreated={(id) => go(`#/book/${id}/story`)} defaultCategory={activeFilter || DEFAULT_CATEGORY} />}
      {syncing && <SyncDialog onClose={() => setSyncing(false)} />}
      {importing && <ImportDialog book={null} onClose={() => setImporting(false)} onCreated={(id) => { setImporting(false); go(`#/book/${id}/story`); }} />}
      {installHelp && (
        <Modal title="Install Storybook" onClose={() => setInstallHelp(false)}>
          {inst.mode === 'ios' ? (
            <ol className="steps">
              <li>Open this site in <b>Safari</b>.</li>
              <li>Tap the <b>Share</b> button (the square with an arrow).</li>
              <li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li>
            </ol>
          ) : (
            <ol className="steps">
              <li>Open the browser menu (⋮ or ⋯).</li>
              <li>Choose <b>Install app</b> or <b>Add to Home screen</b>.</li>
              <li>If neither is there, reload the page once and try again — the browser offers installing after the app has loaded fully.</li>
            </ol>
          )}
          <p className="muted small">The installed app opens in its own window and works offline. Your storybooks are the same in the app and in the browser on this device.</p>
        </Modal>
      )}
    </div>
  );
}

function CreateModal({ onClose, onCreated, defaultCategory }: { onClose: () => void; onCreated: (id: string) => void; defaultCategory: string }) {
  const [title, setTitle] = useState('');
  const [lang, setLang] = useState('ar');
  const [cal, setCal] = useState<'gregorian' | 'custom'>('gregorian');
  const [category, setCategory] = useState(defaultCategory);
  const categories = useCategories();
  const create = async () => onCreated(await createBook(title, lang, cal, category));
  return (
    <Modal title="New storybook" onClose={onClose}
      footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={create}>Create</button></>}>
      <Field label="Title"><input dir="auto" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} /></Field>
      <Field label="Category"><CategoryInput value={category} onChange={setCategory} options={categories} /></Field>
      <Field label="Story language" hint="You can change this later in Settings.">
        <select value={lang} onChange={(e) => setLang(e.target.value)}>
          {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </select>
      </Field>
      <Field label="Calendar" hint={cal === 'custom' ? 'Define month names and lengths in Settings after creating.' : undefined}>
        <select value={cal} onChange={(e) => setCal(e.target.value as 'gregorian' | 'custom')}>
          <option value="gregorian">Gregorian</option>
          <option value="custom">Custom (fictional)</option>
        </select>
      </Field>
    </Modal>
  );
}
