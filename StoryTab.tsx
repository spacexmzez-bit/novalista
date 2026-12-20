import { useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { getMarkRange } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, directionDocId, storyDocId, type Book, type SDate } from './db';
import { baseExtensions, buildMatcher, CharacterDetect, charDetectKey, type Matcher } from './extensions';
import { enclosing, getOutline, sectionLabel, timeAt, totalWords, type Section, type TimeSource } from './outline';
import { formatDate } from './calendar';
import { Toolbar } from './Toolbar';
import { CharacterPopover } from './CharacterCard';
import { DateInput, I, Modal, useDebounced } from './ui';
import { hasHistory, recordSnapshot, registerEditor, registerReloader, SESSION_IDLE_MS } from './history';

export interface Jump { sid: string; nonce: number }

export function StoryTab(props: { book: Book; jump: Jump | null; onOpenCharacter: (id: string) => void; onOpenDirection: (sid: string) => void }) {
  const [initial, setInitial] = useState<unknown | undefined>(undefined);
  useEffect(() => {
    let live = true;
    db.docs.get(storyDocId(props.book.id)).then((r) => live && setInitial(r?.content ?? null));
    return () => { live = false; };
  }, [props.book.id]);
  if (initial === undefined) return <div className="loading">Loading…</div>;
  return <StoryEditor {...props} initial={initial} />;
}

type TimeTarget = { kind: 'range'; from: number; to: number; label: string; existing: SDate | null } | { kind: 'section'; sid: string; label: string };

function parseTime(s: unknown): SDate | null {
  if (typeof s !== 'string') return null;
  try { const v = JSON.parse(s); return v && Number.isFinite(v.y) ? v : null; } catch { return null; }
}

function StoryEditor({ book, initial, jump, onOpenCharacter, onOpenDirection }: { book: Book; initial: unknown; jump: Jump | null; onOpenCharacter: (id: string) => void; onOpenDirection: (sid: string) => void }) {
  const chars = useLiveQuery(() => db.characters.where('bookId').equals(book.id).toArray(), [book.id]) ?? [];
  const dirDoc = useLiveQuery(() => db.docs.get(directionDocId(book.id)), [book.id]);
  const matcherRef = useRef<Matcher | null>(null);
  const [popup, setPopup] = useState<{ id: string; from: number; to: number; rect: DOMRect; linked: boolean } | null>(null);
  const [outline, setOutline] = useState<Section[]>([]);
  const [words, setWords] = useState(0);
  const [cursor, setCursor] = useState<{ pos: number; tag: SDate | null; hasSel: boolean }>({ pos: 0, tag: null, hasSel: false });
  const [drawer, setDrawer] = useState(false);
  const [timeModal, setTimeModal] = useState<{ targets: TimeTarget[] } | null>(null);
  const bookRef = useRef(book);
  bookRef.current = book;

  const save = useDebounced<PMNode>((doc) => {
    const now = Date.now();
    db.docs.put({ id: storyDocId(book.id), bookId: book.id, content: doc.toJSON(), updatedAt: now });
    db.books.update(book.id, { updatedAt: now });
  }, 600);

  /* ---- editing sessions for History: a session ends after 90 s without edits, or when the app is hidden/closed ---- */
  const dirty = useRef(false);
  const idle = useRef<number | null>(null);
  const lastDoc = useRef<PMNode | null>(null);
  const endSession = useRef(async (forceSave = false) => {});
  endSession.current = async (forceSave = false) => {
    if (idle.current) { clearTimeout(idle.current); idle.current = null; }
    const doc = lastDoc.current;
    const wasDirty = dirty.current;
    dirty.current = false;
    if (!doc || (!wasDirty && !forceSave)) return;
    save.cancel();
    const json = doc.toJSON();
    const now = Date.now();
    await db.docs.put({ id: storyDocId(book.id), bookId: book.id, content: json, updatedAt: now });
    if (wasDirty) await recordSnapshot(bookRef.current, json, 'session');
  };
  const markDirty = (doc: PMNode) => {
    lastDoc.current = doc;
    dirty.current = true;
    if (idle.current) clearTimeout(idle.current);
    idle.current = window.setTimeout(() => endSession.current(), SESSION_IDLE_MS);
  };
  const recalc = useDebounced<PMNode>((doc) => {
    setOutline(getOutline(doc, bookRef.current));
    setWords(totalWords(doc));
  }, 250);

  const readCursor = (ed: Editor) => {
    const { from, empty, $from } = ed.state.selection;
    const mark = $from.marks().find((m) => m.type.name === 'timeTag') ??
      (!empty ? ed.state.doc.resolve(Math.min(from + 1, ed.state.doc.content.size)).marks().find((m) => m.type.name === 'timeTag') : undefined);
    setCursor({ pos: from, tag: mark ? parseTime(mark.attrs.time) : null, hasSel: !empty });
  };

  const editor = useEditor({
    extensions: [
      ...baseExtensions(),
      CharacterDetect.configure({
        getMatcher: () => matcherRef.current,
        onCharClick: (id, from, to, rect) => setPopup({ id, from, to, rect, linked: true }),
      }),
    ],
    content: (initial as object) ?? '',
    editorProps: { attributes: { class: 'prose story', dir: book.dir, lang: book.language, spellcheck: 'true' } },
    onCreate: ({ editor: ed }) => { setOutline(getOutline(ed.state.doc, bookRef.current)); setWords(totalWords(ed.state.doc)); },
    onUpdate: ({ editor: ed }) => { save(ed.state.doc); recalc(ed.state.doc); readCursor(ed); markDirty(ed.state.doc); },
    onSelectionUpdate: ({ editor: ed }) => readCursor(ed),
  }, [book.id]);

  useEffect(() => {
    if (!editor) return;
    lastDoc.current = editor.state.doc;
    hasHistory(book.id).then((h) => { if (!h && !editor.isDestroyed) recordSnapshot(bookRef.current, editor.state.doc.toJSON(), 'baseline', 'History started', true); });
    const unFlush = registerEditor(book.id, () => endSession.current(true));
    const unReload = registerReloader(book.id, async () => {
      const r = await db.docs.get(storyDocId(book.id));
      if (editor.isDestroyed) return;
      save.cancel();
      dirty.current = false;
      editor.commands.setContent((r?.content as object) ?? '', { emitUpdate: false });
      lastDoc.current = editor.state.doc;
      setOutline(getOutline(editor.state.doc, bookRef.current));
      setWords(totalWords(editor.state.doc));
    });
    const onHide = () => { if (document.visibilityState === 'hidden') endSession.current(); };
    const onPageHide = () => endSession.current();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      unFlush(); unReload();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      endSession.current();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, book.id]);

  // language / direction changes
  useEffect(() => {
    editor?.setOptions({ editorProps: { attributes: { class: 'prose story', dir: book.dir, lang: book.language, spellcheck: 'true' } } });
  }, [editor, book.dir, book.language]);

  // rebuild the name matcher when characters or language change
  const sig = useMemo(() => JSON.stringify(chars.map((c) => [c.id, c.name, c.aliases, c.linksEnabled])) + book.language, [chars, book.language]);
  useEffect(() => {
    matcherRef.current = buildMatcher(chars, book.language);
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(charDetectKey, 'refresh'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, editor]);

  // heading roles changed in settings
  const rolesSig = JSON.stringify(book.roles) + book.bodyLevel;
  useEffect(() => { if (editor) setOutline(getOutline(editor.state.doc, bookRef.current)); }, [editor, rolesSig]);

  const scrollToSection = (sid: string) => {
    if (!editor) return;
    let target = -1;
    editor.state.doc.forEach((n, pos) => { if (target < 0 && n.type.name === 'heading' && n.attrs.sid === sid) target = pos; });
    if (target < 0) return;
    editor.chain().focus().setTextSelection(target + 1).run();
    const dom = editor.view.nodeDOM(target) as HTMLElement | null;
    dom?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    setDrawer(false);
  };

  useEffect(() => {
    if (jump && editor) { const t = setTimeout(() => scrollToSection(jump.sid), 50); return () => clearTimeout(t); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.nonce, editor]);

  const linkCounts = useMemo(() => {
    const m = new Map<string, number>();
    const walk = (n: any) => {
      if (!n || typeof n !== 'object') return;
      if (n.type === 'paragraph' && n.attrs?.linkSid) m.set(n.attrs.linkSid, (m.get(n.attrs.linkSid) ?? 0) + 1);
      (n.content ?? []).forEach(walk);
    };
    walk(dirDoc?.content);
    return m;
  }, [dirDoc]);

  const now = timeAt(outline, book, cursor.pos, cursor.tag);
  const encl = enclosing(outline, cursor.pos);
  const sourceLabel: Record<TimeSource, string> = { tag: 'time tag', scene: 'scene', chapter: 'chapter', part: 'part' };

  const openTimeModal = (onlySid?: string) => {
    if (!editor) return;
    const targets: TimeTarget[] = [];
    if (onlySid) {
      const s = outline.find((x) => x.sid === onlySid);
      if (s) targets.push({ kind: 'section', sid: s.sid, label: sectionLabel(s) });
    } else {
      const { from, to, empty, $from } = editor.state.selection;
      const tagType = editor.schema.marks.timeTag;
      const tagRange = getMarkRange($from, tagType) ?? (!empty ? getMarkRange(editor.state.doc.resolve(from + 1), tagType) : undefined);
      if (tagRange) {
        const existing = parseTime(editor.state.doc.resolve(tagRange.from + 1).marks().find((m) => m.type === tagType)?.attrs.time);
        targets.push({ kind: 'range', from: tagRange.from, to: tagRange.to, label: 'This time tag', existing });
      }
      if (!empty) targets.push({ kind: 'range', from, to, label: 'Selected text', existing: null });
      if ($from.parent.isTextblock && $from.parent.content.size > 0) targets.push({ kind: 'range', from: $from.start(), to: $from.end(), label: 'Whole paragraph', existing: null });
      for (const role of ['scene', 'chapter', 'part'] as const) {
        const s = encl[role];
        if (s) targets.push({ kind: 'section', sid: s.sid, label: sectionLabel(s) });
      }
    }
    if (!targets.length) { alert('Place the cursor inside a part or chapter (or select text) to set a time.'); return; }
    setTimeModal({ targets });
  };

  const unlinkWord = () => {
    if (!editor || !popup) return;
    editor.chain().focus().setTextSelection({ from: popup.from, to: popup.to }).setMark('nolink').setTextSelection(popup.to).run();
    setPopup(null);
  };

  if (!editor) return null;
  const popChar = popup ? chars.find((c) => c.id === popup.id) : undefined;

  return (
    <div className="story-layout">
      <aside className={'sorter' + (drawer ? ' open' : '')}>
        <div className="sorter-head">
          <span>Book sorter</span>
          <span className="muted small">{words.toLocaleString()} words</span>
        </div>
        {outline.length === 0 ? (
          <p className="muted small pad">Use headings to split the story. Current mapping: {[1, 2, 3, 4, 5, 6].filter((l) => book.roles[l as 1] !== 'none' && l !== book.bodyLevel).map((l) => `H${l} = ${book.roles[l as 1]}`).join(', ') || 'none (set it in Settings)'}.</p>
        ) : (
          <ul className="outline">
            {outline.map((s) => {
              const t = book.sectionTimes[s.sid];
              const active = encl[s.role]?.sid === s.sid;
              const lc = linkCounts.get(s.sid) ?? 0;
              return (
                <li key={s.sid} className={`ol-item role-${s.role}${active ? ' active' : ''}`} style={{ paddingInlineStart: 10 + s.depth * 14 }}>
                  <button className="ol-main" onClick={() => scrollToSection(s.sid)}>
                    <span className="ol-kind">{s.role} {s.index}</span>
                    <span className="ol-title" dir={book.dir}>{s.title || 'Untitled'}</span>
                    <span className="ol-meta">{s.words.toLocaleString()} w{t ? ` · ${formatDate(book.calendar, t)}` : ''}</span>
                  </button>
                  <div className="ol-actions">
                    {lc > 0 && <button className="badge" title={`${lc} direction note(s)`} onClick={() => onOpenDirection(s.sid)}>{lc}</button>}
                    <button className="icon-btn sm" title="Set time" onClick={() => openTimeModal(s.sid)}>{I.clock}</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </aside>
      {drawer && <div className="drawer-back" onClick={() => setDrawer(false)} />}

      <div className="story-main">
        <div className="story-head">
          <Toolbar editor={editor} book={book}>
            <button className="tb" title="Set time" onMouseDown={(e) => e.preventDefault()} onClick={() => openTimeModal()}>{I.clock}</button>
            <button className="tb" title="Restore name links in the selection" disabled={!cursor.hasSel} onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().unsetMark('nolink').run()}>{I.link}</button>
          </Toolbar>
          <div className="statusbar">
            <button className="icon-btn sorter-toggle" onClick={() => setDrawer(true)} aria-label="Book sorter">{I.menu}</button>
            <button className={'time-chip' + (now ? '' : ' empty')} onClick={() => openTimeModal()} title="Time at cursor">
              {I.clock}
              {now ? <><b>{formatDate(book.calendar, now.time)}</b><span className="muted">· {sourceLabel[now.source]}</span></> : <span>No time set</span>}
            </button>
            <span className="where muted small" dir="auto">{[encl.part, encl.chapter, encl.scene].filter(Boolean).map((s) => `${s!.role} ${s!.index}`).join(' › ')}</span>
          </div>
        </div>
        <div className="page-scroll">
          <div className={`page body-h${book.bodyLevel}`} dir={book.dir} lang={book.language}>
            <EditorContent editor={editor} />
          </div>
        </div>
      </div>

      {popup && popChar && (
        <CharacterPopover c={popChar} all={chars} rect={popup.rect} dir={book.dir}
          onClose={() => setPopup(null)}
          onUnlink={popup.linked ? unlinkWord : undefined}
          onOpen={() => { setPopup(null); onOpenCharacter(popChar.id); }}
          onSelect={(id) => setPopup({ ...popup, id, linked: false })} />
      )}

      {timeModal && <TimeModal book={book} targets={timeModal.targets} onClose={() => setTimeModal(null)}
        onApply={(t, date) => {
          if (t.kind === 'range') {
            const ch = editor.chain().focus().setTextSelection({ from: t.from, to: t.to });
            (date ? ch.setMark('timeTag', { time: JSON.stringify(date) }) : ch.unsetMark('timeTag')).setTextSelection(t.to).run();
          } else {
            const st = { ...book.sectionTimes };
            if (date) st[t.sid] = date; else delete st[t.sid];
            db.books.update(book.id, { sectionTimes: st, updatedAt: Date.now() });
          }
          setTimeModal(null);
        }} />}
    </div>
  );
}

function TimeModal({ book, targets, onClose, onApply }: { book: Book; targets: TimeTarget[]; onClose: () => void; onApply: (t: TimeTarget, d: SDate | null) => void }) {
  const [idx, setIdx] = useState(0);
  const t = targets[idx];
  const existing = t.kind === 'section' ? book.sectionTimes[t.sid] ?? null : t.existing;
  const [date, setDate] = useState<SDate | null>(existing);
  return (
    <Modal title="Story time" onClose={onClose}
      footer={<>
        {existing && <button className="btn ghost danger" onClick={() => onApply(t, null)}>Remove time</button>}
        <span className="grow" />
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!date} onClick={() => onApply(t, date)}>Save</button>
      </>}>
      {targets.length > 1 && (
        <div className="choice-list">
          <span className="field-label">Apply to</span>
          {targets.map((x, i) => (
            <label key={i} className="choice">
              <input type="radio" checked={i === idx} onChange={() => { setIdx(i); setDate(x.kind === 'section' ? book.sectionTimes[x.sid] ?? null : x.existing); }} />
              <span dir="auto">{x.label}</span>
              {x.kind === 'section' && book.sectionTimes[x.sid] && <span className="muted small">{formatDate(book.calendar, book.sectionTimes[x.sid])}</span>}
            </label>
          ))}
        </div>
      )}
      <DateInput key={idx} cal={book.calendar} value={existing} onChange={setDate} />
      <p className="muted small">Day and month are optional. {book.calendar.type === 'custom' ? 'Custom calendar — edit months in Settings.' : ''}</p>
    </Modal>
  );
}
