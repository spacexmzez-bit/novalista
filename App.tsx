import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { createBook, db, LANGUAGES } from './db';
import { BookPage, type Tab } from './BookPage';
import { Field, Modal } from './ui';

const TABS: Tab[] = ['story', 'characters', 'direction', 'timeline', 'info'];

function parseHash(h: string): { bookId: string | null; tab: Tab } {
  const m = h.match(/^#\/book\/([^/]+)(?:\/(\w+))?/);
  if (!m) return { bookId: null, tab: 'story' };
  return { bookId: m[1], tab: TABS.includes(m[2] as Tab) ? (m[2] as Tab) : 'story' };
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

function Library({ go }: { go: (h: string) => void }) {
  const books = useLiveQuery(() => db.books.orderBy('updatedAt').reverse().toArray(), []);
  const [creating, setCreating] = useState(false);
  return (
    <div className="library">
      <header className="lib-head">
        <div>
          <h1>Storybook</h1>
          <p className="muted">Your novels and stories</p>
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}>+ New storybook</button>
      </header>
      {books && books.length === 0 && (
        <div className="empty">
          <p>No storybooks yet.</p>
          <button className="btn primary" onClick={() => setCreating(true)}>Create your first storybook</button>
        </div>
      )}
      <div className="shelf">
        {books?.map((b) => (
          <button key={b.id} className="book-card" onClick={() => go(`#/book/${b.id}/story`)}>
            <span className="spine" />
            <span className="bc-title" dir={b.dir}>{b.title}</span>
            <span className="bc-meta">{LANGUAGES.find((l) => l.code === b.language)?.name ?? b.language} · {b.calendar.type === 'gregorian' ? 'Gregorian' : 'Custom calendar'}</span>
            <span className="bc-meta">Edited {new Date(b.updatedAt).toLocaleDateString()}</span>
          </button>
        ))}
      </div>
      <p className="muted small foot-note">Everything is saved on this device. Sync between devices comes in a later version.</p>
      {creating && <CreateModal onClose={() => setCreating(false)} onCreated={(id) => go(`#/book/${id}/story`)} />}
    </div>
  );
}

function CreateModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [lang, setLang] = useState('ar');
  const [cal, setCal] = useState<'gregorian' | 'custom'>('gregorian');
  const create = async () => onCreated(await createBook(title, lang, cal));
  return (
    <Modal title="New storybook" onClose={onClose}
      footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={create}>Create</button></>}>
      <Field label="Title"><input dir="auto" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} /></Field>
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
