import { useState } from 'react';
import type { EditorState } from '@tiptap/pm/state';
import { db, touchBook, uid, type Book, type Character } from './db';
import { COLORS } from './CharactersTab';
import { Avatar } from './CharacterCard';
import { Field, Modal, TagInput } from './ui';

/** The selected text as a possible name: one line, up to 60 characters, without punctuation around it. */
export function selectedName(state: EditorState): string | null {
  const { from, to, empty } = state.selection;
  if (empty || to - from > 80) return null;
  const t = state.doc.textBetween(from, to, '\n', '\n');
  if (t.includes('\n')) return null;
  const n = t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '').replace(/\s+/g, ' ');
  return n && n.length <= 60 ? n : null;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function QuickCharacter({ book, chars, name: initial, onClose, onOpen }: { book: Book; chars: Character[]; name: string; onClose: () => void; onOpen: (id: string) => void }) {
  const [name, setName] = useState(initial);
  const [role, setRole] = useState('');
  const [aliases, setAliases] = useState<string[]>([]);
  const [color, setColor] = useState(COLORS[chars.length % COLORS.length]);
  const existing = chars.find((c) => [c.name, ...c.aliases].some((n) => n && same(n, name)));

  const create = async (open: boolean) => {
    if (!name.trim() || existing) return;
    const id = uid();
    await db.characters.add({
      id, bookId: book.id, name: name.trim(), aliases, role: role.trim(), visual: '', traits: [], bio: '', relations: [], linksEnabled: true,
      color, order: Math.max(0, ...chars.map((c) => c.order)) + 1, updatedAt: Date.now(),
    });
    touchBook(book.id);
    if (open) onOpen(id); else onClose();
  };

  return (
    <Modal title="Quick character" onClose={onClose}
      footer={existing ? <><span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => onOpen(existing.id)}>Open character</button></>
        : <><button className="btn ghost" disabled={!name.trim()} onClick={() => create(true)}>Create & open</button><span className="grow" />
          <button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!name.trim()} onClick={() => create(false)}>Create</button></>}>
      <Field label="Name"><input dir="auto" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create(false)} /></Field>
      {existing ? (
        <div className="exists"><Avatar c={existing} size={34} /><span>This name already belongs to <b dir="auto">{existing.name || 'Unnamed'}</b>.</span></div>
      ) : <>
        <Field label="Role in story (optional)"><input dir="auto" value={role} onChange={(e) => setRole(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create(false)} /></Field>
        <div className="field"><span className="field-label">Alternative names (optional)</span><TagInput dir={book.dir} value={aliases} onChange={setAliases} placeholder="Add a name…" /></div>
        <div className="color-row">{COLORS.map((c) => <button key={c} className={'swatch' + (color === c ? ' on' : '')} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Color ${c}`} />)}</div>
      </>}
    </Modal>
  );
}
