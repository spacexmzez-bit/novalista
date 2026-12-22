import { db, directionDocId, storyDocId, type Book, type Character, type DocRow, type InfoCard, type TimelineEvent } from './db';
import { blocksOf, enclosing, outlineOf, sectionLabel, type J } from './outline';
import { flushEditor, replaceStory } from './history';

/* ---------- every piece of text in a storybook ---------- */
export type Scope = 'story' | 'direction' | 'characters' | 'timeline' | 'info' | 'title';
export const SCOPES: { id: Scope; label: string }[] = [
  { id: 'story', label: 'Story' }, { id: 'direction', label: 'Direction' }, { id: 'characters', label: 'Characters' },
  { id: 'timeline', label: 'Timeline' }, { id: 'info', label: 'General info' }, { id: 'title', label: 'Storybook title' },
];

export interface Edit { start: number; end: number; text: string }
interface FieldRef { key: string; scope: Scope; where: string; text: string; apply: (edits: Edit[]) => void }
interface Loaded {
  book: Book; story: DocRow | undefined; direction: DocRow | undefined; chars: Character[]; events: TimelineEvent[]; cards: InfoCard[];
  fields: FieldRef[]; touched: Set<string>;
}

const applyStr = (s: string, edits: Edit[]) => {
  let out = s;
  for (const e of [...edits].sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
};

/** Applies edits to a paragraph made of differently formatted runs. New text takes the format of the first replaced letter. */
function applyRuns(node: J, edits: Edit[]) {
  const runs = node.content ?? [];
  for (const e of [...edits].sort((a, b) => b.start - a.start)) {
    let at = 0, placed = false;
    for (const n of runs) {
      const len = typeof n.text === 'string' ? n.text.length : 1;
      const from = Math.max(e.start, at), to = Math.min(e.end, at + len);
      if (typeof n.text === 'string' && from < to) {
        n.text = n.text.slice(0, from - at) + (placed ? '' : e.text) + n.text.slice(to - at);
        placed = true;
      }
      at += len;
    }
  }
  node.content = runs.filter((n) => n.text !== '');
  if (!node.content.length) delete node.content;
}

const INLINE = (n: J) => n.type === 'text' || n.type === 'hardBreak';
function richFields(blocks: J[], key: string, scope: Scope, where: (block: number) => string, touch: () => void, out: FieldRef[]) {
  const walk = (n: J, path: string, block: number) => {
    const c = n.content;
    if (!c?.length) return;
    if (c.some(INLINE)) {
      const text = c.map((x) => (typeof x.text === 'string' ? x.text : '\n')).join('');
      out.push({ key: `${key}/${path}`, scope, get where() { return where(block); }, text, apply: (e) => { applyRuns(n, e); touch(); } });
    } else c.forEach((x, i) => walk(x, `${path}.${i}`, block));
  };
  blocks.forEach((b, i) => walk(b, String(i), i));
}

async function load(bookId: string): Promise<Loaded> {
  await flushEditor(bookId);
  const [book, story, direction, chars, events, cards] = await Promise.all([
    db.books.get(bookId), db.docs.get(storyDocId(bookId)), db.docs.get(directionDocId(bookId)),
    db.characters.where('bookId').equals(bookId).toArray(), db.events.where('bookId').equals(bookId).toArray(), db.infoCards.where('bookId').equals(bookId).toArray(),
  ]);
  const L: Loaded = { book: book!, story, direction, chars, events, cards, fields: [], touched: new Set() };
  const f = L.fields;
  const plain = (key: string, scope: Scope, where: string, text: string | undefined, set: (v: string) => void, row: string) => {
    if (text) f.push({ key, scope, where, text, apply: (e) => { set(applyStr(text, e)); L.touched.add(row); } });
  };

  const blocks = blocksOf(story?.content);
  let outline: ReturnType<typeof outlineOf> | null = null;
  richFields(blocks, 'story', 'story', (b) => {
    const e = enclosing((outline ??= outlineOf(blocks, book!)), b);
    const s = e.chapter ?? e.part ?? e.scene;
    return s ? sectionLabel(s) : 'Story';
  }, () => L.touched.add('story'), f);
  richFields(blocksOf(direction?.content), 'direction', 'direction', () => 'Direction notes', () => L.touched.add('direction'), f);

  for (const c of chars) {
    const row = 'char:' + c.id, w = `Character ${c.name || 'Unnamed'}`;
    plain(`${row}/name`, 'characters', `${w} · name`, c.name, (v) => { c.name = v; }, row);
    c.aliases.forEach((a, i) => plain(`${row}/alias${i}`, 'characters', `${w} · alternative name`, a, (v) => { c.aliases[i] = v; }, row));
    plain(`${row}/role`, 'characters', `${w} · role`, c.role, (v) => { c.role = v; }, row);
    c.traits.forEach((t, i) => plain(`${row}/trait${i}`, 'characters', `${w} · trait`, t, (v) => { c.traits[i] = v; }, row));
    plain(`${row}/visual`, 'characters', `${w} · visual traits`, c.visual, (v) => { c.visual = v; }, row);
    plain(`${row}/bio`, 'characters', `${w} · bio`, c.bio, (v) => { c.bio = v; }, row);
    c.relations.forEach((r, i) => plain(`${row}/rel${i}`, 'characters', `${w} · connection`, r.type, (v) => { r.type = v; }, row));
  }
  for (const e of events) {
    const row = 'event:' + e.id, w = `Event ${e.title || 'Untitled'}`;
    plain(`${row}/title`, 'timeline', `${w} · title`, e.title, (v) => { e.title = v; }, row);
    plain(`${row}/desc`, 'timeline', `${w} · description`, e.description, (v) => { e.description = v; }, row);
  }
  for (const c of cards) {
    const row = 'card:' + c.id, w = `Card ${c.title || 'Untitled'}`;
    plain(`${row}/title`, 'info', `${w} · title`, c.title, (v) => { c.title = v; }, row);
    richFields(blocksOf(c.content), row, 'info', () => w, () => L.touched.add(row), f);
  }
  plain('title', 'title', 'Storybook title', book!.title, (v) => { book!.title = v; }, 'title');
  return L;
}

/* ---------- hits ---------- */
export interface Hit { id: string; key: string; scope: Scope; where: string; start: number; end: number; text: string; before: string; after: string; to: string }

const L_ = '[\\p{L}\\p{M}\\p{N}_]';
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CTX = 34;
const hitOf = (f: FieldRef, start: number, end: number, to: string): Hit => ({
  id: `${f.key}@${start}`, key: f.key, scope: f.scope, where: f.where, start, end, text: f.text.slice(start, end), to,
  before: (start > CTX ? '…' : '') + f.text.slice(Math.max(0, start - CTX), start), after: f.text.slice(end, end + CTX) + (f.text.length > end + CTX ? '…' : ''),
});

/**
 * Gives the new word the capitals of the word it replaces: "Birght" → "Bright", "BIRGHT" → "BRIGHT".
 * It is written in small letters only when the found word is small while the word you typed (ref) starts with a capital.
 */
export function keepCase(from: string, to: string, ref: string): string {
  const letters = from.replace(/[^\p{L}]/gu, '');
  if (letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) return to.toUpperCase();
  const a = [...from][0] ?? '', r = [...ref][0] ?? '';
  if (a !== a.toUpperCase() && r !== r.toLowerCase()) { const [h = '', ...rest] = [...to]; return h.toLowerCase() + rest.join(''); }
  if (a !== a.toLowerCase()) { const [h = '', ...rest] = [...to]; return h.toUpperCase() + rest.join(''); }
  return to;
}

export interface FindOptions { whole: boolean; matchCase: boolean; keepCase: boolean; arabicPrefix: boolean; scopes: Set<Scope> }

export async function findText(bookId: string, query: string, to: string, o: FindOptions): Promise<Hit[]> {
  const L = await load(bookId);
  const q = esc(query.trim()).replace(/\s+/g, '\\s+');
  // attached Arabic letters (و ف ب ل ك) stay in the text; only the word after them is replaced
  const left = !o.whole ? '' : o.arabicPrefix ? `(?:(?<!${L_})|(?<=(?<!${L_})[وف]?[بلك]?))` : `(?<!${L_})`;
  const re = new RegExp(`${left}${q}${o.whole ? `(?!${L_})` : ''}`, 'gu' + (o.matchCase ? '' : 'i'));
  const hits: Hit[] = [];
  for (const f of L.fields) {
    if (!o.scopes.has(f.scope)) continue;
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(f.text))) {
      if (!m[0]) { re.lastIndex++; continue; }
      const rep = o.keepCase ? keepCase(m[0], to, query.trim()) : to;
      if (rep !== m[0]) hits.push(hitOf(f, m.index, m.index + m[0].length, rep));
    }
  }
  return hits;
}

/* ---------- misspellings ---------- */
/** Edit distance (changed, missing and extra letters each count 1); gives up above max. */
export function distance(a: string[], b: string[], max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
/** Exactly two letters of the word traded places (next to each other or not). */
export function isSwap(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const d: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { d.push(i); if (d.length > 2) return false; }
  return d.length === 2 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]];
}

export interface Miss { word: string; kind: 'swapped' | number; hits: Hit[] }
export const MAX_GROUPS = 500;

export async function findMisspellings(bookId: string, word: string, max: number, o: { swapped: boolean; keepCase: boolean; scopes: Set<Scope> }): Promise<{ groups: Miss[]; cut: number }> {
  const L = await load(bookId);
  const right = [...word.trim().normalize('NFC').toLowerCase()];
  const target = right.join('');
  const verdict = new Map<string, 'swapped' | number | null>();
  const groups = new Map<string, Miss>();
  for (const f of L.fields) {
    if (!o.scopes.has(f.scope)) continue;
    for (const m of f.text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*/gu)) {
      const w = m[0], k = w.toLowerCase();
      let v = verdict.get(k);
      if (v === undefined) {
        const c = [...k.normalize('NFC')];
        const d = c.join('') === target ? 0 : distance(c, right, max);
        v = d === 0 ? null : o.swapped && isSwap(c, right) ? 'swapped' : d <= max ? d : null;
        verdict.set(k, v);
      }
      if (v === null) continue;
      let g = groups.get(k);
      if (!g) groups.set(k, (g = { word: w, kind: v, hits: [] }));
      g.hits.push(hitOf(f, m.index, m.index + w.length, o.keepCase ? keepCase(w, word.trim(), word.trim()) : word.trim()));
    }
  }
  const rank = (g: Miss) => (g.kind === 'swapped' ? 0 : g.kind);
  const all = [...groups.values()].sort((a, b) => rank(a) - rank(b) || b.hits.length - a.hits.length || a.word.localeCompare(b.word));
  return { groups: all.slice(0, MAX_GROUPS), cut: Math.max(0, all.length - MAX_GROUPS) };
}

/* ---------- replacing ---------- */
export interface Done { count: number; skipped: number; undo: () => Promise<void> }

/** Replaces the chosen hits. Text that changed since the search is skipped. Call inside runExclusive (editors closed). */
export async function replaceHits(bookId: string, hits: Hit[], note: string): Promise<Done> {
  const before = await load(bookId); // untouched copy for Undo
  const L = await load(bookId);
  const byKey = new Map<string, Hit[]>();
  for (const h of hits) byKey.set(h.key, [...(byKey.get(h.key) ?? []), h]);
  let count = 0;
  for (const f of L.fields) {
    const list = byKey.get(f.key)?.filter((h) => f.text.slice(h.start, h.end) === h.text);
    if (!list?.length) continue;
    f.apply(list.map((h) => ({ start: h.start, end: h.end, text: h.to })));
    count += list.length;
  }
  for (const c of L.chars) if (L.touched.has('char:' + c.id)) { // two spellings may have become the same name
    const seen = new Set([c.name.trim().toLowerCase()]);
    c.aliases = c.aliases.filter((a) => { const k = a.trim().toLowerCase(); return k && !seen.has(k) && !!seen.add(k); });
  }
  await write(L, L.touched, 'replace', note);
  return { count, skipped: hits.length - count, undo: () => write(before, L.touched, 'restore', `Undo: ${note}`) };
}

async function write(L: Loaded, touched: Set<string>, kind: 'replace' | 'restore', note: string) {
  const now = Date.now(), id = L.book.id;
  await db.transaction('rw', [db.books, db.docs, db.characters, db.events, db.infoCards], async () => {
    if (touched.has('direction') && L.direction) await db.docs.put({ ...L.direction, updatedAt: now });
    for (const c of L.chars) if (touched.has('char:' + c.id)) await db.characters.put({ ...c, updatedAt: now });
    for (const e of L.events) if (touched.has('event:' + e.id)) await db.events.put({ ...e, updatedAt: now });
    for (const c of L.cards) if (touched.has('card:' + c.id)) await db.infoCards.put({ ...c, updatedAt: now });
    if (touched.size) await db.books.update(id, { updatedAt: now, ...(touched.has('title') ? { title: L.book.title } : {}) });
  });
  if (touched.has('story') && L.story) await replaceStory(L.book, L.story.content, kind, note);
}
