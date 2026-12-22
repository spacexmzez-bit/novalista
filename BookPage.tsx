import { useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { cloneBook, db } from './db';
import { StoryTab, type Jump } from './StoryTab';
import { CharactersTab } from './CharactersTab';
import { DirectionTab } from './DirectionTab';
import { TimelineTab } from './TimelineTab';
import { InfoTab } from './InfoTab';
import { AnalysisTab } from './AnalysisTab';
import { HistoryTab } from './HistoryTab';
import { SettingsModal } from './SettingsModal';
import { SyncDialog } from './SyncDialog';
import { FindDialog } from './FindDialog';
import { ImportDialog } from './ImportDialog';
import { DeleteDialog, ExportDialog } from './BookDialogs';
import { flushEditor } from './history';
import { I, Menu } from './ui';

export type Tab = 'story' | 'characters' | 'direction' | 'timeline' | 'info' | 'analysis' | 'history';
export const TABS: { id: Tab; label: string }[] = [
  { id: 'story', label: 'Story' },
  { id: 'characters', label: 'Characters' },
  { id: 'direction', label: 'Direction' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'info', label: 'General info' },
  { id: 'analysis', label: 'Analysis' },
  { id: 'history', label: 'History' },
];

type Dialog = 'settings' | 'import' | 'export' | 'sync' | 'find' | 'delete' | null;

export function BookPage({ bookId, tab, go }: { bookId: string; tab: Tab; go: (hash: string) => void }) {
  const book = useLiveQuery(() => db.books.get(bookId), [bookId], null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [jump, setJump] = useState<Jump | null>(null);
  const [charSel, setCharSel] = useState<string | null>(null);
  const [focusSid, setFocusSid] = useState<string | null>(null);
  const [suspended, setSuspended] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [findText, setFindText] = useState('');
  const setTab = (t: Tab) => go(`#/book/${bookId}/${t}`);
  const clearCharSel = useCallback(() => setCharSel(null), []);

  const openFind = useCallback((text: string) => { setFindText(text); setDialog('find'); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.code !== 'KeyH' || dialog) return;
      e.preventDefault();
      const t = String(window.getSelection() ?? '').trim();
      openFind(t.length <= 60 && !t.includes('\n') ? t : '');
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [dialog, openFind]);

  /** Saves and closes open editors, runs fn, then reopens them with fresh data (used by imports and restores). */
  const runExclusive = useCallback(async (fn: () => Promise<void>) => {
    await flushEditor(bookId);
    setSuspended(true);
    await new Promise((r) => setTimeout(r, 60));
    try { await fn(); } finally { setReloadKey((k) => k + 1); setSuspended(false); }
  }, [bookId]);

  if (book === null) return <div className="loading">Loading…</div>;
  if (!book) return <div className="pad center"><p>Storybook not found.</p><button className="btn" onClick={() => go('#/')}>Back to library</button></div>;

  const jumpTo = (sid: string) => { setJump({ sid, nonce: Date.now() }); setTab('story'); };
  const clone = async () => {
    await flushEditor(book.id);
    const id = await cloneBook(book.id);
    go(`#/book/${id}/story`);
  };

  return (
    <div className="book">
      <header className="book-head">
        <button className="icon-btn" onClick={() => go('#/')} aria-label="Library">{I.back}</button>
        <h1 className="book-title" dir="auto">{book.title}</h1>
        <button className="icon-btn" onClick={(e) => setMenu(e.currentTarget.getBoundingClientRect())} aria-label="Storybook menu">{I.more}</button>
      </header>
      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={'tab' + (tab === t.id ? ' on' : '')} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </nav>
      <main className="book-body" key={reloadKey}>
        {suspended ? <div className="loading">Working…</div> : <>
          {tab === 'story' && <StoryTab book={book} jump={jump}
            onOpenCharacter={(id) => { setCharSel(id); setTab('characters'); }}
            onOpenDirection={(sid) => { setFocusSid(sid); setTab('direction'); }} onFind={openFind} />}
          {tab === 'characters' && <CharactersTab book={book} selectId={charSel} onSelected={clearCharSel} />}
          {tab === 'direction' && <DirectionTab book={book} focusSid={focusSid} onJump={jumpTo} />}
          {tab === 'timeline' && <TimelineTab book={book} onJump={jumpTo} />}
          {tab === 'info' && <InfoTab book={book} />}
          {tab === 'analysis' && <AnalysisTab book={book} />}
          {tab === 'history' && <HistoryTab book={book} runExclusive={runExclusive} />}
        </>}
      </main>
      {menu && <Menu anchor={menu} onClose={() => setMenu(null)} items={[
        { label: 'Settings', onClick: () => setDialog('settings') },
        { label: 'Find & replace…', onClick: () => openFind('') },
        { label: 'Import…', onClick: () => setDialog('import') },
        { label: 'Export…', onClick: () => setDialog('export') },
        { label: 'Sync…', onClick: () => setDialog('sync') },
        { label: 'Clone storybook', onClick: clone },
        { label: 'Delete storybook…', onClick: () => setDialog('delete'), danger: true },
      ]} />}
      {dialog === 'settings' && <SettingsModal book={book} onClose={() => setDialog(null)} onDelete={() => setDialog('delete')} />}
      {dialog === 'import' && <ImportDialog book={book} runExclusive={runExclusive} onClose={() => setDialog(null)} onCreated={(id) => { setDialog(null); go(`#/book/${id}/story`); }} />}
      {dialog === 'find' && <FindDialog book={book} initial={findText} runExclusive={runExclusive} onClose={() => setDialog(null)} />}
      {dialog === 'sync' && <SyncDialog currentBookId={book.id} runExclusive={runExclusive} onClose={() => setDialog(null)} />}
      {dialog === 'export' && <ExportDialog book={book} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && <DeleteDialog book={book} onClose={() => setDialog(null)} onDeleted={() => { setDialog(null); go('#/'); }} />}
    </div>
  );
}
