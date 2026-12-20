import { db, storyDocId, uid, type Book, type LogEntry, type SnapKind, type Snapshot } from './db';
import { docFromJSON } from './extensions';
import { enclosing, getOutline, sectionLabel } from './outline';

/** History keeps every editing session of the last KEEP_DAYS days that had edits. */
export const KEEP_DAYS = 8;
export const SESSION_IDLE_MS = 90_000;

export const dayOf = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// cyrb53 — fast 53-bit string hash
function cyrb53(str: string, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

type J = { type?: string; text?: string; content?: J[]; attrs?: Record<string, unknown> };

export function textOf(n: J | null | undefined): string {
  if (!n) return '';
  if (typeof n.text === 'string') return n.text;
  const parts = (n.content ?? []).map(textOf);
  return n.type === 'doc' || n.type === 'bulletList' || n.type === 'orderedList' || n.type === 'listItem' ? parts.join('\n') : parts.join('');
}

export const WORD_RE = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
const wordsIn = (s: string) => s.match(WORD_RE) ?? [];

function topBlocks(doc: unknown): J[] {
  const d = doc as J | null;
  return d && Array.isArray(d.content) ? d.content : [];
}

const blockHash = (json: J) => cyrb53(JSON.stringify(json)) + '.' + JSON.stringify(json).length.toString(36);

function freq(texts: string[]) {
  const m = new Map<string, number>();
  for (const t of texts) for (const w of wordsIn(t)) { const k = w.toLowerCase(); m.set(k, (m.get(k) ?? 0) + 1); }
  return m;
}

async function lastSnapshot(bookId: string): Promise<Snapshot | undefined> {
  return db.snapshots.where('[bookId+at]').between([bookId, -Infinity], [bookId, Infinity]).last();
}

export async function hasHistory(bookId: string) {
  return (await db.snapshots.where('bookId').equals(bookId).count()) > 0;
}

/**
 * Records a version of the story. Stores only blocks that are not already stored.
 * Returns null when nothing changed since the last snapshot (unless force).
 */
export async function recordSnapshot(book: Book, docJSON: unknown, kind: SnapKind, note = '', force = false): Promise<Snapshot | null> {
  const blocks = topBlocks(docJSON);
  const hashes = blocks.map(blockHash);
  const prev = await lastSnapshot(book.id);
  if (prev && !force && prev.hashes.length === hashes.length && prev.hashes.every((h, i) => h === hashes[i])) return null;

  const prevSet = new Set(prev?.hashes ?? []);
  const newSet = new Set(hashes);
  const addedIdx = hashes.map((h, i) => (prevSet.has(h) ? -1 : i)).filter((i) => i >= 0);
  const removedHashes = [...prevSet].filter((h) => !newSet.has(h));

  const removedRows = removedHashes.length ? await db.blocks.bulkGet(removedHashes.map((h) => `${book.id}:${h}`)) : [];
  const oldF = freq(removedRows.map((r) => r?.text ?? ''));
  const newF = freq(addedIdx.map((i) => textOf(blocks[i])));
  let added = 0, removed = 0;
  for (const [w, n] of newF) added += Math.max(0, n - (oldF.get(w) ?? 0));
  for (const [w, n] of oldF) removed += Math.max(0, n - (newF.get(w) ?? 0));

  // which parts / chapters changed
  const sections = new Set<string>();
  const pm = docFromJSON(docJSON);
  if (pm && addedIdx.length && kind !== 'baseline') {
    const outline = getOutline(pm, book);
    const want = new Set(addedIdx);
    let i = 0;
    pm.forEach((_n, pos) => {
      if (want.has(i)) {
        const e = enclosing(outline, pos);
        const s = e.chapter ?? e.part ?? e.scene;
        sections.add(s ? sectionLabel(s) : 'Before first heading');
      }
      i++;
    });
  }
  const words = blocks.reduce((s, b) => s + wordsIn(textOf(b)).length, 0);

  const now = Date.now();
  const snap: Snapshot = { id: uid(), bookId: book.id, at: now, day: dayOf(now), hashes, words };
  const entry: LogEntry = {
    id: uid(), bookId: book.id, at: now, day: snap.day, kind, added, removed, words,
    sections: [...sections].slice(0, 12), note, sessions: 1, collapsed: false, snapshotId: snap.id,
  };
  await db.transaction('rw', db.blocks, db.snapshots, db.log, async () => {
    const ids = hashes.map((h) => `${book.id}:${h}`);
    const existing = await db.blocks.bulkGet(ids);
    const toAdd = ids.flatMap((id, i) => (existing[i] ? [] : [{ id, bookId: book.id, json: blocks[i], text: textOf(blocks[i]) }]));
    const seen = new Set<string>();
    await db.blocks.bulkPut(toAdd.filter((b) => (seen.has(b.id) ? false : (seen.add(b.id), true))));
    await db.snapshots.add(snap);
    await db.log.add(entry);
  });
  await prune(book.id);
  return snap;
}

/** Keeps snapshots of the last KEEP_DAYS days that had edits, removes unused blocks, collapses old log lines per day. */
export async function prune(bookId: string) {
  const snaps = await db.snapshots.where('bookId').equals(bookId).toArray();
  const days = [...new Set(snaps.map((s) => s.day))].sort().reverse();
  const keep = new Set(days.slice(0, KEEP_DAYS));
  const drop = snaps.filter((s) => !keep.has(s.day));
  const kept = snaps.filter((s) => keep.has(s.day));
  await db.transaction('rw', db.blocks, db.snapshots, db.log, async () => {
    if (drop.length) {
      await db.snapshots.bulkDelete(drop.map((s) => s.id));
      const used = new Set(kept.flatMap((s) => s.hashes.map((h) => `${bookId}:${h}`)));
      const all = await db.blocks.where('bookId').equals(bookId).primaryKeys();
      await db.blocks.bulkDelete(all.filter((k) => !used.has(k)));
    }
    // collapse log entries of days that no longer have snapshots
    const old = (await db.log.where('bookId').equals(bookId).toArray()).filter((e) => !keep.has(e.day) && !e.collapsed);
    if (!old.length) return;
    const byDay = new Map<string, LogEntry[]>();
    for (const e of old) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
    const existingCollapsed = (await db.log.where('bookId').equals(bookId).toArray()).filter((e) => e.collapsed);
    for (const [day, list] of byDay) {
      const prior = existingCollapsed.find((e) => e.day === day);
      const all = prior ? [prior, ...list] : list;
      all.sort((a, b) => a.at - b.at);
      const merged: LogEntry = {
        id: prior?.id ?? uid(), bookId, day, at: all[all.length - 1].at, kind: 'session',
        added: all.reduce((s, e) => s + e.added, 0),
        removed: all.reduce((s, e) => s + e.removed, 0),
        words: all[all.length - 1].words,
        sections: [...new Set(all.flatMap((e) => e.sections))].slice(0, 12),
        note: '', sessions: all.reduce((s, e) => s + e.sessions, 0), collapsed: true, snapshotId: null,
      };
      await db.log.bulkDelete(list.map((e) => e.id));
      await db.log.put(merged);
    }
  });
}

export async function snapshotDoc(snap: Snapshot): Promise<unknown> {
  const rows = await db.blocks.bulkGet(snap.hashes.map((h) => `${snap.bookId}:${h}`));
  const content = rows.filter(Boolean).map((r) => r!.json);
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

/* ---------- Coordination with an open story editor ---------- */
const flushers = new Map<string, () => Promise<void>>();
const reloaders = new Map<string, () => void>();
export const registerEditor = (bookId: string, flush: () => Promise<void>) => { flushers.set(bookId, flush); return () => { if (flushers.get(bookId) === flush) flushers.delete(bookId); }; };
export const registerReloader = (bookId: string, fn: () => void) => { reloaders.set(bookId, fn); return () => { if (reloaders.get(bookId) === fn) reloaders.delete(bookId); }; };
/** Saves the open editor (if any) and closes its editing session. */
export const flushEditor = async (bookId: string) => { await flushers.get(bookId)?.(); };
/** Makes an open story editor reload its content from the database. */
export const reloadEditor = (bookId: string) => reloaders.get(bookId)?.();

/**
 * Replaces the story text safely: saves the open editor, records the current version,
 * writes the new content, records it, and reloads the editor.
 */
export async function replaceStory(book: Book, content: unknown, kind: SnapKind, note: string) {
  await flushEditor(book.id);
  const cur = await db.docs.get(storyDocId(book.id));
  if (cur?.content) await recordSnapshot(book, cur.content, 'session');
  const now = Date.now();
  await db.docs.put({ id: storyDocId(book.id), bookId: book.id, content, updatedAt: now });
  await db.books.update(book.id, { updatedAt: now });
  await recordSnapshot(book, content, kind, note, true);
  reloadEditor(book.id);
}

export async function restoreSnapshot(book: Book, snap: Snapshot) {
  const content = await snapshotDoc(snap);
  await replaceStory(book, content, 'restore', `Restored version from ${new Date(snap.at).toLocaleString()}`);
}
