import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { db, directionDocId, type Book } from './db';
import { baseExtensions, DirectionChips, dirChipKey } from './extensions';
import { useOutline } from './hooks';
import { sectionLabel, type Section } from './outline';
import { Toolbar } from './Toolbar';
import { I, Modal, useDebounced } from './ui';

export function DirectionTab(props: { book: Book; focusSid: string | null; onJump: (sid: string) => void }) {
  const [initial, setInitial] = useState<unknown | undefined>(undefined);
  useEffect(() => {
    let live = true;
    db.docs.get(directionDocId(props.book.id)).then((r) => live && setInitial(r?.content ?? null));
    return () => { live = false; };
  }, [props.book.id]);
  const outline = useOutline(props.book);
  if (initial === undefined || outline === undefined) return <div className="loading">Loading…</div>;
  return <DirectionEditor {...props} initial={initial} outline={outline} />;
}

function DirectionEditor({ book, initial, outline, focusSid, onJump }: { book: Book; initial: unknown; outline: Section[]; focusSid: string | null; onJump: (sid: string) => void }) {
  const secRef = useRef(new Map<string, Section>());
  secRef.current = new Map(outline.map((s) => [s.sid, s]));
  const jumpRef = useRef(onJump);
  jumpRef.current = onJump;
  const [picker, setPicker] = useState(false);

  const save = useDebounced<PMNode>((doc) => {
    const now = Date.now();
    db.docs.put({ id: directionDocId(book.id), bookId: book.id, content: doc.toJSON(), updatedAt: now });
    db.books.update(book.id, { updatedAt: now });
  }, 600);

  const editor = useEditor({
    extensions: [
      ...baseExtensions(),
      DirectionChips.configure({
        getSection: (sid) => { const s = secRef.current.get(sid); return s ? { title: s.title, role: `${s.role} ${s.index}` } : null; },
        onChipClick: (sid) => jumpRef.current(sid),
      }),
    ],
    content: (initial as object) ?? '<p></p>',
    editorProps: { attributes: { class: 'prose direction', dir: book.dir, lang: book.language } },
    onUpdate: ({ editor: ed }) => save(ed.state.doc),
  }, [book.id]);

  const linked = useEditorState({ editor, selector: ({ editor: e }) => (e ? (e.getAttributes('paragraph').linkSid as string | null) ?? null : null) });

  // redraw chips when the story outline changes
  useEffect(() => { if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(dirChipKey, true)); }, [editor, outline]);

  // opened from the book sorter: highlight notes connected to a section
  useEffect(() => {
    if (!editor || !focusSid) return;
    const t = setTimeout(() => {
      let first: HTMLElement | null = null;
      editor.state.doc.descendants((n, pos) => {
        if (n.type.name === 'paragraph' && n.attrs.linkSid === focusSid) {
          const el = editor.view.nodeDOM(pos) as HTMLElement | null;
          if (el) { first ??= el; el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2200); }
        }
      });
      (first as HTMLElement | null)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 80);
    return () => clearTimeout(t);
  }, [editor, focusSid]);

  if (!editor) return null;
  const connect = (sid: string | null) => {
    editor.chain().focus().updateAttributes('paragraph', { linkSid: sid }).run();
    setPicker(false);
  };

  return (
    <div className="single-editor">
      <div className="story-head">
        <Toolbar editor={editor} book={book} reduced>
          <button className={'tb wide' + (linked ? ' on' : '')} title="Connect paragraph to a part / chapter" onMouseDown={(e) => e.preventDefault()} onClick={() => setPicker(true)}>
            {I.link}<span>{linked ? 'Connected' : 'Connect'}</span>
          </button>
        </Toolbar>
        <div className="statusbar"><span className="muted small">Drafts and future direction. Put the cursor in a paragraph and press Connect to tie it to a part, chapter or scene.</span></div>
      </div>
      <div className="page-scroll">
        <div className={`page body-h${book.bodyLevel}`} dir={book.dir} lang={book.language}><EditorContent editor={editor} /></div>
      </div>
      {picker && (
        <Modal title="Connect to section" onClose={() => setPicker(false)}
          footer={<>{linked && <button className="btn ghost danger" onClick={() => connect(null)}>Disconnect</button>}<span className="grow" /><button className="btn ghost" onClick={() => setPicker(false)}>Cancel</button></>}>
          {outline.length === 0 ? <p className="muted">The story has no parts or chapters yet. Add headings in the Story tab.</p> : (
            <ul className="pick-list">
              {outline.map((s) => (
                <li key={s.sid}>
                  <button className={'pick' + (linked === s.sid ? ' on' : '')} style={{ paddingInlineStart: 12 + s.depth * 16 }} onClick={() => connect(s.sid)}>
                    <span dir="auto">{sectionLabel(s)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
    </div>
  );
}
