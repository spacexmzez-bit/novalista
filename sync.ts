import {
  db, defaultsFor, directionDocId, storyDocId, uid,
  type Book, type Character, type InfoCard, type TimelineEvent, type Block, type Snapshot, type LogEntry,
} from './db';
import { flushEditor, prune } from './history';

/* ---------- Config ---------- */
export interface SyncConfig { url: string; passcode: string }

export async function getConfig(): Promise<SyncConfig | null> {
  const r = await db.meta.get('sync');
  const v = r?.value as SyncConfig | undefined;
  return v?.url && v?.passcode ? v : null;
}
export const setConfig = (c: SyncConfig) => db.meta.put({ key: 'sync', value: { url: c.url.trim().replace(/\/+$/, ''), passcode: c.passcode } });
export const clearConfig = () => db.meta.delete('sync');

export class SyncError extends Error {
  constructor(message: string, public status = 0, public data: Record<string, unknown> = {}) { super(message); }
}

async function api(cfg: SyncConfig, path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(cfg.url + path, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${cfg.passcode}` } });
  } catch {
    throw new SyncError('Cannot reach the server. Check the address, your connection, and that ALLOWED_ORIGIN on the Worker is exactly this site’s address.');
  }
  if (res.ok) return res;
  let data: Record<string, unknown> = {};
  try { data = await res.json(); } catch { /* not json */ }
  const msg = res.status === 401 ? 'Wrong passcode.' : String(data.error ?? `Server error ${res.status}`);
  throw new SyncError(msg, res.status, data);
}

/* ---------- Remote listing ---------- */
export interface RemoteBook { id: string; title: string; category: string; updatedAt: number; rev: string; bytes: number }

export async function testConnection(cfg: SyncConfig) { await api(cfg, '/ping'); }
export async function listRemote(cfg: SyncConfig): Promise<RemoteBook[]> { return (await api(cfg, '/books')).json(); }
export async function deleteRemote(cfg: SyncConfig, id: string) {
  await api(cfg, `/book/${id}`, { method: 'DELETE' });
  await db.syncState.delete(id);
}

/* ---------- Status ---------- */
export type SyncKind = 'synced' | 'push' | 'pull' | 'conflict' | 'local-only' | 'remote-only';
export interface SyncRow {
  id: string;
  title: string;
  kind: SyncKind;
  local: Book | null;
  remote: RemoteBook | null;
}

export function computeRows(books: Book[], remote: RemoteBook[], states: Map<string, { rev: string; localUpdatedAt: number }>): SyncRow[] {
  const rIds = new Map(remote.map((r) => [r.id, r]));
  const rows: SyncRow[] = [];
  for (const b of books) {
    const r = rIds.get(b.id) ?? null;
    const st = states.get(b.id);
    const dirty = !st || b.updatedAt > st.localUpdatedAt;
    let kind: SyncKind;
    if (!r) kind = 'local-only';
    else if (!st) kind = 'conflict'; // exists on both sides but this device never synced it
    else if (r.rev === st.rev) kind = dirty ? 'push' : 'synced';
    else kind = dirty ? 'conflict' : 'pull';
    rows.push({ id: b.id, title: b.title, kind, local: b, remote: r });
  }
  for (const r of remote) if (!books.some((b) => b.id === r.id)) rows.push({ id: r.id, title: r.title, kind: 'remote-only', local: null, remote: r });
  return rows;
}

/* ---------- Chunking ---------- */
const CHUNK = 400_000; // characters per chunk (the Worker accepts up to 450 000)

export function splitChunks(s: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    let end = Math.min(s.length, i + CHUNK);
    // never cut between the two halves of an emoji / surrogate pair
    if (end < s.length) { const c = s.charCodeAt(end - 1); if (c >= 0xd800 && c <= 0xdbff) end--; }
    out.push(s.slice(i, end));
    i = end;
  }
  return out.length ? out : [''];
}

interface MainPart { v: 1; book: Book; story: unknown; direction: unknown; characters: Character[]; events: TimelineEvent[]; infoCards: InfoCard[] }
interface HistPart { blocks: Block[]; snapshots: Snapshot[]; log: LogEntry[] }

export type Progress = (msg: string) => void;

/* ---------- Push ---------- */
export async function pushBook(cfg: SyncConfig, bookId: string, opts: { force?: boolean; onProgress?: Progress } = {}) {
  const say = opts.onProgress ?? (() => {});
  await flushEditor(bookId);
  say('Reading local data…');
  const book = await db.books.get(bookId);
  if (!book) throw new SyncError('Storybook not found on this device.');
  const [story, direction, characters, events, infoCards, cover, blocks, snapshots, log, state] = await Promise.all([
    db.docs.get(storyDocId(bookId)), db.docs.get(directionDocId(bookId)),
    db.characters.where('bookId').equals(bookId).toArray(),
    db.events.where('bookId').equals(bookId).toArray(),
    db.infoCards.where('bookId').equals(bookId).toArray(),
    db.covers.get(bookId),
    db.blocks.where('bookId').equals(bookId).toArray(),
    db.snapshots.where('bookId').equals(bookId).toArray(),
    db.log.where('bookId').equals(bookId).toArray(),
    db.syncState.get(bookId),
  ]);
  const main: MainPart = { v: 1, book, story: story?.content ?? null, direction: direction?.content ?? null, characters, events, infoCards };
  const hist: HistPart = { blocks, snapshots, log };
  const parts = {
    main: splitChunks(JSON.stringify(main)),
    hist: splitChunks(JSON.stringify(hist)),
    cover: cover?.data ? splitChunks(cover.data) : [],
  };
  const rev = uid() + uid();
  const total = parts.main.length + parts.hist.length + parts.cover.length;
  let done = 0;
  for (const kind of ['main', 'hist', 'cover'] as const) {
    for (let i = 0; i < parts[kind].length; i++) {
      say(`Uploading ${++done} of ${total}…`);
      await api(cfg, `/chunk/${bookId}/${rev}/${kind}/${i}`, { method: 'PUT', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: parts[kind][i] });
    }
  }
  say('Finishing…');
  const bytes = [...parts.main, ...parts.hist, ...parts.cover].reduce((s, c) => s + c.length, 0);
  await api(cfg, `/commit/${bookId}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rev, baseRev: state?.rev ?? null, force: !!opts.force, title: book.title, category: book.category, updatedAt: book.updatedAt,
      parts: { main: parts.main.length, hist: parts.hist.length, cover: parts.cover.length }, bytes,
    }),
  });
  await db.syncState.put({ bookId, rev, localUpdatedAt: book.updatedAt, syncedAt: Date.now() });
}

/* ---------- Pull ---------- */
async function readKind(cfg: SyncConfig, id: string, rev: string, kind: string, n: number, say: Progress, label: string) {
  let s = '';
  for (let i = 0; i < n; i++) {
    say(`${label} (${i + 1}/${n})…`);
    s += await (await api(cfg, `/chunk/${id}/${rev}/${kind}/${i}`)).text();
  }
  return s;
}

/** Downloads a storybook and makes this device's copy identical to the server's (history is merged, never lost). */
export async function pullBook(cfg: SyncConfig, bookId: string, opts: { onProgress?: Progress } = {}) {
  const say = opts.onProgress ?? (() => {});
  say('Checking the server…');
  const man = await (await api(cfg, `/book/${bookId}`)).json() as { rev: string; parts: { main: number; hist: number; cover: number } };
  const main = JSON.parse(await readKind(cfg, bookId, man.rev, 'main', man.parts.main, say, 'Downloading story')) as MainPart;
  const hist = JSON.parse(await readKind(cfg, bookId, man.rev, 'hist', man.parts.hist, say, 'Downloading history')) as HistPart;
  const cover = man.parts.cover ? await readKind(cfg, bookId, man.rev, 'cover', man.parts.cover, say, 'Downloading cover') : null;
  if (!main?.book || main.book.id !== bookId) throw new SyncError('The server data is damaged or belongs to another storybook.');
  say('Saving…');
  const book = defaultsFor(main.book);
  book.id = bookId;
  const now = Date.now();
  await db.transaction('rw', [db.books, db.docs, db.characters, db.events, db.infoCards, db.covers, db.blocks, db.snapshots, db.log, db.syncState], async () => {
    for (const t of [db.docs, db.characters, db.events, db.infoCards] as unknown as { where: (k: string) => { equals: (v: string) => { delete: () => Promise<number> } } }[]) {
      await t.where('bookId').equals(bookId).delete();
    }
    await db.books.put(book);
    await db.docs.bulkPut([
      { id: storyDocId(bookId), bookId, content: main.story ?? null, updatedAt: book.updatedAt },
      { id: directionDocId(bookId), bookId, content: main.direction ?? null, updatedAt: book.updatedAt },
    ]);
    if (main.characters?.length) await db.characters.bulkPut(main.characters.map((c) => ({ ...c, bookId })));
    if (main.events?.length) await db.events.bulkPut(main.events.map((e) => ({ ...e, bookId })));
    if (main.infoCards?.length) await db.infoCards.bulkPut(main.infoCards.map((c) => ({ ...c, bookId })));
    if (cover) await db.covers.put({ bookId, data: cover, updatedAt: book.updatedAt }); else await db.covers.delete(bookId);
    // history: union of both devices, then the usual 8-day pruning
    if (hist?.blocks?.length) await db.blocks.bulkPut(hist.blocks.map((b) => ({ ...b, bookId })));
    if (hist?.snapshots?.length) await db.snapshots.bulkPut(hist.snapshots.map((s) => ({ ...s, bookId })));
    if (hist?.log?.length) await db.log.bulkPut(hist.log.map((l) => ({ ...l, bookId })));
    await db.syncState.put({ bookId, rev: man.rev, localUpdatedAt: book.updatedAt, syncedAt: now });
  });
  await prune(bookId);
}
