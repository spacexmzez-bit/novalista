import { useCallback, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { StoryTab, type Jump } from './StoryTab';
import { CharactersTab } from './CharactersTab';
import { DirectionTab } from './DirectionTab';
import { TimelineTab } from './TimelineTab';
import { InfoTab } from './InfoTab';
import { SettingsModal } from './SettingsModal';
import { I } from './ui';

export type Tab = 'story' | 'characters' | 'direction' | 'timeline' | 'info';
const TABS: { id: Tab; label: string }[] = [
  { id: 'story', label: 'Story' },
  { id: 'characters', label: 'Characters' },
  { id: 'direction', label: 'Direction' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'info', label: 'General info' },
];

export function BookPage({ bookId, tab, go }: { bookId: string; tab: Tab; go: (hash: string) => void }) {
  const book = useLiveQuery(() => db.books.get(bookId), [bookId], null);
  const [settings, setSettings] = useState(false);
  const [jump, setJump] = useState<Jump | null>(null);
  const [charSel, setCharSel] = useState<string | null>(null);
  const [focusSid, setFocusSid] = useState<string | null>(null);
  const setTab = (t: Tab) => go(`#/book/${bookId}/${t}`);
  const clearCharSel = useCallback(() => setCharSel(null), []);

  if (book === null) return <div className="loading">Loading…</div>;
  if (!book) return <div className="pad center"><p>Storybook not found.</p><button className="btn" onClick={() => go('#/')}>Back to library</button></div>;

  const jumpTo = (sid: string) => { setJump({ sid, nonce: Date.now() }); setTab('story'); };

  return (
    <div className="book">
      <header className="book-head">
        <button className="icon-btn" onClick={() => go('#/')} aria-label="Library">{I.back}</button>
        <h1 className="book-title" dir="auto">{book.title}</h1>
        <button className="icon-btn" onClick={() => setSettings(true)} aria-label="Settings">{I.gear}</button>
      </header>
      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={'tab' + (tab === t.id ? ' on' : '')} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </nav>
      <main className="book-body">
        {tab === 'story' && <StoryTab book={book} jump={jump}
          onOpenCharacter={(id) => { setCharSel(id); setTab('characters'); }}
          onOpenDirection={(sid) => { setFocusSid(sid); setTab('direction'); }} />}
        {tab === 'characters' && <CharactersTab book={book} selectId={charSel} onSelected={clearCharSel} />}
        {tab === 'direction' && <DirectionTab book={book} focusSid={focusSid} onJump={jumpTo} />}
        {tab === 'timeline' && <TimelineTab book={book} onJump={jumpTo} />}
        {tab === 'info' && <InfoTab book={book} />}
      </main>
      {settings && <SettingsModal book={book} onClose={() => setSettings(false)} onDeleted={() => { setSettings(false); go('#/'); }} />}
    </div>
  );
}
