import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { getMarkRange } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, directionDocId, storyDocId, type Book, type SDate } from './db';
import { AutoQuote, baseExtensions, buildMatcher, CharacterDetect, charDetectKey, type Matcher } from './extensions';
import { blocksOf, enclosing, outlineOf, sectionLabel, timeAt, totalWords, type J, type Section, type TimeSource } from './outline';
import { ensureSids, pageAt, pagesOf, type Page } from './sections';
import { QuickCharacter, selectedName } from './QuickCharacter';
import { Select } from './Select';
import { formatDate } from './calendar';
import { Toolbar } from './Toolbar';
import { CharacterPopover } from './CharacterCard';
import { DateInput, I, Modal, useDebounced } from './ui';
import { hasHistory, recordSnapshot, registerEditor, registerReloader, SESSION_IDLE_MS } from './history';

export interface Jump { sid: string; nonce: number }

type StoryProps = { book: Book; jump: Jump | null; onOpenCharacter: (id: string) => void; onOpenDirection: (sid: string) => void; onFind: (text: string) => void };

export function StoryTab(props: StoryProps) {
  const [initial, setInitial] = useState<J[] | null>(null);
  useEffect(() => {
    let live = true;
    db.docs.get(storyDocId(props.book.id)).then((r) => live && setInitial(blocksOf(r?.content)));
    return () => { live = false; };
  }, [props.book.id]);
  if (!initial) return <div className="loading">Loading…</div>;
  return <StoryEditor {...props} initial={initial} />;
}

const PAGE_KEY = 'sb.section.';
const AUTOQ_KEY = 'sb.autoQuote';
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

// Stored form of an editor block. Unchanged paragraphs keep the same object, which lets word counts and history skip them.
const jsonCache = new WeakMap<PMNode, J>();
const blockJSON = (n: PMNode): J => { let j = jsonCache.get(n); if (!j) { j = n.toJSON() as J; jsonCache.set(n, j); } return j; };
const EMPTY: J = { type: 'paragraph' };

/** The text of the whole story in memory. The editor holds only blocks[start] … blocks[start + count - 1]. */
interface Whole { blocks: J[]; start: number; count: number; sids: Set<string> }

type TimeTarget = { kind: 'range'; from: number; to: number; label: string; existing: SDate | null } | { kind: 'section'; sid: string; label: string };

function parseTime(s: unknown): SDate | null {
  if (typeof s !== 'string') return null;
  try { const v = JSON.parse(s); return v && Number.isFinite(v.y) ? v : null; } catch { return null; }
}

function StoryEditor({ book, initial, jump, onOpenCharacter, onOpenDirection, onFind }: StoryProps & { initial: J[] }) {
  const chars = useLiveQuery(() => db.characters.where('bookId').equals(book.id).toArray(), [book.id]) ?? [];
  const dirDoc = useLiveQuery(() => db.docs.get(directionDocId(book.id)), [book.id]);
  const matcherRef = useRef<Matcher | null>(null);
  const [popup, setPopup] = useState<{ id: string; from: number; to: number; rect: DOMRect; linked: boolean } | null>(null);
  const [autoQ, setAutoQ] = useState(() => store.get(AUTOQ_KEY) === '1');
  const autoQRef = useRef(autoQ);
  autoQRef.current = autoQ;
  const [quick, setQuick] = useState<{ name: string } | null>(null);
  const [selBox, setSelBox] = useState<{ name: string; left: number; top: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const [cursor, setCursor] = useState<{ pos: number; tag: SDate | null; hasSel: boolean }>({ pos: 0, tag: null, hasSel: false });
  const [drawer, setDrawer] = useState(false);
  const [timeModal, setTimeModal] = useState<{ targets: TimeTarget[] } | null>(null);
  const bookRef = useRef(book);
  bookRef.current = book;

  /* ---- the whole story lives in memory; only one section is in the editor ---- */
  const whole = useRef<Whole | null>(null);
  if (!whole.current) {
    const blocks = ensureSids(initial);
    const pages = pagesOf(blocks, outlineOf(blocks, book), book);
    const p = pages.find((x) => x.key === store.get(PAGE_KEY + book.id)) ?? pages[0];
    whole.current = { blocks, start: p.start, count: p.end - p.start, sids: new Set() };
  }
  const W = whole.current;
  const pageDoc = () => { const c = W.blocks.slice(W.start, W.start + W.count); return { type: 'doc', content: c.length ? c : [EMPTY] }; };
  const refreshSids = () => {
    const set = new Set<string>();
    W.blocks.forEach((b, i) => { if (b.type === 'heading' && (i < W.start || i >= W.start + W.count) && b.attrs?.sid) set.add(b.attrs.sid); });
    W.sids = set;
  };
  useMemo(refreshSids, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [outline, setOutline] = useState<Section[]>(() => outlineOf(W.blocks, book));
  const [pages, setPages] = useState<Page[]>(() => pagesOf(W.blocks, outline, book));
  const [words, setWords] = useState(() => totalWords(W.blocks));

  const pending = useRef<PMNode | null>(null);
  /** Puts the open section's current text back into the whole story. */
  const merge = () => {
    const doc = pending.current;
    if (!doc) return;
    pending.current = null;
    const sec: J[] = [];
    doc.forEach((n) => sec.push(blockJSON(n)));
    W.blocks = [...W.blocks.slice(0, W.start), ...sec, ...W.blocks.slice(W.start + W.count)];
    W.count = sec.length;
  };
  const measure = () => {
    const o = outlineOf(W.blocks, bookRef.current);
    setOutline(o);
    setPages(pagesOf(W.blocks, o, bookRef.current));
    setWords(totalWords(W.blocks));
    return o;
  };
  const writeAll = async () => {
    const now = Date.now();
    await db.docs.put({ id: storyDocId(book.id), bookId: book.id, content: { type: 'doc', content: W.blocks }, updatedAt: now });
    return now;
  };
  // writing the whole book costs more the longer it is, so long books are written a little less often
  const save = useDebounced<void>(async () => { merge(); const now = await writeAll(); db.books.update(book.id, { updatedAt: now }); }, initial.length > 3000 ? 1500 : 600);

  /* ---- editing sessions for History: a session ends after 90 s without edits, or when the app is hidden/closed ---- */
  const dirty = useRef(false);
  const idle = useRef<number | null>(null);
  const endSession = useRef(async (_forceSave = false) => {});
  endSession.current = async (forceSave = false) => {
    if (idle.current) { clearTimeout(idle.current); idle.current = null; }
    const wasDirty = dirty.current;
    dirty.current = false;
    if (!wasDirty && !forceSave) return;
    save.cancel();
    merge();
    if (!wasDirty) return; // everything typed is already stored
    await writeAll();
    await recordSnapshot(bookRef.current, { type: 'doc', content: W.blocks }, 'session');
  };
  const markDirty = () => {
    dirty.current = true;
    if (idle.current) clearTimeout(idle.current);
    idle.current = window.setTimeout(() => endSession.current(), SESSION_IDLE_MS);
  };
  const recalc = useDebounced<void>(() => {
    merge();
    measure();
    const ed = editorRef.current;
    // a very long paste: split it right away instead of keeping it all open
    if (ed && !ed.isDestroyed && W.count > 1) {
      const inside = pagesOf(W.blocks, outlineOf(W.blocks, bookRef.current), bookRef.current).filter((p) => p.start < W.start + W.count && p.end > W.start);
      if (inside.length > 1 && inside.reduce((s, p) => s + p.words, 0) > 25000) openBlock(W.start + ed.state.selection.$from.index(0), true);
    }
  }, 250);

  const readCursor = (ed: Editor) => {
    const { from, empty, $from } = ed.state.selection;
    const mark = $from.marks().find((m) => m.type.name === 'timeTag') ??
      (!empty ? ed.state.doc.resolve(Math.min(from + 1, ed.state.doc.content.size)).marks().find((m) => m.type.name === 'timeTag') : undefined);
    setCursor({ pos: W.start + $from.index(0), tag: mark ? parseTime(mark.attrs.time) : null, hasSel: !empty });
  };

  const editorRef = useRef<Editor | null>(null);
  const editor = useEditor({
    extensions: [
      ...baseExtensions({ sidTaken: (sid) => W.sids.has(sid) }),
      AutoQuote.configure({ enabled: () => autoQRef.current }),
      CharacterDetect.configure({
        getMatcher: () => matcherRef.current,
        onCharClick: (id, from, to, rect) => setPopup({ id, from, to, rect, linked: true }),
      }),
    ],
    content: pageDoc(),
    editorProps: { attributes: { class: 'prose story', dir: book.dir, lang: book.language, spellcheck: 'true' } },
    onCreate: ({ editor: ed }) => readCursor(ed),
    onUpdate: ({ editor: ed }) => { pending.current = ed.state.doc; markDirty(); save(); recalc(); readCursor(ed); },
    onSelectionUpdate: ({ editor: ed }) => { readCursor(ed); setSelBox(null); placeSel(); },
  }, [book.id]);

  editorRef.current = editor;

  /** Loads W.start … W.start + W.count into the editor with a fresh undo history. */
  const showPage = (ed: Editor, key: string) => {
    refreshSids();
    store.set(PAGE_KEY + book.id, key);
    const doc = ed.schema.nodeFromJSON(pageDoc());
    ed.view.updateState(EditorState.create({ doc, plugins: ed.state.plugins }));
    ed.view.dispatch(ed.state.tr.setMeta('addToHistory', false)); // tells the toolbar about the new text
    readCursor(ed);
  };
  /** Opens the section that contains a block of the story. */
  const openBlock = (block: number, keepCursor = false) => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed) return;
    const sel = keepCursor ? { from: ed.state.selection.$from, index: ed.state.selection.$from.index(0) + W.start } : null;
    const offset = sel ? sel.from.pos - (sel.from.depth ? sel.from.before(1) : sel.from.pos) : 0;
    merge();
    const o = measure();
    const list = pagesOf(W.blocks, o, bookRef.current);
    const p = list[pageAt(list, block)];
    if (dirty.current) save.flush();
    W.start = p.start;
    W.count = p.end - p.start;
    setPopup(null);
    showPage(ed, p.key);
    if (sel) {
      const at = blockPos(ed, sel.index) + offset;
      ed.chain().focus().setTextSelection(Math.min(at, ed.state.doc.content.size - 1)).run();
    } else scroller.current?.scrollTo({ top: 0 });
  };
  /** Editor position of a story block that is inside the open section. */
  const blockPos = (ed: Editor, block: number) => {
    let pos = 0;
    for (let i = 0; i < Math.min(block - W.start, ed.state.doc.childCount); i++) pos += ed.state.doc.child(i).nodeSize;
    return pos;
  };

  useEffect(() => {
    if (!editor) return;
    // headings that had no id of their own just got one: keep it
    if (W.blocks !== initial) db.docs.update(storyDocId(book.id), { content: { type: 'doc', content: W.blocks } });
    hasHistory(book.id).then((h) => { if (!h && !editor.isDestroyed) recordSnapshot(bookRef.current, { type: 'doc', content: W.blocks }, 'baseline', 'History started', true); });
    const unFlush = registerEditor(book.id, () => endSession.current(true));
    const unReload = registerReloader(book.id, async () => {
      const r = await db.docs.get(storyDocId(book.id));
      if (editor.isDestroyed) return;
      save.cancel();
      dirty.current = false;
      pending.current = null;
      const at = W.start;
      W.blocks = ensureSids(blocksOf(r?.content));
      const list = pagesOf(W.blocks, measure(), bookRef.current);
      const p = list.find((x) => x.key === store.get(PAGE_KEY + book.id)) ?? list[pageAt(list, at)];
      W.start = p.start; W.count = p.end - p.start;
      showPage(editor, p.key);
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
  const rolesSig = JSON.stringify(book.roles) + book.bodyLevel + (book.splitBy ?? 'auto');
  const firstRoles = useRef(rolesSig);
  useEffect(() => {
    if (!editor || firstRoles.current === rolesSig) return;
    firstRoles.current = rolesSig;
    openBlock(W.start + editor.state.selection.$from.index(0)); // the split points may have changed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, rolesSig]);

  const scrollToSection = (sid: string) => {
    if (!editor) return;
    merge();
    const block = W.blocks.findIndex((b) => b.type === 'heading' && b.attrs?.sid === sid);
    if (block < 0) return;
    // open its own section, even when it was typed in the section that is open now
    const list = pagesOf(W.blocks, outlineOf(W.blocks, bookRef.current), bookRef.current);
    const p = list[pageAt(list, block)];
    const switched = p.start !== W.start || p.end !== W.start + W.count;
    if (switched) openBlock(block);
    const target = blockPos(editor, block);
    if (matchMedia('(pointer: coarse)').matches) editor.commands.setTextSelection(target + 1); // no keyboard pop-up on phones
    else editor.chain().focus(undefined, { scrollIntoView: false }).setTextSelection(target + 1).run();
    const dom = editor.view.nodeDOM(target) as HTMLElement | null;
    if (target > 0 || !switched) dom?.scrollIntoView({ block: 'start', behavior: switched ? 'auto' : 'smooth' });
    setDrawer(false);
  };
  const outlineRef = useRef({ scrollToSection, openTime: (_sid: string) => {} });

  /* ---- "+ Character" button next to a selected name ---- */
  const placeSel = useDebounced<void>(() => {
    const ed = editorRef.current;
    const name = ed && !ed.isDestroyed ? selectedName(ed.state) : null;
    if (!ed || !name) { setSelBox(null); return; }
    const a = ed.view.coordsAtPos(ed.state.selection.from), b = ed.view.coordsAtPos(ed.state.selection.to);
    const box = scroller.current!.getBoundingClientRect();
    if (b.bottom < box.top || b.bottom > box.bottom - 10) { setSelBox(null); return; }
    const mid = a.top === b.top ? (a.left + b.left) / 2 : b.left;
    setSelBox({ name, left: Math.min(Math.max(box.left + 70, mid), box.right - 70), top: Math.min(b.bottom + 10, window.innerHeight - 50) });
  }, 200);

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

  outlineRef.current = { scrollToSection, openTime: openTimeModal };
  const goSid = useCallback((sid: string) => outlineRef.current.scrollToSection(sid), []);
  const timeSid = useCallback((sid: string) => outlineRef.current.openTime(sid), []);

  if (!editor) return null;
  const popChar = popup ? chars.find((c) => c.id === popup.id) : undefined;
  const pi = pageAt(pages, cursor.pos);
  const page = pages[pi];
  const goPage = (i: number) => {
    const key = pages[i]?.key;
    if (!key) return;
    merge(); // typing in the last moment may have moved the borders
    const list = pagesOf(W.blocks, outlineOf(W.blocks, book), book);
    openBlock((list.find((p) => p.key === key) ?? list[Math.min(i, list.length - 1)]).start);
  };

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
          <OutlineList outline={outline} book={book} active={[encl.part, encl.chapter, encl.scene].map((x) => x?.sid ?? '').join('|')} linkCounts={linkCounts} onGo={goSid} onTime={timeSid} onDirection={onOpenDirection} />
        )}
      </aside>
      {drawer && <div className="drawer-back" onClick={() => setDrawer(false)} />}

      <div className="story-main">
        <div className="story-head">
          <Toolbar editor={editor} book={book} autoQuote={{ on: autoQ, toggle: () => { setAutoQ(!autoQ); store.set(AUTOQ_KEY, autoQ ? '0' : '1'); } }}>
            <button className="tb" title="Set time" onMouseDown={(e) => e.preventDefault()} onClick={() => openTimeModal()}>{I.clock}</button>
            <button className="tb" title="Restore name links in the selection" disabled={!cursor.hasSel} onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().unsetMark('nolink').run()}>{I.link}</button>
            <button className="tb" title="New character from the selected name" disabled={!cursor.hasSel} onMouseDown={(e) => e.preventDefault()}
              onClick={() => { const n = selectedName(editor.state); if (n) setQuick({ name: n }); else alert('Select a name first (up to 60 letters, on one line).'); }}>{I.userPlus}</button>
            <button className="tb" title="Find and replace (Ctrl+H)" onMouseDown={(e) => e.preventDefault()}
              onClick={() => onFind(selectedName(editor.state) ?? '')}>{I.search}</button>
          </Toolbar>
          <div className="statusbar">
            <button className="icon-btn sorter-toggle" onClick={() => setDrawer(true)} aria-label="Book sorter">{I.menu}</button>
            <button className={'time-chip' + (now ? '' : ' empty')} onClick={() => openTimeModal()} title="Time at cursor">
              {I.clock}
              {now ? <><b>{formatDate(book.calendar, now.time)}</b><span className="muted">· {sourceLabel[now.source]}</span></> : <span>No time set</span>}
            </button>
            {pages.length > 1 && (
              <div className="sec-nav">
                <button className="icon-btn sm" disabled={pi <= 0} onClick={() => goPage(pi - 1)} aria-label="Previous section">{I.up}</button>
                <Select className="sec-select" label="Section" always value={page?.key ?? ''} filter={pages.length > 8} onChange={(v) => goPage(pages.findIndex((p) => p.key === v))}
                  options={pages.map((p) => ({ value: p.key, label: p.label, group: p.group, depth: p.depth + (p.group ? 1 : 0), hint: `${p.words.toLocaleString()} w` }))} />
                <button className="icon-btn sm" disabled={pi >= pages.length - 1} onClick={() => goPage(pi + 1)} aria-label="Next section">{I.down}</button>
              </div>
            )}
            <span className="where muted small" dir="auto">{[encl.part, encl.chapter, encl.scene].filter(Boolean).map((s) => `${s!.role} ${s!.index}`).join(' › ')}</span>
          </div>
        </div>
        <div className="page-scroll" ref={scroller} onScroll={() => { if (selBox) setSelBox(null); placeSel(); }}>
          <div className={`page body-h${book.bodyLevel}`} dir={book.dir} lang={book.language}>
            <EditorContent editor={editor} />
            {pages.length > 1 && (
              <nav className="page-foot">
                {pi > 0 ? <button className="btn ghost" onClick={() => goPage(pi - 1)}><span className="muted small">Previous</span><span dir="auto">{pages[pi - 1].label}</span></button> : <span />}
                {pi < pages.length - 1 && <button className="btn ghost next" onClick={() => goPage(pi + 1)}><span className="muted small">Next</span><span dir="auto">{pages[pi + 1].label}</span></button>}
              </nav>
            )}
          </div>
        </div>
      </div>

      {selBox && !quick && !popup && !timeModal && (
        <button className="sel-char" style={{ left: selBox.left, top: selBox.top }} onMouseDown={(e) => e.preventDefault()} onClick={() => { setQuick({ name: selBox.name }); setSelBox(null); }}>+ Character</button>
      )}
      {quick && <QuickCharacter book={book} chars={chars} name={quick.name} onClose={() => setQuick(null)} onOpen={(id) => { setQuick(null); onOpenCharacter(id); }} />}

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

/** The book sorter list. Kept separate so that moving the cursor doesn't redraw hundreds of rows. */
const OutlineList = memo(function OutlineList({ outline, book, active, linkCounts, onGo, onTime, onDirection }: {
  outline: Section[]; book: Book; active: string; linkCounts: Map<string, number>; onGo: (sid: string) => void; onTime: (sid: string) => void; onDirection: (sid: string) => void;
}) {
  const on = new Set(active.split('|'));
  return (
    <ul className="outline">
      {outline.map((s) => {
        const t = book.sectionTimes[s.sid];
        const lc = linkCounts.get(s.sid) ?? 0;
        return (
          <li key={s.sid} className={`ol-item role-${s.role}${on.has(s.sid) ? ' active' : ''}`} style={{ paddingInlineStart: 10 + s.depth * 14 }}>
            <button className="ol-main" onClick={() => onGo(s.sid)}>
              <span className="ol-kind">{s.role} {s.index}</span>
              <span className="ol-title" dir={book.dir}>{s.title || 'Untitled'}</span>
              <span className="ol-meta">{s.words.toLocaleString()} w{t ? ` · ${formatDate(book.calendar, t)}` : ''}</span>
            </button>
            <div className="ol-actions">
              {lc > 0 && <button className="badge" title={`${lc} direction note(s)`} onClick={() => onDirection(s.sid)}>{lc}</button>}
              <button className="icon-btn sm" title="Set time" onClick={() => onTime(s.sid)}>{I.clock}</button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}, (a, b) => a.outline === b.outline && a.active === b.active && a.linkCounts === b.linkCounts && a.book.sectionTimes === b.book.sectionTimes && a.book.calendar === b.book.calendar && a.book.dir === b.book.dir);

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
