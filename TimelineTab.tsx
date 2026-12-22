import { Select } from './Select';
import { Resizable } from './Resizable';
import { Fragment, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, touchBook, uid, type Book, type SDate, type TimelineEvent } from './db';
import { absDay, formatDate, humanGap } from './calendar';
import { useOutline } from './hooks';
import { sectionLabel, type Section } from './outline';
import { COLORS } from './CharactersTab';
import { DateInput, Field, Modal } from './ui';

interface Item {
  key: string;
  abs: number;
  date: SDate;
  title: string;
  color: string;
  event?: TimelineEvent;
  section?: Section;
}

export function TimelineTab({ book, onJump }: { book: Book; onJump: (sid: string) => void }) {
  const events = useLiveQuery(() => db.events.where('bookId').equals(book.id).toArray(), [book.id]);
  const outline = useOutline(book);
  const [editing, setEditing] = useState<TimelineEvent | null>(null);

  const items = useMemo<Item[]>(() => {
    if (!events || !outline) return [];
    const list: Item[] = events.map((e) => ({ key: e.id, abs: absDay(book.calendar, e.date), date: e.date, title: e.title, color: e.color, event: e }));
    outline.forEach((s) => {
      const t = book.sectionTimes[s.sid];
      if (t) list.push({ key: 's:' + s.sid, abs: absDay(book.calendar, t), date: t, title: sectionLabel(s), color: 'var(--ink-2)', section: s });
    });
    return list.sort((a, b) => a.abs - b.abs
      || (a.event ? 0 : 1) - (b.event ? 0 : 1)
      || (a.event && b.event ? a.event.order - b.event.order : (a.section?.pos ?? 0) - (b.section?.pos ?? 0)));
  }, [events, outline, book.calendar, book.sectionTimes]);

  const gaps = items.slice(1).map((it, i) => it.abs - items[i].abs);
  const positive = gaps.filter((g) => g > 0).sort((a, b) => a - b);
  const median = positive.length ? positive[Math.floor(positive.length / 2)] : 0;

  const newEvent = (): TimelineEvent => {
    const last = items.at(-1)?.date;
    return { id: uid(), bookId: book.id, title: '', description: '', date: last ? { ...last } : { y: book.calendar.type === 'gregorian' ? new Date().getFullYear() : 1 }, linkedSid: null, color: COLORS[3], order: Date.now(), updatedAt: Date.now() };
  };

  const move = async (i: number, dir: -1 | 1) => {
    const a = items[i], b = items[i + dir];
    if (!a?.event || !b?.event || a.abs !== b.abs) return;
    await db.transaction('rw', db.events, async () => {
      await db.events.update(a.event!.id, { order: b.event!.order });
      await db.events.update(b.event!.id, { order: a.event!.order });
    });
    touchBook(book.id);
  };

  if (!events || !outline) return <div className="loading">Loading…</div>;

  return (
    <div className="timeline-wrap">
      <div className="list-head">
        <span className="muted small">Events and timed chapters, spaced by the time between them. Gaps over {book.gapFactor}× the usual gap are dashed.</span>
        <button className="btn primary" onClick={() => setEditing(newEvent())}>+ Event</button>
      </div>
      {items.length === 0 ? (
        <p className="muted pad center">No dated events yet. Add an event, or set a time on a chapter in the Story tab.</p>
      ) : (
        <div className="timeline">
          {items.map((it, i) => {
            const gap = i > 0 ? it.abs - items[i - 1].abs : 0;
            const dashed = i > 0 && median > 0 && gap > book.gapFactor * median;
            const h = i === 0 ? 0 : gap === 0 ? 10 : Math.round(26 + Math.min(150, 20 * Math.log2(1 + gap)));
            const sameDayPrev = i > 0 && items[i - 1].abs === it.abs && items[i - 1].event && it.event;
            const sameDayNext = items[i + 1] && items[i + 1].abs === it.abs && items[i + 1].event && it.event;
            return (
              <Fragment key={it.key}>
                {i > 0 && (
                  <div className={'tl-gap' + (dashed ? ' dashed' : '')} style={{ height: h }}>
                    {gap > 0 && <span className="tl-gap-label">{dashed ? '⋯ ' : '+'}{humanGap(book.calendar, gap)}{dashed ? ' pass' : ''}</span>}
                  </div>
                )}
                <div className={'tl-item' + (it.section ? ' is-section' : '')}>
                  <span className="tl-dot" style={{ background: it.color }} />
                  <div className="tl-card" role="button" tabIndex={0}
                    onClick={() => (it.event ? setEditing(it.event) : it.section && onJump(it.section.sid))}>
                    <div className="tl-date">{formatDate(book.calendar, it.date)}{it.section && <span className="tl-kind">story</span>}</div>
                    <div className="tl-title" dir="auto">{it.title || 'Untitled event'}</div>
                    {it.event?.description && <div className="tl-desc" dir="auto">{it.event.description}</div>}
                    {it.event?.linkedSid && (() => {
                      const s = outline.find((x) => x.sid === it.event!.linkedSid);
                      return <button className="dir-chip" onClick={(e) => { e.stopPropagation(); if (s) onJump(s.sid); }}>{s ? '↳ ' + sectionLabel(s) : '⚠ Missing section'}</button>;
                    })()}
                  </div>
                  {(sameDayPrev || sameDayNext) && (
                    <div className="tl-order">
                      <button className="icon-btn sm" disabled={!sameDayPrev} onClick={() => move(i, -1)} aria-label="Earlier">▲</button>
                      <button className="icon-btn sm" disabled={!sameDayNext} onClick={() => move(i, 1)} aria-label="Later">▼</button>
                    </div>
                  )}
                </div>
              </Fragment>
            );
          })}
        </div>
      )}
      {editing && <EventModal book={book} ev={editing} outline={outline} isNew={!events.some((e) => e.id === editing.id)} onClose={() => setEditing(null)} />}
    </div>
  );
}

function EventModal({ book, ev, outline, isNew, onClose }: { book: Book; ev: TimelineEvent; outline: Section[]; isNew: boolean; onClose: () => void }) {
  const [d, setD] = useState(ev);
  const [date, setDate] = useState<SDate | null>(ev.date);
  const save = async () => {
    if (!date) return;
    await db.events.put({ ...d, date, updatedAt: Date.now() });
    touchBook(book.id);
    onClose();
  };
  const del = async () => {
    if (!confirm('Delete this event?')) return;
    await db.events.delete(ev.id);
    touchBook(book.id);
    onClose();
  };
  return (
    <Modal title={isNew ? 'New event' : 'Edit event'} onClose={onClose}
      footer={<>{!isNew && <button className="btn ghost danger" onClick={del}>Delete</button>}<span className="grow" />
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!date} onClick={save}>Save</button></>}>
      <Field label="Title"><input dir="auto" autoFocus value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} /></Field>
      <div className="field"><span className="field-label">Date</span><DateInput cal={book.calendar} value={ev.date} onChange={setDate} /></div>
      <Field label="Description"><Resizable id="event.description"><textarea dir="auto" rows={4} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} /></Resizable></Field>
      <Field label="Connected section (optional)">
        <Select label="Connected section" value={d.linkedSid ?? ''} onChange={(v) => setD({ ...d, linkedSid: v || null })}
          options={[{ value: '', label: '— None —' }, ...outline.map((s) => ({ value: s.sid, label: sectionLabel(s), depth: s.depth }))]} />
      </Field>
      <div className="color-row">
        {COLORS.map((col) => <button key={col} className={'swatch' + (d.color === col ? ' on' : '')} style={{ background: col }} onClick={() => setD({ ...d, color: col })} aria-label={`Color ${col}`} />)}
      </div>
    </Modal>
  );
}
