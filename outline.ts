import type { Node as PMNode } from '@tiptap/pm/model';
import { ROLE_RANK, roleOf, type Book, type Role, type SDate } from './db';

export interface Section {
  sid: string;
  level: number;
  role: Exclude<Role, 'none'>;
  title: string;
  pos: number;   // position of the heading (editor position or block number, see getOutline / outlineOf)
  end: number;   // position where the section ends (next heading of same or higher rank)
  words: number; // words inside the section, including sub-sections, excluding the heading
  depth: number;
  index: number; // 1-based number among siblings of the same role
}

const countWords = (s: string) => {
  const m = s.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu);
  return m ? m.length : 0;
};

/** Story JSON node. */
export type J = { type?: string; text?: string; content?: J[]; attrs?: Record<string, any>; marks?: { type: string; attrs?: Record<string, any> }[] };

interface Top { pos: number; level: number; sid: string | null; title: string; words: number } // level 0 = not a heading

/** Splits the story into parts / chapters / scenes according to the book's heading roles. Positions are editor positions. */
export function getOutline(doc: PMNode, book: Book): Section[] {
  const tops: Top[] = [];
  doc.forEach((node, pos) => {
    const h = node.type.name === 'heading';
    tops.push({ pos, level: h ? node.attrs.level : 0, sid: h ? node.attrs.sid : null, title: h ? node.textContent.trim() : '', words: h ? 0 : countWords(node.textContent) });
  });
  return buildOutline(tops, doc.content.size, book);
}

export const jText = (n: J | null | undefined): string => (!n ? '' : typeof n.text === 'string' ? n.text : n.type === 'hardBreak' ? '\n' : (n.content ?? []).map(jText).join(n.type === 'bulletList' || n.type === 'orderedList' || n.type === 'listItem' ? '\n' : ''));

const wordCache = new WeakMap<J, number>();
/** Words in a stored block. Cached per object, so unchanged paragraphs are never counted twice. */
export function blockWords(b: J): number {
  let n = wordCache.get(b);
  if (n === undefined) { n = countWords(jText(b)); wordCache.set(b, n); }
  return n;
}

export const blocksOf = (doc: unknown): J[] => { const c = (doc as J | null)?.content; return Array.isArray(c) ? c : []; };

/** Same as getOutline, straight from the stored story (fast). Positions are block numbers. */
export function outlineOf(blocks: J[], book: Book): Section[] {
  return buildOutline(blocks.map((b, i) => {
    const h = b.type === 'heading';
    return { pos: i, level: h ? Number(b.attrs?.level) || 0 : 0, sid: h ? b.attrs?.sid ?? null : null, title: h ? jText(b).trim() : '', words: h ? 0 : blockWords(b) };
  }), blocks.length, book);
}

function buildOutline(tops: Top[], docEnd: number, book: Book): Section[] {
  const secs: Section[] = [];
  const idxOf: number[] = [];
  tops.forEach((t, i) => {
    if (!t.level) return;
    const role = roleOf(book, t.level);
    if (role === 'none' || !t.sid) return;
    secs.push({ sid: t.sid, level: t.level, role, title: t.title, pos: t.pos, end: docEnd, words: 0, depth: 0, index: 0 });
    idxOf.push(i);
  });

  const stack: Section[] = [];
  const counters = new Map<string, number>();
  secs.forEach((s, k) => {
    const rank = ROLE_RANK[s.role];
    // end = start of next section with rank <= mine
    let endIdx = tops.length;
    for (let j = k + 1; j < secs.length; j++) {
      if (ROLE_RANK[secs[j].role] <= rank) { endIdx = idxOf[j]; break; }
    }
    s.end = endIdx < tops.length ? tops[endIdx].pos : docEnd;
    let w = 0;
    for (let i = idxOf[k] + 1; i < endIdx; i++) w += tops[i].words;
    s.words = w;

    while (stack.length && ROLE_RANK[stack[stack.length - 1].role] >= rank) stack.pop();
    s.depth = stack.length;
    const parentKey = (stack[stack.length - 1]?.sid ?? 'root') + ':' + s.role;
    const n = (counters.get(parentKey) ?? 0) + 1;
    counters.set(parentKey, n);
    // chapters keep counting through the whole book; scenes restart per chapter
    if (s.role === 'chapter') {
      const c = (counters.get('all:chapter') ?? 0) + 1;
      counters.set('all:chapter', c);
      s.index = c;
    } else s.index = n;
    stack.push(s);
  });
  return secs;
}

export const totalWords = (blocks: J[]) => blocks.reduce((s, b) => s + blockWords(b), 0);

/** The enclosing part / chapter / scene of a document position. */
export function enclosing(outline: Section[], pos: number) {
  const r: Partial<Record<'part' | 'chapter' | 'scene', Section>> = {};
  for (const s of outline) {
    if (s.pos > pos) break;
    if (pos < s.end) r[s.role] = s;
  }
  return r;
}

export type TimeSource = 'tag' | 'scene' | 'chapter' | 'part';
/** Resolves the story time at a position: time tag > scene > chapter > part. */
export function timeAt(outline: Section[], book: Book, pos: number, tag: SDate | null): { time: SDate; source: TimeSource; section?: Section } | null {
  if (tag) return { time: tag, source: 'tag' };
  const e = enclosing(outline, pos);
  for (const role of ['scene', 'chapter', 'part'] as const) {
    const s = e[role];
    if (s && book.sectionTimes[s.sid]) return { time: book.sectionTimes[s.sid], source: role, section: s };
  }
  return null;
}

export const sectionLabel = (s: Section) =>
  `${s.role[0].toUpperCase()}${s.role.slice(1)} ${s.index}${s.title ? ' — ' + s.title : ''}`;
