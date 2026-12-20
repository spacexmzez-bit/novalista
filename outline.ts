import type { Node as PMNode } from '@tiptap/pm/model';
import { ROLE_RANK, roleOf, type Book, type Role, type SDate } from './db';

export interface Section {
  sid: string;
  level: number;
  role: Exclude<Role, 'none'>;
  title: string;
  pos: number;   // position of the heading node
  end: number;   // position where the section ends (next heading of same or higher rank)
  words: number; // words inside the section, including sub-sections, excluding the heading
  depth: number;
  index: number; // 1-based number among siblings of the same role
}

const countWords = (s: string) => {
  const m = s.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu);
  return m ? m.length : 0;
};

/** Splits the story into parts / chapters / scenes according to the book's heading roles. */
export function getOutline(doc: PMNode, book: Book): Section[] {
  const tops: { node: PMNode; pos: number; words: number }[] = [];
  doc.forEach((node, pos) => tops.push({ node, pos, words: node.type.name === 'heading' ? 0 : countWords(node.textContent) }));

  const secs: Section[] = [];
  const idxOf: number[] = [];
  tops.forEach((t, i) => {
    if (t.node.type.name !== 'heading') return;
    const role = roleOf(book, t.node.attrs.level);
    if (role === 'none' || !t.node.attrs.sid) return;
    secs.push({ sid: t.node.attrs.sid, level: t.node.attrs.level, role, title: t.node.textContent.trim(), pos: t.pos, end: doc.content.size, words: 0, depth: 0, index: 0 });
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
    s.end = endIdx < tops.length ? tops[endIdx].pos : doc.content.size;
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

export const totalWords = (doc: PMNode) => countWords(doc.textBetween(0, doc.content.size, ' ', ' '));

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
