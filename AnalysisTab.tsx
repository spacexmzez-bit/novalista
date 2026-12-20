import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, storyDocId, type Book } from './db';
import { docFromJSON } from './extensions';
import { analyse, fmtMinutes, readingMinutes } from './analysis';
import { Avatar } from './CharacterCard';

export function AnalysisTab({ book }: { book: Book }) {
  const row = useLiveQuery(() => db.docs.get(storyDocId(book.id)), [book.id]);
  const chars = useLiveQuery(() => db.characters.where('bookId').equals(book.id).toArray(), [book.id]);
  const log = useLiveQuery(() => db.log.where('bookId').equals(book.id).toArray(), [book.id]);
  const a = useMemo(() => {
    if (row === undefined || !chars) return null;
    const doc = docFromJSON(row?.content) ?? docFromJSON({ type: 'doc', content: [{ type: 'paragraph' }] })!;
    return analyse(doc, book, chars);
  }, [row, chars, book]);

  const days = useMemo(() => {
    const m = new Map<string, { added: number; removed: number }>();
    for (const e of log ?? []) {
      if (e.kind === 'baseline') continue;
      const d = m.get(e.day) ?? { added: 0, removed: 0 };
      d.added += e.added; d.removed += e.removed;
      m.set(e.day, d);
    }
    return [...m].sort((x, y) => x[0].localeCompare(y[0])).slice(-30);
  }, [log]);

  if (!a || !chars) return <div className="loading">Loading…</div>;
  const t = a.total;
  const lang = book.language;
  const card = (label: string, value: string | number, sub?: string) => (
    <div className="stat"><span className="stat-v">{typeof value === 'number' ? value.toLocaleString() : value}</span><span className="stat-l">{label}</span>{sub && <span className="stat-s">{sub}</span>}</div>
  );
  const pct = (x: number, y: number) => (y ? `${Math.round((x / y) * 100)}%` : '—');
  const maxDay = Math.max(1, ...days.map(([, d]) => Math.max(d.added, d.removed)));
  const maxSec = Math.max(1, ...a.sections.map((s) => s.stats.words));
  const charById = new Map(chars.map((c) => [c.id, c]));

  return (
    <div className="analysis">
      <section>
        <h3>Overview</h3>
        <div className="stats">
          {card('Words', t.words)}
          {card('Characters', t.chars, `${t.charsNoSpaces.toLocaleString()} without spaces`)}
          {card('Letters', t.letters)}
          {card('Sentences', t.sentences)}
          {card('Paragraphs', t.paragraphs)}
          {card('Headings', a.headings)}
          {card('Reading time', fmtMinutes(readingMinutes(t.words, lang)))}
          {card('Dialogue', pct(t.dialogueWords, t.words), `${t.dialogueWords.toLocaleString()} words in Quotation`)}
          {card('Unique words', t.uniqueWords, `${pct(t.uniqueWords, t.words)} of all words`)}
          {card('Words / sentence', t.sentences ? (t.words / t.sentences).toFixed(1) : '—', `longest ${t.longestSentence}`)}
          {card('Sentences / paragraph', t.paragraphs ? (t.sentences / t.paragraphs).toFixed(1) : '—')}
          {card('Longest paragraph', t.longestParagraph, 'words')}
        </div>
        <p className="muted small">Sentences are counted at . ! ? ؟ … — abbreviations like “Dr.” may add extra sentences. Dialogue counts text in Quotation style.</p>
      </section>

      {a.sections.length > 0 && (
        <section>
          <h3>By part / chapter</h3>
          <div className="table-wrap">
            <table className="sec-table">
              <thead><tr><th>Section</th><th>Words</th><th></th><th>Paragraphs</th><th>Dialogue</th><th>Reading</th></tr></thead>
              <tbody>
                {a.sections.map((s) => (
                  <tr key={s.sid}>
                    <td style={{ paddingInlineStart: 8 + s.depth * 14 }} dir="auto">{s.label}</td>
                    <td className="num">{s.stats.words.toLocaleString()}</td>
                    <td className="barcell"><span className="bar" style={{ width: `${(s.stats.words / maxSec) * 100}%` }} /></td>
                    <td className="num">{s.stats.paragraphs}</td>
                    <td className="num">{pct(s.stats.dialogueWords, s.stats.words)}</td>
                    <td className="num">{fmtMinutes(readingMinutes(s.stats.words, lang))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {a.mentions.length > 0 && (
        <section>
          <h3>Character mentions</h3>
          <ul className="mentions">
            {a.mentions.map((m) => {
              const c = charById.get(m.id)!;
              return (
                <li key={m.id}>
                  <Avatar c={c} size={26} />
                  <span className="grow"><bdi>{c.name || 'Unnamed'}</bdi></span>
                  <span className="num">{m.count.toLocaleString()}×</span>
                  <span className="muted small">in {m.sections} section{m.sections === 1 ? '' : 's'}</span>
                </li>
              );
            })}
          </ul>
          <p className="muted small">Counts every name and alternative name, including occurrences you unlinked.</p>
        </section>
      )}

      {days.length > 0 && (
        <section>
          <h3>Writing per day</h3>
          <div className="day-chart" role="img" aria-label="Words added and removed per day">
            {days.map(([d, v]) => (
              <div key={d} className="day-col" title={`${d}: +${v.added} −${v.removed}`}>
                <div className="day-bars">
                  <span className="b-add" style={{ height: `${(v.added / maxDay) * 100}%` }} />
                  <span className="b-rem" style={{ height: `${(v.removed / maxDay) * 100}%` }} />
                </div>
                <span className="day-l">{d.slice(5)}</span>
              </div>
            ))}
          </div>
          <p className="muted small"><span className="plus">■ added</span> · <span className="minus">■ removed</span> — from the History log (last 30 days you wrote on).</p>
        </section>
      )}

      {a.topWords.length > 0 && (
        <section>
          <h3>Most used words</h3>
          <div className="top-words" dir={book.dir}>
            {a.topWords.map(([w, n]) => <span key={w} className="tw"><span dir="auto">{w}</span> <b>{n}</b></span>)}
          </div>
          <p className="muted small">Common short words (the, and, في, من…) are left out.</p>
        </section>
      )}
    </div>
  );
}
