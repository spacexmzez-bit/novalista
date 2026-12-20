import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { EditorContent, useEditor } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { db, touchBook, uid, type Book, type InfoCard } from './db';
import { baseExtensions } from './extensions';
import { Toolbar } from './Toolbar';
import { I, useDebounced } from './ui';

type Tree = Map<string | null, InfoCard[]>;

function buildTree(cards: InfoCard[]): Tree {
  const t: Tree = new Map();
  for (const c of cards) {
    const k = c.parentId && cards.some((x) => x.id === c.parentId) ? c.parentId : null;
    if (!t.has(k)) t.set(k, []);
    t.get(k)!.push(c);
  }
  t.forEach((l) => l.sort((a, b) => a.order - b.order));
  return t;
}

export function InfoTab({ book }: { book: Book }) {
  const cards = useLiveQuery(() => db.infoCards.where('bookId').equals(book.id).toArray(), [book.id]);
  const [sel, setSel] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const tree = useMemo(() => buildTree(cards ?? []), [cards]);
  if (!cards) return <div className="loading">Loading…</div>;

  const byId = new Map(cards.map((c) => [c.id, c]));
  const kids = (id: string | null) => tree.get(id) ?? [];
  const cur = sel ? byId.get(sel) : undefined;

  const add = async (parentId: string | null) => {
    const id = uid();
    const sib = kids(parentId);
    await db.infoCards.add({ id, bookId: book.id, parentId, title: '', content: null, order: (sib.at(-1)?.order ?? 0) + 1, updatedAt: Date.now() });
    if (parentId) setCollapsed((s) => { const n = new Set(s); n.delete(parentId); return n; });
    touchBook(book.id);
    setSel(id);
  };
  const upd = async (id: string, patch: Partial<InfoCard>) => { await db.infoCards.update(id, { ...patch, updatedAt: Date.now() }); touchBook(book.id); };

  const move = async (c: InfoCard, dir: -1 | 1) => {
    const sib = kids(c.parentId);
    const i = sib.findIndex((x) => x.id === c.id);
    const o = sib[i + dir];
    if (!o) return;
    await db.transaction('rw', db.infoCards, async () => { await upd(c.id, { order: o.order }); await upd(o.id, { order: c.order }); });
  };
  const indent = async (c: InfoCard) => {
    const sib = kids(c.parentId);
    const prev = sib[sib.findIndex((x) => x.id === c.id) - 1];
    if (!prev) return;
    await upd(c.id, { parentId: prev.id, order: (kids(prev.id).at(-1)?.order ?? 0) + 1 });
    setCollapsed((s) => { const n = new Set(s); n.delete(prev.id); return n; });
  };
  const outdent = async (c: InfoCard) => {
    if (!c.parentId) return;
    const parent = byId.get(c.parentId);
    if (!parent) return;
    const gp = kids(parent.parentId);
    const next = gp[gp.findIndex((x) => x.id === parent.id) + 1];
    await upd(c.id, { parentId: parent.parentId, order: next ? (parent.order + next.order) / 2 : parent.order + 1 });
  };
  const remove = async (c: InfoCard) => {
    const ids: string[] = [];
    const walk = (id: string) => { ids.push(id); kids(id).forEach((k) => walk(k.id)); };
    walk(c.id);
    if (!confirm(`Delete "${c.title || 'Untitled'}"${ids.length > 1 ? ` and ${ids.length - 1} nested card(s)` : ''}?`)) return;
    await db.infoCards.bulkDelete(ids);
    touchBook(book.id);
    setSel(c.parentId);
  };

  const path: InfoCard[] = [];
  for (let p = cur; p; p = p.parentId ? byId.get(p.parentId) : undefined) path.unshift(p);

  const renderNode = (c: InfoCard, depth: number) => {
    const ch = kids(c.id);
    const open = !collapsed.has(c.id);
    return (
      <li key={c.id}>
        <div className={'tree-row' + (c.id === sel ? ' on' : '')} style={{ paddingInlineStart: 6 + depth * 16 }}>
          <button className="tree-toggle" style={{ visibility: ch.length ? 'visible' : 'hidden' }}
            onClick={() => setCollapsed((s) => { const n = new Set(s); open ? n.add(c.id) : n.delete(c.id); return n; })}>{open ? '▾' : '▸'}</button>
          <button className="tree-title" dir={book.dir} onClick={() => setSel(c.id)}>{c.title || 'Untitled'}</button>
          {ch.length > 0 && <span className="muted small">{ch.length}</span>}
        </div>
        {open && ch.length > 0 && <ul>{ch.map((k) => renderNode(k, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <div className={'split' + (cur ? ' has-detail' : '')}>
      <div className="split-list">
        <div className="list-head">
          <span className="muted small">General info</span>
          <button className="btn primary" onClick={() => add(null)}>+ Card</button>
        </div>
        {cards.length === 0 && <p className="muted pad">Create cards for institutions, countries, systems, lore… Cards can be nested inside each other.</p>}
        <ul className="tree">{kids(null).map((c) => renderNode(c, 0))}</ul>
      </div>
      <div className="split-detail">
        {cur ? (
          <div className="editor-form info-form">
            <div className="form-head">
              <button className="icon-btn mobile-only" onClick={() => setSel(null)} aria-label="Back">{I.back}</button>
              <div className="crumbs">
                {path.map((p, i) => (
                  <span key={p.id}>{i > 0 && ' › '}<button className="link" dir={book.dir} onClick={() => setSel(p.id)}>{p.title || 'Untitled'}</button></span>
                ))}
              </div>
            </div>
            <input key={'t' + cur.id} className="title-input" dir={book.dir} placeholder="Card title" defaultValue={cur.title} autoFocus={!cur.title}
              onChange={(e) => upd(cur.id, { title: e.target.value })} />
            <div className="card-actions">
              <button className="btn ghost sm" onClick={() => add(cur.id)}>+ Nested card</button>
              <button className="btn ghost sm" onClick={() => move(cur, -1)} title="Move up">↑</button>
              <button className="btn ghost sm" onClick={() => move(cur, 1)} title="Move down">↓</button>
              <button className="btn ghost sm" onClick={() => outdent(cur)} disabled={!cur.parentId} title="Move out one level">⇤ Out</button>
              <button className="btn ghost sm" onClick={() => indent(cur)} title="Nest under the card above">In ⇥</button>
              <span className="grow" />
              <button className="btn ghost sm danger" onClick={() => remove(cur)}>Delete</button>
            </div>
            <CardEditor key={cur.id} card={cur} book={book} />
            {kids(cur.id).length > 0 && (
              <div className="child-cards">
                {kids(cur.id).map((k) => (
                  <button key={k.id} className="child-card" onClick={() => setSel(k.id)}>
                    <span className="item-title" dir={book.dir}>{k.title || 'Untitled'}</span>
                    <span className="muted small">{kids(k.id).length ? `${kids(k.id).length} nested` : ''}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : <p className="muted pad center">Select a card</p>}
      </div>
    </div>
  );
}

function CardEditor({ card, book }: { card: InfoCard; book: Book }) {
  const save = useDebounced<PMNode>((doc) => { db.infoCards.update(card.id, { content: doc.toJSON(), updatedAt: Date.now() }); touchBook(book.id); }, 500);
  const editor = useEditor({
    extensions: baseExtensions(),
    content: (card.content as object) ?? '',
    editorProps: { attributes: { class: 'prose info', dir: book.dir, lang: book.language } },
    onUpdate: ({ editor: ed }) => save(ed.state.doc),
  }, [card.id]);
  if (!editor) return null;
  return (
    <div className="card-editor">
      <Toolbar editor={editor} book={book} reduced />
      <div className={`page compact body-h${book.bodyLevel}`} dir={book.dir}><EditorContent editor={editor} /></div>
    </div>
  );
}
