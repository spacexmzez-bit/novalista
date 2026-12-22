import { ROLE_RANK, uid, type Book, type Role } from './db';
import { blockWords, sectionLabel, type J, type Section } from './outline';

/** One separately opened piece of the story: blocks[start] … blocks[end - 1]. */
export interface Page {
  key: string;
  start: number;
  end: number;
  label: string;
  group: string | null; // the part it belongs to
  depth: number;
  words: number;
}

const MAX_WORDS = 15000; // a section longer than this is opened in several pieces

const isBlank = (b: J) => b.type === 'paragraph' && !b.content?.length;

/** Every heading needs its own id: adds missing ones and renews duplicates. Returns the same array when nothing changed. */
export function ensureSids(blocks: J[]): J[] {
  const seen = new Set<string>();
  let changed = false;
  const out = blocks.map((b) => {
    if (b.type !== 'heading') return b;
    let sid = b.attrs?.sid as string | null | undefined;
    let r = b;
    if (!sid || seen.has(sid)) { sid = uid(); changed = true; r = { ...b, attrs: { ...b.attrs, sid } }; }
    seen.add(sid);
    return r;
  });
  return changed ? out : blocks;
}

function splitRank(book: Book, outline: Section[]): number {
  const by = book.splitBy ?? 'auto';
  if (by === 'off') return -1;
  if (by !== 'auto') return ROLE_RANK[by];
  // chapters if the story has them, otherwise whatever separators it does have
  for (const r of ['chapter', 'part', 'scene'] as Role[]) if (outline.some((s) => s.role === r)) return ROLE_RANK[r];
  return -1;
}

/** Splits the story into the sections that are opened one at a time. Always returns at least one. */
export function pagesOf(blocks: J[], outline: Section[], book: Book): Page[] {
  const rank = splitRank(book, outline);
  const raw: { start: number; sec: Section | null }[] = [];
  const cuts = outline.filter((s) => ROLE_RANK[s.role] <= rank);
  if (!cuts.length || cuts[0].pos > 0) raw.push({ start: 0, sec: null });
  for (const s of cuts) raw.push({ start: s.pos, sec: s });

  const pages: Page[] = [];
  let carry: number | null = null; // start of a part title (or blank lines) that has no text of its own: opened with the next chapter
  let part: Section | null = null;
  raw.forEach((r, i) => {
    const end = i + 1 < raw.length ? raw[i + 1].start : blocks.length;
    if (r.sec?.role === 'part') part = r.sec;
    const next = raw[i + 1]?.sec;
    const empty = blocks.slice(r.sec ? r.start + 1 : r.start, end).every(isBlank);
    if (empty && next && (!r.sec || ROLE_RANK[next.role] > ROLE_RANK[r.sec.role])) { carry ??= r.start; return; }
    const start = carry ?? r.start;
    carry = null;
    const label = r.sec ? sectionLabel(r.sec) : cuts.length ? 'Beginning' : 'Whole story';
    const group = part && r.sec?.role !== 'part' ? sectionLabel(part) : null;
    const base = { group, depth: r.sec?.role === 'scene' ? 1 : 0 };
    const key = r.sec?.sid ?? 'start';

    let words = 0;
    for (let k = start; k < end; k++) words += blockWords(blocks[k]);
    if (book.splitBy === 'off' || words <= MAX_WORDS * 1.3) { pages.push({ ...base, key, start, end, label, words }); return; }
    // very long section: cut at paragraph borders into pieces of similar size
    const n = Math.ceil(words / MAX_WORDS), size = words / n;
    let from = start, w = 0, piece = 1;
    for (let k = start; k < end; k++) {
      w += blockWords(blocks[k]);
      if ((w >= size && piece < n && k + 1 < end) || k + 1 === end) {
        pages.push({ ...base, key: piece === 1 ? key : `${key}#${piece}`, start: from, end: k + 1, label: `${label} · ${piece}/${n}`, words: w });
        from = k + 1; w = 0; piece++;
      }
    }
  });
  return pages.length ? pages : [{ key: 'start', start: 0, end: blocks.length, label: 'Whole story', group: null, depth: 0, words: 0 }];
}

export const pageAt = (pages: Page[], block: number) => Math.max(0, pages.findIndex((p) => block >= p.start && block < p.end));
