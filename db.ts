import Dexie, { type Table } from 'dexie';

export type Role = 'part' | 'chapter' | 'scene' | 'none';
export type Level = 1 | 2 | 3 | 4 | 5 | 6;

/** A story date. Month and day are optional (year-only / month-only dates). Month is 1-based. */
export interface SDate { y: number; m?: number; d?: number }

export interface CustomMonth { name: string; days: number }
export interface CalendarDef {
  type: 'gregorian' | 'custom';
  months: CustomMonth[]; // used when type === 'custom'
  era: string;           // label appended to years, e.g. "AE"
}

/** Where the Story tab splits the text into separately opened sections. */
export type SplitBy = 'auto' | 'part' | 'chapter' | 'scene' | 'off';

export interface Book {
  id: string;
  title: string;
  category: string;        // 'Uncategorized' by default
  language: string;        // BCP-47 code: 'ar', 'en', ...
  dir: 'rtl' | 'ltr';
  bodyLevel: Level;        // body text uses this heading size and is never structural
  roles: Record<Level, Role>;
  calendar: CalendarDef;
  gapFactor: number;       // dashed timeline gap when gap > gapFactor × median gap
  sectionTimes: Record<string, SDate>; // heading sid -> time
  splitBy?: SplitBy;       // missing = 'auto'
  createdAt: number;
  updatedAt: number;
}

export interface DocRow { id: string; bookId: string; content: unknown; updatedAt: number }

export interface Relation { targetId: string; type: string }
export interface Character {
  id: string;
  bookId: string;
  name: string;
  aliases: string[];
  role: string;
  visual: string;
  traits: string[];
  bio: string;
  relations: Relation[];
  linksEnabled: boolean;
  color: string;
  order: number;
  updatedAt: number;
}

export interface TimelineEvent {
  id: string;
  bookId: string;
  title: string;
  description: string;
  date: SDate;
  linkedSid: string | null;
  color: string;
  order: number;
  updatedAt: number;
}

export interface Cover { bookId: string; data: string; updatedAt: number } // data = JPEG data URL

/** A stored top-level block (paragraph, heading, list…) of a story version, shared by every snapshot that contains it. */
export interface Block { id: string; bookId: string; json: unknown; text: string }

export type SnapKind = 'baseline' | 'session' | 'restore' | 'import' | 'replace';
export interface Snapshot {
  id: string;
  bookId: string;
  at: number;
  day: string;          // local YYYY-MM-DD
  hashes: string[];     // ordered block hashes = the full story at that moment
  words: number;
}
export interface LogEntry {
  id: string;
  bookId: string;
  at: number;
  day: string;
  kind: SnapKind;
  added: number;
  removed: number;
  words: number;        // total words after the change
  sections: string[];   // labels of changed parts/chapters
  note: string;
  sessions: number;     // >1 when older entries were collapsed into one per day
  collapsed: boolean;
  snapshotId: string | null;
}

/** Key/value settings of this device (sync server address and passcode). */
export interface MetaRow { key: string; value: unknown }
/** What this device knew about a storybook the last time it synced. */
export interface SyncState { bookId: string; rev: string; localUpdatedAt: number; syncedAt: number }

export interface InfoCard {
  id: string;
  bookId: string;
  parentId: string | null;
  title: string;
  content: unknown;
  order: number;
  updatedAt: number;
}

class StoryDB extends Dexie {
  books!: Table<Book, string>;
  docs!: Table<DocRow, string>;
  characters!: Table<Character, string>;
  events!: Table<TimelineEvent, string>;
  infoCards!: Table<InfoCard, string>;
  covers!: Table<Cover, string>;
  blocks!: Table<Block, string>;
  snapshots!: Table<Snapshot, string>;
  log!: Table<LogEntry, string>;
  meta!: Table<MetaRow, string>;
  syncState!: Table<SyncState, string>;
  constructor() {
    super('storybook-db');
    this.version(1).stores({
      books: 'id, updatedAt',
      docs: 'id, bookId',
      characters: 'id, bookId',
      events: 'id, bookId',
      infoCards: 'id, bookId, parentId',
    });
    this.version(2)
      .stores({
        covers: 'bookId',
        blocks: 'id, bookId',
        snapshots: 'id, bookId, [bookId+at]',
        log: 'id, bookId, [bookId+at]',
      })
      .upgrade((tx) =>
        tx.table('books').toCollection().modify((b: Book) => {
          if (!b.category) b.category = DEFAULT_CATEGORY;
        }),
      );
    this.version(3).stores({ meta: 'key', syncState: 'bookId' });
  }
}

export const db = new StoryDB();

export const DEFAULT_CATEGORY = 'Uncategorized';

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36))
    .replace(/-/g, '').slice(0, 16);

export const storyDocId = (bookId: string) => `story:${bookId}`;
export const directionDocId = (bookId: string) => `dir:${bookId}`;

/** Marks the book as modified (sync compares this with the time of the last sync). */
export const touchBook = (bookId: string) => db.books.update(bookId, { updatedAt: Date.now() });

export const RTL_LANGS = ['ar', 'fa', 'ur', 'he', 'ps', 'ku', 'yi'];
export const LANGUAGES: { code: string; name: string }[] = [
  { code: 'ar', name: 'Arabic' },
  { code: 'en', name: 'English' },
  { code: 'fr', name: 'French' },
  { code: 'es', name: 'Spanish' },
  { code: 'de', name: 'German' },
  { code: 'tr', name: 'Turkish' },
  { code: 'fa', name: 'Persian' },
  { code: 'ur', name: 'Urdu' },
  { code: 'he', name: 'Hebrew' },
  { code: 'it', name: 'Italian' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'ru', name: 'Russian' },
];

export const defaultCustomMonths = (): CustomMonth[] =>
  Array.from({ length: 12 }, (_, i) => ({ name: `Month ${i + 1}`, days: 30 }));

export async function createBook(title: string, language: string, calendarType: 'gregorian' | 'custom', category = DEFAULT_CATEGORY, content: unknown = null) {
  const id = uid();
  const now = Date.now();
  const book: Book = {
    id,
    title: title.trim() || 'Untitled',
    category: category.trim() || DEFAULT_CATEGORY,
    language,
    dir: RTL_LANGS.includes(language) ? 'rtl' : 'ltr',
    bodyLevel: 4,
    roles: { 1: 'part', 2: 'chapter', 3: 'scene', 4: 'none', 5: 'none', 6: 'none' },
    calendar: { type: calendarType, months: defaultCustomMonths(), era: '' },
    gapFactor: 3,
    sectionTimes: {},
    createdAt: now,
    updatedAt: now,
  };
  await db.transaction('rw', db.books, db.docs, async () => {
    await db.books.add(book);
    await db.docs.add({ id: storyDocId(id), bookId: id, content, updatedAt: now });
    await db.docs.add({ id: directionDocId(id), bookId: id, content: null, updatedAt: now });
  });
  return id;
}

export async function deleteBook(bookId: string) {
  await db.transaction('rw', [db.books, db.docs, db.characters, db.events, db.infoCards, db.covers, db.blocks, db.snapshots, db.log, db.syncState], async () => {
    await db.books.delete(bookId);
    await db.syncState.delete(bookId);
    await db.covers.delete(bookId);
    for (const t of [db.docs, db.characters, db.events, db.infoCards, db.blocks, db.snapshots, db.log] as Table<{ bookId: string }, string>[]) {
      await t.where('bookId').equals(bookId).delete();
    }
  });
}

/* ---------- Full backup / clone ---------- */
export const BACKUP_FORMAT = 'storybook-backup-v1';
export interface BackupData {
  format: typeof BACKUP_FORMAT;
  exportedAt: string;
  book: Book;
  story: unknown;
  direction: unknown;
  characters: Character[];
  events: TimelineEvent[];
  infoCards: InfoCard[];
  cover: string | null;
}

export async function dumpBook(bookId: string): Promise<BackupData> {
  const book = await db.books.get(bookId);
  if (!book) throw new Error('Storybook not found');
  const [story, direction, characters, events, infoCards, cover] = await Promise.all([
    db.docs.get(storyDocId(bookId)),
    db.docs.get(directionDocId(bookId)),
    db.characters.where('bookId').equals(bookId).toArray(),
    db.events.where('bookId').equals(bookId).toArray(),
    db.infoCards.where('bookId').equals(bookId).toArray(),
    db.covers.get(bookId),
  ]);
  return {
    format: BACKUP_FORMAT, exportedAt: new Date().toISOString(), book,
    story: story?.content ?? null, direction: direction?.content ?? null,
    characters, events, infoCards, cover: cover?.data ?? null,
  };
}

/** Inserts a dumped storybook as a NEW storybook (new ids everywhere). Used by Clone and backup restore. */
export async function insertBookData(d: BackupData, title: string): Promise<string> {
  const id = uid();
  const now = Date.now();
  const charIds = new Map(d.characters.map((c) => [c.id, uid()]));
  const cardIds = new Map(d.infoCards.map((c) => [c.id, uid()]));
  const book: Book = {
    ...defaultsFor(d.book),
    id, title, createdAt: now, updatedAt: now,
  };
  await db.transaction('rw', [db.books, db.docs, db.characters, db.events, db.infoCards, db.covers], async () => {
    await db.books.add(book);
    await db.docs.add({ id: storyDocId(id), bookId: id, content: d.story ?? null, updatedAt: now });
    await db.docs.add({ id: directionDocId(id), bookId: id, content: d.direction ?? null, updatedAt: now });
    await db.characters.bulkAdd(d.characters.map((c) => ({
      ...c, id: charIds.get(c.id)!, bookId: id, updatedAt: now,
      relations: (c.relations ?? []).filter((r) => charIds.has(r.targetId)).map((r) => ({ ...r, targetId: charIds.get(r.targetId)! })),
    })));
    await db.events.bulkAdd(d.events.map((e) => ({ ...e, id: uid(), bookId: id, updatedAt: now })));
    await db.infoCards.bulkAdd(d.infoCards.map((c) => ({
      ...c, id: cardIds.get(c.id)!, bookId: id, updatedAt: now,
      parentId: c.parentId && cardIds.has(c.parentId) ? cardIds.get(c.parentId)! : null,
    })));
    if (d.cover) await db.covers.put({ bookId: id, data: d.cover, updatedAt: now });
  });
  return id;
}

/** Fills fields missing from older or hand-made book objects. */
export function defaultsFor(b: Partial<Book>): Book {
  const lang = b.language || 'en';
  return {
    id: b.id ?? uid(),
    title: b.title || 'Untitled',
    category: b.category || DEFAULT_CATEGORY,
    language: lang,
    dir: b.dir ?? (RTL_LANGS.includes(lang) ? 'rtl' : 'ltr'),
    bodyLevel: b.bodyLevel ?? 4,
    roles: b.roles ?? { 1: 'part', 2: 'chapter', 3: 'scene', 4: 'none', 5: 'none', 6: 'none' },
    calendar: b.calendar ?? { type: 'gregorian', months: defaultCustomMonths(), era: '' },
    gapFactor: b.gapFactor ?? 3,
    sectionTimes: b.sectionTimes ?? {},
    splitBy: b.splitBy ?? 'auto',
    createdAt: b.createdAt ?? Date.now(),
    updatedAt: b.updatedAt ?? Date.now(),
  };
}

export async function cloneBook(bookId: string) {
  const d = await dumpBook(bookId);
  return insertBookData(d, `${d.book.title} (copy)`);
}

export const isRTLText = (s: string) => {
  const ar = (s.match(/[\u0590-\u08FF]/g) ?? []).length;
  const lat = (s.match(/[A-Za-z]/g) ?? []).length;
  return ar > lat;
};

/** Effective role of a heading level (the body level is never structural). */
export const roleOf = (book: Book, level: number): Role =>
  level === book.bodyLevel ? 'none' : (book.roles[level as Level] ?? 'none');

export const ROLE_RANK: Record<Role, number> = { part: 0, chapter: 1, scene: 2, none: 9 };
