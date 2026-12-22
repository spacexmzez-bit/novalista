import { Select } from './Select';
import { Resizable } from './Resizable';
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, touchBook, uid, type Book, type Character } from './db';
import { Avatar, relationsOf } from './CharacterCard';
import { Field, I, TagInput, useDebounced } from './ui';

export const COLORS = ['#b4553f', '#c48a2c', '#5f8a4e', '#3f7f8a', '#4a62a8', '#7d559c', '#a8507a', '#6b6258'];

export function CharactersTab({ book, selectId, onSelected }: { book: Book; selectId: string | null; onSelected: () => void }) {
  const chars = useLiveQuery(() => db.characters.where('bookId').equals(book.id).sortBy('order'), [book.id]);
  const [sel, setSel] = useState<string | null>(selectId);
  const [q, setQ] = useState('');
  useEffect(() => { if (selectId) { setSel(selectId); onSelected(); } }, [selectId, onSelected]);
  if (!chars) return <div className="loading">Loading…</div>;

  const add = async () => {
    const id = uid();
    const c: Character = {
      id, bookId: book.id, name: '', aliases: [], role: '', visual: '', traits: [], bio: '', relations: [],
      linksEnabled: true, color: COLORS[chars.length % COLORS.length], order: (chars.at(-1)?.order ?? 0) + 1, updatedAt: Date.now(),
    };
    await db.characters.add(c);
    touchBook(book.id);
    setSel(id);
  };
  const shown = chars.filter((c) => !q || [c.name, ...c.aliases, c.role].some((s) => s.toLowerCase().includes(q.toLowerCase())));
  const cur = chars.find((c) => c.id === sel);

  return (
    <div className={'split' + (cur ? ' has-detail' : '')}>
      <div className="split-list">
        <div className="list-head">
          <input className="search" placeholder="Search characters" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn primary" onClick={add}>+ Character</button>
        </div>
        {chars.length === 0 && <p className="muted pad">No characters yet. Names and alternative names you add here are detected automatically in the story.</p>}
        <ul className="item-list">
          {shown.map((c) => (
            <li key={c.id}>
              <button className={'item' + (c.id === sel ? ' on' : '')} onClick={() => setSel(c.id)}>
                <Avatar c={c} />
                <span className="item-text">
                  <span className="item-title" dir={book.dir}>{c.name || 'Unnamed'}</span>
                  <span className="item-sub" dir="auto">{c.role || (c.aliases.length ? c.aliases.join(', ') : '—')}</span>
                </span>
                {!c.linksEnabled && <span className="muted small" title="Links disabled">⛓︎̸</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="split-detail">
        {cur ? <CharacterEditor key={cur.id} c={cur} all={chars} book={book} onBack={() => setSel(null)} onSelect={setSel} />
          : <p className="muted pad center">Select a character</p>}
      </div>
    </div>
  );
}

function CharacterEditor({ c, all, book, onBack, onSelect }: { c: Character; all: Character[]; book: Book; onBack: () => void; onSelect: (id: string) => void }) {
  const [d, setD] = useState<Character>(c);
  const save = useDebounced<Character>((v) => { db.characters.put({ ...v, updatedAt: Date.now() }); touchBook(book.id); }, 400);
  const set = (patch: Partial<Character>) => { const v = { ...d, ...patch }; setD(v); save(v); };
  const others = all.filter((x) => x.id !== c.id);
  const incoming = relationsOf(d, all.map((x) => (x.id === d.id ? d : x))).filter((r) => r.dir === 'in');

  const remove = async () => {
    if (!confirm(`Delete ${d.name || 'this character'}? Connections to it are removed too.`)) return;
    await db.transaction('rw', db.characters, async () => {
      await db.characters.delete(c.id);
      for (const o of others) {
        if (o.relations.some((r) => r.targetId === c.id)) await db.characters.update(o.id, { relations: o.relations.filter((r) => r.targetId !== c.id) });
      }
    });
    touchBook(book.id);
    onBack();
  };

  return (
    <div className="editor-form">
      <div className="form-head">
        <button className="icon-btn mobile-only" onClick={onBack} aria-label="Back">{I.back}</button>
        <Avatar c={d} size={48} />
        <input className="title-input" dir={book.dir} placeholder="Character name" value={d.name} onChange={(e) => set({ name: e.target.value })} autoFocus={!c.name} />
      </div>

      <div className="color-row">
        {COLORS.map((col) => <button key={col} className={'swatch' + (d.color === col ? ' on' : '')} style={{ background: col }} onClick={() => set({ color: col })} aria-label={`Color ${col}`} />)}
      </div>

      <div className="field"><span className="field-label">Alternative names</span>
        <TagInput dir={book.dir} value={d.aliases} onChange={(aliases) => set({ aliases })} placeholder="Add a name…" />
        <span className="field-hint">Nicknames, titles or spellings. Each is detected in the story. Press Enter, comma or + to add; the cursor stays in the box.</span>
      </div>

      <label className="switch-row">
        <input type="checkbox" checked={d.linksEnabled} onChange={(e) => set({ linksEnabled: e.target.checked })} />
        <span>Link this character's names in the story</span>
      </label>

      <Field label="Role in story"><input dir="auto" value={d.role} placeholder="Protagonist, mentor, antagonist…" onChange={(e) => set({ role: e.target.value })} /></Field>
      <div className="field"><span className="field-label">Characteristic traits</span><TagInput value={d.traits} onChange={(traits) => set({ traits })} placeholder="Angry, passionate, loving…" /></div>
      <Field label="Visual traits"><Resizable id="char.visual"><textarea dir="auto" rows={3} value={d.visual} onChange={(e) => set({ visual: e.target.value })} /></Resizable></Field>
      <Field label="Description / bio"><Resizable id="char.bio"><textarea dir="auto" rows={6} value={d.bio} onChange={(e) => set({ bio: e.target.value })} /></Resizable></Field>

      <div className="field">
        <span className="field-label">Social network</span>
        {d.relations.map((r, i) => (
          <div className="rel-edit" key={i}>
            <Select label="Character" placeholder="— Character —" value={r.targetId} onChange={(v) => set({ relations: d.relations.map((x, j) => (j === i ? { ...x, targetId: v } : x)) })}
              options={others.map((o) => ({ value: o.id, label: o.name || 'Unnamed', hint: o.role || undefined }))} />
            <input dir="auto" placeholder="is … (e.g. brother of)" value={r.type} onChange={(e) => set({ relations: d.relations.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)) })} />
            <button className="icon-btn" onClick={() => set({ relations: d.relations.filter((_, j) => j !== i) })} aria-label="Remove">✕</button>
          </div>
        ))}
        <button className="btn ghost sm" disabled={!others.length} onClick={() => set({ relations: [...d.relations, { targetId: others[0]?.id ?? '', type: '' }] })}>+ Connection</button>
        {incoming.length > 0 && (
          <div className="incoming">
            <span className="muted small">Connected from others:</span>
            {incoming.map((r, i) => (
              <button key={i} className="rel-btn" onClick={() => onSelect(r.other.id)}>
                <Avatar c={r.other} size={20} /> <span dir={book.dir}>{r.other.name}</span> <span className="muted" dir="auto">— {r.type}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="danger-zone"><button className="btn ghost danger" onClick={remove}>Delete character</button></div>
    </div>
  );
}
