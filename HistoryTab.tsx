import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Book, type LogEntry, type Snapshot } from './db';
import { KEEP_DAYS, restoreSnapshot, snapshotDoc } from './history';
import { docText } from './convert';
import { Modal } from './ui';

const KIND: Record<LogEntry['kind'], string> = { baseline: 'History started', session: 'Editing session', restore: 'Restored', import: 'Import' };

export function HistoryTab({ book, runExclusive }: { book: Book; runExclusive: (fn: () => Promise<void>) => Promise<void> }) {
  const log = useLiveQuery(() => db.log.where('[bookId+at]').between([book.id, -Infinity], [book.id, Infinity]).reverse().toArray(), [book.id]);
  const snaps = useLiveQuery(() => db.snapshots.where('bookId').equals(book.id).toArray(), [book.id]);
  const [view, setView] = useState<{ snap: Snapshot; entry: LogEntry; text: string } | null>(null);
  const snapById = useMemo(() => new Map((snaps ?? []).map((s) => [s.id, s])), [snaps]);
  const latestId = useMemo(() => (snaps ?? []).reduce<Snapshot | null>((m, s) => (!m || s.at > m.at ? s : m), null)?.id, [snaps]);

  if (!log || !snaps) return <div className="loading">Loading…</div>;
  const days = new Map<string, LogEntry[]>();
  for (const e of log) days.set(e.day, [...(days.get(e.day) ?? []), e]);

  const open = async (entry: LogEntry) => {
    const snap = entry.snapshotId ? snapById.get(entry.snapshotId) : undefined;
    if (!snap) return;
    setView({ snap, entry, text: docText((await snapshotDoc(snap)) as never) });
  };
  const restore = async (snap: Snapshot) => {
    if (!confirm(`Restore the story to how it was on ${new Date(snap.at).toLocaleString()}?\n\nThe current text is saved in History first, so you can undo this.`)) return;
    await runExclusive(() => restoreSnapshot(book, snap));
    setView(null);
  };

  return (
    <div className="history-wrap">
      <div className="list-head">
        <span className="muted small">Every editing session of the story is saved (a session ends after 90 s without typing, or when you leave the app). Versions are kept for the last {KEEP_DAYS} days you wrote on; older days keep only their summary.</span>
      </div>
      {log.length === 0 && <p className="muted pad center">No history yet. Open the Story tab and start writing.</p>}
      <div className="history">
        {[...days].map(([day, entries]) => {
          const add = entries.reduce((s, e) => s + e.added, 0), rem = entries.reduce((s, e) => s + e.removed, 0);
          return (
            <section key={day} className="h-day">
              <h4>{new Date(day + 'T12:00').toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                <span className="muted small"> · <span className="plus">+{add.toLocaleString()}</span> <span className="minus">−{rem.toLocaleString()}</span></span></h4>
              <ul>
                {entries.map((e) => {
                  const snap = e.snapshotId ? snapById.get(e.snapshotId) : undefined;
                  return (
                    <li key={e.id} className={'h-entry kind-' + e.kind}>
                      <span className="h-time">{e.collapsed ? `${e.sessions} sessions` : new Date(e.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                      <div className="h-main">
                        <div>
                          <b>{e.collapsed ? 'Day summary' : KIND[e.kind]}</b>
                          {e.kind !== 'baseline' && <> · <span className="plus">+{e.added.toLocaleString()}</span> <span className="minus">−{e.removed.toLocaleString()}</span></>}
                          <span className="muted small"> · {e.words.toLocaleString()} words</span>
                          {snap?.id === latestId && <span className="tag-now">current</span>}
                        </div>
                        {e.note && <div className="muted small" dir="auto">{e.note}</div>}
                        {e.sections.length > 0 && <div className="h-secs" dir="auto">{e.sections.join(' · ')}</div>}
                        {e.kind === 'session' && !e.sections.length && e.removed > 0 && <div className="h-secs">Deletions</div>}
                      </div>
                      {snap && <button className="btn ghost sm" onClick={() => open(e)}>View</button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      {view && (
        <Modal title={`Version of ${new Date(view.snap.at).toLocaleString()}`} onClose={() => setView(null)} wide
          footer={<><span className="muted small grow">{view.snap.words.toLocaleString()} words</span><button className="btn ghost" onClick={() => setView(null)}>Close</button>
            {view.snap.id !== latestId && <button className="btn primary" onClick={() => restore(view.snap)}>Restore this version</button>}</>}>
          <pre className="snap-text" dir={book.dir}>{view.text || '(empty)'}</pre>
        </Modal>
      )}
    </div>
  );
}
