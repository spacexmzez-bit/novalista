import { generateJSON } from '@tiptap/core';
import { baseExtensions } from './extensions';
import { roleOf, uid, type Book } from './db';

export type J = { type: string; text?: string; content?: J[]; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[] };
export type SourceFormat = 'auto' | 'text' | 'markdown' | 'html' | 'docx';

export interface ConvertOptions {
  format: SourceFormat;
  detectHeadings: boolean; // plain text: "Chapter 3" / "الفصل" lines become headings
  convertQuotes: boolean;  // “…” «…» "…" become Quotation style
  partLevel: number;
  chapterLevel: number;
}

export const TEXT_EXTENSIONS = ['.txt', '.text', '.md', '.markdown', '.mdown', '.mkd', '.html', '.htm', '.xhtml', '.docx', '.json', '.fountain', '.csv', '.log'];

export function levelsFor(book: Pick<Book, 'roles' | 'bodyLevel'> | null) {
  if (!book) return { partLevel: 1, chapterLevel: 2 };
  const find = (role: string, dflt: number) => {
    for (let l = 1; l <= 6; l++) if (roleOf(book as Book, l) === role) return l;
    return dflt;
  };
  return { partLevel: find('part', 1), chapterLevel: find('chapter', 2) };
}

export function formatOf(name: string, forced: SourceFormat): Exclude<SourceFormat, 'auto'> {
  if (forced !== 'auto') return forced;
  const n = name.toLowerCase();
  if (/\.(md|markdown|mdown|mkd)$/.test(n)) return 'markdown';
  if (/\.(html?|xhtml)$/.test(n)) return 'html';
  if (/\.docx$/.test(n)) return 'docx';
  return 'text';
}

/** Gives every heading a stable section id (needed by the book sorter, time tags and connectors). */
export function assignSids(doc: J): J {
  const walk = (n: J) => {
    if (n.type === 'heading') n.attrs = { ...(n.attrs ?? {}), sid: uid() };
    n.content?.forEach(walk);
  };
  walk(doc);
  return doc;
}

export const emptyDoc = (): J => ({ type: 'doc', content: [{ type: 'paragraph' }] });

export function htmlToDoc(html: string): J {
  const json = generateJSON(html, baseExtensions()) as J;
  if (!json.content?.length) return emptyDoc();
  return assignSids(json);
}

export async function markdownToDoc(md: string): Promise<J> {
  const { marked } = await import('marked');
  const html = await marked.parse(md, { gfm: true, breaks: false });
  return htmlToDoc(html);
}

const PART_RE = /^(part|book|volume|الجزء|جزء|القسم|الكتاب|المجلد)(?=$|[\s:.\-–—\d])/i;
const CHAPTER_RE = /^(chapter|ch\.|prologue|epilogue|interlude|الفصل|فصل|الباب|المقدمة|مقدمة|الخاتمة|خاتمة|تمهيد|الفاتحة)(?=$|[\s:.\-–—\d])/i;
const BREAK_RE = /^\s*(?:(?:[*#~=•·⁂]|-|–|—)\s*){3,}$|^\s*⁂\s*$/;

export function plainToDoc(text: string, o: Pick<ConvertOptions, 'detectHeadings' | 'partLevel' | 'chapterLevel'>): J {
  const lines = text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').split('\n');
  const content: J[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue; // one line = one paragraph; blank lines only separate
    if (BREAK_RE.test(line)) { content.push({ type: 'horizontalRule' }); continue; }
    if (o.detectHeadings && line.length <= 80) {
      if (PART_RE.test(line)) { content.push({ type: 'heading', attrs: { level: o.partLevel, sid: uid() }, content: [{ type: 'text', text: line }] }); continue; }
      if (CHAPTER_RE.test(line)) { content.push({ type: 'heading', attrs: { level: o.chapterLevel, sid: uid() }, content: [{ type: 'text', text: line }] }); continue; }
    }
    content.push({ type: 'paragraph', content: [{ type: 'text', text: raw.replace(/\s+$/, '') }] });
  }
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}

const QUOTE_RE = /“([^”\n]+)”|«([^»\n]+)»|"([^"\n]+)"/g;

/** Turns quoted speech into the Quotation style (the style adds the quote marks itself). */
export function applyQuotes(doc: J): J {
  const walk = (n: J): J => {
    if (!n.content) return n;
    const out: J[] = [];
    for (const c of n.content) {
      if (c.type !== 'text' || !c.text || (c.marks ?? []).some((m) => m.type === 'quote')) { out.push(walk(c)); continue; }
      let last = 0;
      const t = c.text;
      QUOTE_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = QUOTE_RE.exec(t))) {
        if (m.index > last) out.push({ ...c, text: t.slice(last, m.index) });
        out.push({ ...c, text: m[1] ?? m[2] ?? m[3], marks: [...(c.marks ?? []), { type: 'quote' }] });
        last = m.index + m[0].length;
      }
      if (last < t.length) out.push({ ...c, text: t.slice(last) });
    }
    return { ...n, content: out };
  };
  return walk(doc);
}

export async function readAsText(file: File) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('windows-1256').decode(buf); } // older Arabic Windows files
}

export async function fileToDoc(file: File, o: ConvertOptions): Promise<{ doc: J; text: string; format: string }> {
  const fmt = formatOf(file.name, o.format);
  let doc: J;
  let text = '';
  if (fmt === 'docx') {
    const mammoth = (await import('mammoth/mammoth.browser.js')).default;
    const res = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
    doc = htmlToDoc(res.value);
  } else {
    text = await readAsText(file);
    if (fmt === 'markdown') doc = await markdownToDoc(text);
    else if (fmt === 'html') doc = htmlToDoc(text);
    else doc = plainToDoc(text, o);
  }
  if (o.convertQuotes) doc = applyQuotes(doc);
  return { doc, text, format: fmt };
}

export function appendDocs(a: J | null | undefined, b: J): J {
  const ac = (a?.content ?? []).filter((n, i, arr) => !(arr.length === 1 && n.type === 'paragraph' && !n.content?.length));
  return { type: 'doc', content: [...ac, ...(b.content ?? [])] };
}

export const docText = (n: J | null | undefined): string =>
  !n ? '' : n.text ?? (n.content ?? []).map(docText).join(n.type === 'doc' ? '\n' : '');
