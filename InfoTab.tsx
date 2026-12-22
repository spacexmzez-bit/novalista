import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { EditorContent, useEditor } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { db, touchBook, uid, type Book, type InfoCard } from './db';
import { baseExtensions } from './extensions';
import { blocksOf, jText } from './outline';
import { COLORS } from './CharactersTab';
import { Resizable } from './Resizable';
import { Toolbar } from './Toolbar';
import { I, Menu, Modal, useDebounced } from './ui';

type Tree = Map<string | null, InfoCard[]>;

function buildTree(cards: InfoCard[]): Tree {
  const ids = new Set(cards.map((c) => c.id));
  const t: Tree = new Map();
  for (const c of cards) {
    const k = c.parentId && ids.has(c.parentId) ? c.parentId : null;
    if (!t.has(k)) t.set(k, []);
    t.get(k)!.push(c);
  }
  t.forEach((l) => l.sort((a, b) => a.order - b.order));
  return t;
}

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
const bodyText = (c: InfoCard) => blocksOf(c.content).map(jText).join(' ').replace(/\s+/g, ' ').trim();
const phone = () => matchMedia('(max-width: 900px)').matches;
const ls = {
  get: <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? d; } catch { return d; } },
  set: (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

export function InfoTab({ book }: { book: Book }) {
  const cards = useLiveQuery(() => db.infoCards.where('bookId').equals(book.id).toArray(), [book.id]);
  const [sel, setSelState] = useState<string | null>(() => (phone() ? null : ls.get<string | null>(`sb.info.sel.${book.id}`, null)));
  const [collapsed, setCollapsedState] = useState<Set<string>>(() => new Set(ls.get<string[]>(`sb.info.closed.${book.id}`, [])));
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const detail = useRef<HTMLDivElement>(null);
  const treeEl = useRef<HTMLUListElement>(null);
  const tree = useMemo(() => buildTree(cards ?? []), [cards]);
  const byId = useMemo(() => new Map((cards ?? []).map((c) => [c.id, c])), [cards]);
  const setCollapsed = (s: Set<string>) => { setCollapsedState(s); ls.set(`sb.info.closed.${book.id}`, [...s]); };

  const kids = (id: string | null) => tree.get(id) ?? [];
  const parentOf = (c: InfoCard) => (c.parentId ? byId.get(c.parentId) : undefined);
  const pathOf = (c: InfoCard | undefined) => { const p: InfoCard[] = []; for (let x = c; x && !p.includes(x); x = parentOf(x)) p.unshift(x); return p; };
  const reveal = (id: string, base = collapsed) => { const s = new Set(base); pathOf(byId.get(id)).slice(0, -1).forEach((p) => s.delete(p.id)); return s; };
  const select = (id: string | null) => {
    setSelState(id);
    ls.set(`sb.info.sel.${book.id}`, id);
    if (id) setCollapsed(reveal(id));
    detail.current?.scrollTo({ top: 0 });
  };
  const cur = sel ? byId.get(sel) : undefined;

  useEffect(() => { treeEl.current?.querySelector('.it-row.on')?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  // search: matching cards plus the cards they are nested in
  const found = useMemo(() => {
    const f = fold(q.trim());
    if (!f) return null;
    const hit = new Set<string>(), show = new Set<string>();
    for (const c of cards ?? []) {
      if (!fold(c.title).includes(f) && !fold(bodyText(c)).includes(f)) continue;
      hit.add(c.id);
      for (let x: InfoCard | undefined = c; x && !show.has(x.id); x = x.parentId ? byId.get(x.parentId) : undefined) show.add(x.id);
    }
    return { hit, show };
  }, [q, cards, byId]);

  if (!cards) return <div className="loading">Loading…</div>;

  const upd = async (id: string, patch: Partial<InfoCard>) => { await db.infoCards.update(id, { ...patch, updatedAt: Date.now() }); touchBook(book.id); };
  const add = async (parentId: string | null, after?: InfoCard) => {
    const id = uid();
    const sib = kids(parentId);
    const next = after ? sib[sib.findIndex((x) => x.id === after.id) + 1] : undefined;
    const order = after ? (next ? (after.order + next.order) / 2 : after.order + 1) : (sib.at(-1)?.order ?? 0) + 1;
    await db.infoCards.add({ id, bookId: book.id, parentId, title: '', content: null, order, updatedAt: Date.now() });
    touchBook(book.id);
    setQ('');
    const s = new Set(collapsed);
    if (parentId) { s.delete(parentId); pathOf(byId.get(parentId)).forEach((p) => s.delete(p.id)); }
    setCollapsed(s);
    setSelState(id);
    ls.set(`sb.info.sel.${book.id}`, id);
    detail.current?.scrollTo({ top: 0 });
  };
  const shift = async (c: InfoCard, dir: -1 | 1) => {
    const sib = kids(parentOf(c)?.id ?? null);
    const o = sib[sib.findIndex((x) => x.id === c.id) + dir];
    if (!o) return;
    await db.transaction('rw', db.infoCards, db.books, async () => { await upd(c.id, { order: o.order }); await upd(o.id, { order: c.order === o.order ? c.order - dir : c.order }); });
  };
  const moveTo = async (c: InfoCard, parentId: string | null) => {
    setMoving(null);
    if ((parentOf(c)?.id ?? null) === parentId) return;
    await upd(c.id, { parentId, order: (kids(parentId).at(-1)?.order ?? 0) + 1 });
    const s = new Set(collapsed);
    if (parentId) { s.delete(parentId); pathOf(byId.get(parentId)).forEach((p) => s.delete(p.id)); }
    setCollapsed(s);
  };
  const subtree = (id: string) => { const ids: string[] = []; const walk = (x: string) => { ids.push(x); kids(x).forEach((k) => walk(k.id)); }; walk(id); return ids; };
  const remove = async (c: InfoCard) => {
    const ids = subtree(c.id);
    if (!confirm(`Delete "${c.title || 'Untitled'}"${ids.length > 1 ? ` and the ${ids.length - 1} card(s) inside it` : ''}?`)) return;
    await db.infoCards.bulkDelete(ids);
    touchBook(book.id);
    if (sel && ids.includes(sel)) select(parentOf(c)?.id ?? null);
  };

  const parents = cards.filter((c) => kids(c.id).length);
  const isOpen = (id: string) => (found ? true : !collapsed.has(id));
  const flat: InfoCard[] = []; // visible rows, top to bottom
  const walkFlat = (p: string | null) => { for (const c of kids(p)) { if (found && !found.show.has(c.id)) continue; flat.push(c); if (isOpen(c.id)) walkFlat(c.id); } };
  walkFlat(null);

  const toggle = (id: string) => { const s = new Set(collapsed); s.has(id) ? s.delete(id) : s.add(id); setCollapsed(s); };
  const onKey = (e: React.KeyboardEvent) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-card]')?.dataset.card;
    const i = flat.findIndex((c) => c.id === id);
    if (i < 0) return;
    const c = flat[i];
    const go = (t: InfoCard | undefined) => { if (t) { e.preventDefault(); treeEl.current?.querySelector<HTMLElement>(`[data-card="${t.id}"] .it-main`)?.focus(); } };
    const [inKey, outKey] = getComputedStyle(treeEl.current!).direction === 'rtl' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];
    if (e.key === 'ArrowDown') go(flat[i + 1]);
    else if (e.key === 'ArrowUp') go(flat[i - 1]);
    else if (e.key === inKey && kids(c.id).length) { if (isOpen(c.id)) go(kids(c.id)[0]); else { e.preventDefault(); toggle(c.id); } }
    else if (e.key === outKey) { if (kids(c.id).length && isOpen(c.id) && !found) { e.preventDefault(); toggle(c.id); } else go(parentOf(c)); }
  };

  const renderNodes = (parentId: string | null, color: string | null) => kids(parentId).map((c, i) => {
    if (found && !found.show.has(c.id)) return null;
    const ch = kids(c.id);
    const open = isOpen(c.id);
    const col = color ?? COLORS[i % COLORS.length];
    return (
      <li key={c.id} role="treeitem" aria-expanded={ch.length ? open : undefined} aria-selected={c.id === sel} style={{ ['--edge' as string]: col }}>
        <div className={'it-row' + (c.id === sel ? ' on' : '') + (found && !found.hit.has(c.id) ? ' path' : '') + (parentId ? '' : ' root')} data-card={c.id}>
          {ch.length ? <button className={'it-toggle' + (open ? ' open' : '')} disabled={!!found} onClick={() => toggle(c.id)} aria-label={open ? 'Collapse' : 'Expand'}>{I.chevron}</button> : <span className="it-dot" />}
          <button className="it-main" onClick={() => select(c.id)}>
            <span className="it-title">{c.title || 'Untitled'}</span>
            {ch.length > 0 && <span className="it-count" title={`${ch.length} card(s) inside`}>{ch.length}</span>}
          </button>
          <button className="icon-btn sm it-act" title="Add a card inside" aria-label="Add a card inside" onClick={() => add(c.id)}>{I.plus}</button>
          <button className="icon-btn sm it-act" title="More" aria-label="More" onClick={(e) => setMenu({ id: c.id, rect: e.currentTarget.getBoundingClientRect() })}>{I.more}</button>
        </div>
        {ch.length > 0 && <div className={'it-sub' + (open ? ' open' : '')}><ul role="group">{renderNodes(c.id, col)}</ul></div>}
      </li>
    );
  });

  const path = pathOf(cur);
  const sib = cur ? kids(parentOf(cur)?.id ?? null) : [];
  const at = cur ? sib.findIndex((x) => x.id === cur.id) : -1;
  const curKids = cur ? kids(cur.id) : [];
  const menuCard = menu ? byId.get(menu.id) : undefined;
  const movingCard = moving ? byId.get(moving) : undefined;
  const edgeOf = (c: InfoCard) => COLORS[Math.max(0, kids(null).findIndex((r) => r.id === pathOf(c)[0]?.id)) % COLORS.length];

  return (
    <div className={'split info-split' + (cur ? ' has-detail' : '')}>
      <div className="split-list">
        <div className="list-head it-head">
          <div className="row">
            <input className="search" type="search" placeholder={`Search ${cards.length} card${cards.length === 1 ? '' : 's'}`} dir="auto" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn primary" onClick={() => add(null)}>+ Card</button>
          </div>
          {parents.length > 0 && !found && (
            <div className="row it-tools">
              <button className="link small" onClick={() => setCollapsed(new Set())}>Expand all</button>
              <button className="link small" onClick={() => setCollapsed(new Set(parents.map((p) => p.id)))}>Collapse all</button>
            </div>
          )}
          {found && <span className="muted small">{found.hit.size} card{found.hit.size === 1 ? '' : 's'} found in titles and text</span>}
        </div>
        {cards.length === 0 && <p className="muted pad">Create cards for institutions, countries, systems, lore… Cards can be nested inside each other, as deep as you need.</p>}
        <ul className="itree" role="tree" aria-label="General info cards" dir={book.dir} ref={treeEl} onKeyDown={onKey}>{renderNodes(null, null)}</ul>
      </div>

      <div className="split-detail" ref={detail}>
        {cur ? (
          <div className="info-form" style={{ ['--edge' as string]: edgeOf(cur) }}>
            <div className="info-bar">
              <button className="icon-btn mobile-only" onClick={() => select(parentOf(cur)?.id ?? null)} aria-label="Back">{I.back}</button>
              <nav className="crumbs2" dir={book.dir} aria-label="Path">
                <button className="link" onClick={() => select(null)}>All cards</button>
                {path.map((p, i) => <span key={p.id}><i>›</i>{i === path.length - 1 ? <b>{p.title || 'Untitled'}</b> : <button className="link" onClick={() => select(p.id)}>{p.title || 'Untitled'}</button>}</span>)}
              </nav>
              <button className="icon-btn sm" disabled={at <= 0} onClick={() => select(sib[at - 1].id)} title="Previous card on this level" aria-label="Previous card">{I.up}</button>
              <button className="icon-btn sm" disabled={at < 0 || at >= sib.length - 1} onClick={() => select(sib[at + 1].id)} title="Next card on this level" aria-label="Next card">{I.down}</button>
              <button className="icon-btn sm" onClick={(e) => setMenu({ id: cur.id, rect: e.currentTarget.getBoundingClientRect() })} aria-label="Card menu">{I.more}</button>
            </div>
            <input key={'t' + cur.id} className="title-input" dir={book.dir} placeholder="Card title" defaultValue={cur.title} autoFocus={!cur.title}
              onChange={(e) => upd(cur.id, { title: e.target.value })} />
            <section className="info-kids">
              <div className="row"><h4 className="grow">Cards inside {curKids.length > 0 && <span className="it-count">{curKids.length}</span>}</h4>
                <button className="btn ghost sm" onClick={() => add(cur.id)}>{I.plus} Card inside</button></div>
              {curKids.length > 0 && (
                <div className="child-cards" dir={book.dir}>
                  {curKids.map((k) => {
                    const t = bodyText(k);
                    return (
                      <button key={k.id} className="child-card" onClick={() => select(k.id)}>
                        <span className="cc-top"><span className="item-title" dir={book.dir}>{k.title || 'Untitled'}</span>{kids(k.id).length > 0 && <span className="it-count">{kids(k.id).length}</span>}</span>
                        {t && <span className="cc-text" dir="auto">{t.slice(0, 140)}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
            <CardEditor key={cur.id} card={cur} book={book} />
          </div>
        ) : cards.length > 0 ? (
          <div className="info-form">
            <h3 className="info-home">General info</h3>
            <p className="muted">{cards.length} card{cards.length === 1 ? '' : 's'}. Choose one from the tree, or start here:</p>
            <div className="child-cards" dir={book.dir}>
              {kids(null).map((k, i) => (
                <button key={k.id} className="child-card" style={{ ['--edge' as string]: COLORS[i % COLORS.length] }} onClick={() => select(k.id)}>
                  <span className="cc-top"><span className="item-title" dir={book.dir}>{k.title || 'Untitled'}</span>{kids(k.id).length > 0 && <span className="it-count">{subtree(k.id).length - 1}</span>}</span>
                  <span className="cc-text" dir="auto">{bodyText(k).slice(0, 140)}</span>
                </button>
              ))}
            </div>
          </div>
        ) : <p className="muted pad center">No cards yet</p>}
      </div>

      {menu && menuCard && (
        <Menu anchor={menu.rect} onClose={() => setMenu(null)} items={[
          { label: 'Add a card inside', onClick: () => add(menuCard.id) },
          { label: 'Add a card after this', onClick: () => add(parentOf(menuCard)?.id ?? null, menuCard) },
          { label: 'Move to…', onClick: () => setMoving(menuCard.id) },
          { label: 'Move up', onClick: () => shift(menuCard, -1) },
          { label: 'Move down', onClick: () => shift(menuCard, 1) },
          { label: 'Delete…', onClick: () => remove(menuCard), danger: true },
        ]} />
      )}
      {movingCard && <MoveDialog card={movingCard} current={parentOf(movingCard)?.id ?? null} kids={kids} banned={new Set(subtree(movingCard.id))} dir={book.dir} onPick={(p) => moveTo(movingCard, p)} onClose={() => setMoving(null)} />}
    </div>
  );
}

function MoveDialog({ card, current, kids, banned, dir, onPick, onClose }: {
  card: InfoCard; current: string | null; kids: (id: string | null) => InfoCard[]; banned: Set<string>; dir: 'rtl' | 'ltr'; onPick: (parentId: string | null) => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const rows: { c: InfoCard; depth: number }[] = [];
  const walk = (p: string | null, d: number) => kids(p).forEach((c) => { if (banned.has(c.id)) return; rows.push({ c, depth: d }); walk(c.id, d + 1); });
  walk(null, 1);
  const f = fold(q.trim());
  const shown = f ? rows.filter((r) => fold(r.c.title).includes(f)) : rows;
  return (
    <Modal title="Move card" onClose={onClose} footer={<><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button></>}>
      <p className="muted small">Put <b dir="auto">{card.title || 'Untitled'}</b>{banned.size > 1 ? ` and the ${banned.size - 1} card(s) inside it` : ''} into:</p>
      {rows.length > 8 && <input dir="auto" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} />}
      <ul className="pick-list" dir={dir}>
        {!f && <li><button className={'pick' + (current === null ? ' on' : '')} onClick={() => onPick(null)}><b>Top level</b></button></li>}
        {shown.map(({ c, depth }) => (
          <li key={c.id}><button className={'pick' + (current === c.id ? ' on' : '')} style={{ paddingInlineStart: 12 + (f ? 0 : depth * 18) }} onClick={() => onPick(c.id)}>{c.title || 'Untitled'}</button></li>
        ))}
      </ul>
    </Modal>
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
      <Resizable id="info.text" min={120}><div className={`page compact body-h${book.bodyLevel}`} dir={book.dir}><EditorContent editor={editor} /></div></Resizable>
    </div>
  );
}
