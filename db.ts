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

export interface Book {
  id: string;
  title: string;
  language: string;        // BCP-47 code: 'ar', 'en', ...
  dir: 'rtl' | 'ltr';
  bodyLevel: Level;        // body text uses this heading size and is never structural
  roles: Record<Level, Role>;
  calendar: CalendarDef;
  gapFactor: number;       // dashed timeline gap when gap > gapFactor × median gap
  sectionTimes: Record<string, SDate>; // heading sid -> time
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
  constructor() {
    super('storybook-db');
    this.version(1).stores({
      books: 'id, updatedAt',
      docs: 'id, bookId',
      characters: 'id, bookId',
      events: 'id, bookId',
      infoCards: 'id, bookId, parentId',
    });
  }
}

export const db = new StoryDB();

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36))
    .replace(/-/g, '').slice(0, 16);

export const storyDocId = (bookId: string) => `story:${bookId}`;
export const directionDocId = (bookId: string) => `dir:${bookId}`;

/** Marks the book as modified (used later by sync). */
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

export async function createBook(title: string, language: string, calendarType: 'gregorian' | 'custom') {
  const id = uid();
  const now = Date.now();
  const book: Book = {
    id,
    title: title.trim() || 'Untitled',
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
    await db.docs.add({ id: storyDocId(id), bookId: id, content: null, updatedAt: now });
    await db.docs.add({ id: directionDocId(id), bookId: id, content: null, updatedAt: now });
  });
  return id;
}

export async function deleteBook(bookId: string) {
  await db.transaction('rw', [db.books, db.docs, db.characters, db.events, db.infoCards], async () => {
    await db.books.delete(bookId);
    await db.docs.where('bookId').equals(bookId).delete();
    await db.characters.where('bookId').equals(bookId).delete();
    await db.events.where('bookId').equals(bookId).delete();
    await db.infoCards.where('bookId').equals(bookId).delete();
  });
}

/** Effective role of a heading level (the body level is never structural). */
export const roleOf = (book: Book, level: number): Role =>
  level === book.bodyLevel ? 'none' : (book.roles[level as Level] ?? 'none');

export const ROLE_RANK: Record<Role, number> = { part: 0, chapter: 1, scene: 2, none: 9 };
