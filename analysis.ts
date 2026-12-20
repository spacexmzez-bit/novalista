import type { Node as PMNode } from '@tiptap/pm/model';
import type { Book, Character } from './db';
import { buildMatcher } from './extensions';
import { getOutline, sectionLabel } from './outline';
import { WORD_RE } from './history';

export interface TextStats {
  words: number;
  chars: number;        // with spaces
  charsNoSpaces: number;
  letters: number;      // letters only
  sentences: number;
  paragraphs: number;
  dialogueWords: number;
  uniqueWords: number;
  longestParagraph: number; // words
  longestSentence: number;  // words
}

const SENT_RE = /[^.!?؟…。\n]+(?:[.!?؟…。]+|$)/g;

export function statsOf(paragraphs: { text: string; dialogue: number }[]): TextStats {
  const s: TextStats = { words: 0, chars: 0, charsNoSpaces: 0, letters: 0, sentences: 0, paragraphs: 0, dialogueWords: 0, uniqueWords: 0, longestParagraph: 0, longestSentence: 0 };
  const uniq = new Set<string>();
  for (const p of paragraphs) {
    const t = p.text;
    if (!t.trim()) continue;
    s.paragraphs++;
    const ws = t.match(WORD_RE) ?? [];
    s.words += ws.length;
    ws.forEach((w) => uniq.add(w.toLowerCase()));
    s.longestParagraph = Math.max(s.longestParagraph, ws.length);
    s.chars += t.length;
    s.charsNoSpaces += t.replace(/\s/g, '').length;
    s.letters += (t.match(/\p{L}/gu) ?? []).length;
    for (const sent of t.match(SENT_RE) ?? []) {
      const n = (sent.match(WORD_RE) ?? []).length;
      if (n) { s.sentences++; s.longestSentence = Math.max(s.longestSentence, n); }
    }
    s.dialogueWords += p.dialogue;
  }
  s.uniqueWords = uniq.size;
  return s;
}

/** Paragraph-level texts of a block node, with the number of words inside Quotation style. */
function paragraphsOf(node: PMNode): { text: string; dialogue: number }[] {
  const out: { text: string; dialogue: number }[] = [];
  const take = (n: PMNode) => {
    let dialogue = 0;
    n.forEach((c) => { if (c.isText && c.marks.some((m) => m.type.name === 'quote')) dialogue += (c.text!.match(WORD_RE) ?? []).length; });
    out.push({ text: n.textContent, dialogue });
  };
  if (node.isTextblock) { take(node); return out; }
  node.descendants((n) => { if (!n.isTextblock) return true; take(n); return false; });
  return out;
}

export interface SectionStats { sid: string; label: string; depth: number; stats: TextStats }

export interface Analysis {
  total: TextStats;
  headings: number;
  sections: SectionStats[];
  topWords: [string, number][];
  mentions: { id: string; count: number; sections: number }[];
}

const STOP = new Set(`the a an and or but if of to in on at by for with from as is are was were be been being it its this that these those he she they we you i me him her them us my your his their our not no so then than there here what which who whom when where why how all any some can could would should will just do did does had has have into out up down over under again more most very also only own same too s t don now one said
في من على إلى الى عن أن ان إن لا ما لم لن قد ثم أو او و ف ب ل ك هذا هذه ذلك تلك التي الذي الذين كان كانت يكون هو هي هم هن أنا انا نحن أنت انت كل بعض حتى إذا اذا لكن بل مع عند بين كما قال قالت أي اي غير منذ هناك هنا وقد ولا وما وهو وهي ثم فقد فلا لقد`.split(/\s+/));

export function analyse(doc: PMNode, book: Book, chars: Character[]): Analysis {
  const outline = getOutline(doc, book);
  const all: { text: string; dialogue: number }[] = [];
  let headings = 0;
  const top: { pos: number; paras: { text: string; dialogue: number }[] }[] = [];
  doc.forEach((n, pos) => {
    if (n.type.name === 'heading') { headings++; top.push({ pos, paras: [] }); return; }
    const p = paragraphsOf(n);
    all.push(...p);
    top.push({ pos, paras: p });
  });
  const sections: SectionStats[] = outline.map((s) => ({
    sid: s.sid, label: sectionLabel(s), depth: s.depth,
    stats: statsOf(top.filter((t) => t.pos > s.pos && t.pos < s.end).flatMap((t) => t.paras)),
  }));

  const freq = new Map<string, number>();
  for (const p of all) for (const w of p.text.match(WORD_RE) ?? []) {
    const k = w.toLowerCase();
    if (k.length < 2 || STOP.has(k) || /^\d+$/.test(k)) continue;
    freq.set(k, (freq.get(k) ?? 0) + 1);
  }
  const topWords = [...freq].sort((a, b) => b[1] - a[1]).slice(0, 40);

  const mentions: Analysis['mentions'] = [];
  const m = buildMatcher(chars.map((c) => ({ ...c, linksEnabled: true })), book.language);
  if (m) {
    const counts = new Map<string, number>();
    const inSections = new Map<string, Set<string>>();
    doc.forEach((n, pos) => {
      const text = n.textBetween(0, n.content.size, '\n', ' ');
      m.regex.lastIndex = 0;
      let r: RegExpExecArray | null;
      const sec = outline.filter((s) => s.pos <= pos && pos < s.end && s.role !== 'part').pop() ?? outline.filter((s) => s.pos <= pos && pos < s.end).pop();
      while ((r = m.regex.exec(text))) {
        if (!r[0].length) { m.regex.lastIndex++; continue; }
        const id = m.lookup.get((r[1] ?? r[3]).toLowerCase().replace(/\s+/g, ' '));
        if (!id) continue;
        counts.set(id, (counts.get(id) ?? 0) + 1);
        if (sec) { if (!inSections.has(id)) inSections.set(id, new Set()); inSections.get(id)!.add(sec.sid); }
      }
    });
    for (const c of chars) mentions.push({ id: c.id, count: counts.get(c.id) ?? 0, sections: inSections.get(c.id)?.size ?? 0 });
    mentions.sort((a, b) => b.count - a.count);
  }
  return { total: statsOf(all), headings, sections, topWords, mentions };
}

/** Reading speed in words per minute (Arabic text is usually read a little slower). */
export const readingMinutes = (words: number, lang: string) => words / (lang === 'ar' ? 180 : 230);
export const fmtMinutes = (m: number) => (m < 1 ? '< 1 min' : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`);
