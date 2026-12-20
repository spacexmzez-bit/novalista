import { db, directionDocId, dumpBook, roleOf, storyDocId, type Book, type Character, type InfoCard, type TimelineEvent } from './db';
import { docFromJSON } from './extensions';
import { getOutline, sectionLabel } from './outline';
import { absDay, formatDate } from './calendar';
import { download, safeName } from './ui';
import type { J } from './convert';

export type ExportFormat = 'txt' | 'md' | 'html' | 'docx' | 'epub' | 'pdf' | 'json';
export const EXPORT_FORMATS: { id: ExportFormat; label: string; hint: string }[] = [
  { id: 'pdf', label: 'PDF', hint: 'Opens the print dialog — choose "Save as PDF".' },
  { id: 'docx', label: 'Word (.docx)', hint: 'Opens in Word, Google Docs, Pages, LibreOffice.' },
  { id: 'epub', label: 'EPUB', hint: 'E-book readers (Apple Books, Google Play Books, Kobo…). One file per part/chapter.' },
  { id: 'html', label: 'Web page (.html)', hint: 'One self-contained page.' },
  { id: 'md', label: 'Markdown (.md)', hint: 'Keeps headings, bold, italic and lists.' },
  { id: 'txt', label: 'Plain text (.txt)', hint: 'Text only. Quotation becomes real quote marks.' },
  { id: 'json', label: 'Full backup (.json)', hint: 'Everything in the storybook. Restorable with Import.' },
];

export interface ExportOptions {
  format: ExportFormat;
  sids: string[] | null;     // null = whole story
  appendix: { characters: boolean; timeline: boolean; info: boolean; direction: boolean };
  cover: boolean;
}

/* ---------- intermediate model ---------- */
interface Run { text: string; bold?: boolean; italic?: boolean; quote?: boolean }
type Blk =
  | { k: 'h'; level: number; align?: string; runs: Run[]; split?: boolean }
  | { k: 'p'; align?: string; runs: Run[] }
  | { k: 'li'; ordered: boolean; n: number; depth: number; runs: Run[] }
  | { k: 'hr' };

function runsOf(n: J, rtl: boolean): Run[] {
  const [open, close] = rtl ? ['«', '»'] : ['“', '”'];
  const out: Run[] = [];
  let inQuote = false;
  for (const c of n.content ?? []) {
    if (c.type === 'hardBreak') { if (inQuote) { out.push({ text: close, quote: true }); inQuote = false; } out.push({ text: '\n' }); continue; }
    if (c.type !== 'text' || !c.text) continue;
    const marks = new Set((c.marks ?? []).map((m) => m.type));
    const q = marks.has('quote');
    if (q && !inQuote) out.push({ text: open, quote: true, bold: marks.has('bold'), italic: marks.has('italic') });
    if (!q && inQuote) out.push({ text: close, quote: true });
    inQuote = q;
    out.push({ text: c.text, bold: marks.has('bold'), italic: marks.has('italic'), quote: q });
  }
  if (inQuote) out.push({ text: close, quote: true });
  return out;
}

function flatten(nodes: J[], book: Book, depth = 0, out: Blk[] = []): Blk[] {
  const rtl = book.dir === 'rtl';
  for (const n of nodes) {
    const align = (n.attrs?.textAlign as string | undefined) || undefined;
    if (n.type === 'heading') {
      const level = Number(n.attrs?.level) || 2;
      const role = roleOf(book, level);
      if (level === book.bodyLevel) out.push({ k: 'p', align, runs: runsOf(n, rtl) });
      else out.push({ k: 'h', level, align, runs: runsOf(n, rtl), split: role === 'part' || role === 'chapter' });
    } else if (n.type === 'paragraph') out.push({ k: 'p', align, runs: runsOf(n, rtl) });
    else if (n.type === 'horizontalRule') out.push({ k: 'hr' });
    else if (n.type === 'bulletList' || n.type === 'orderedList') {
      let i = Number(n.attrs?.start) || 1;
      for (const li of n.content ?? []) {
        let first = true;
        for (const c of li.content ?? []) {
          if (c.type === 'paragraph') { out.push({ k: 'li', ordered: n.type === 'orderedList', n: first ? i : 0, depth, runs: runsOf(c, rtl) }); first = false; }
          else flatten([c], book, depth + 1, out);
        }
        i++;
      }
    } else if (n.content) flatten(n.content, book, depth, out);
  }
  return out;
}

const plainBlocks = (text: string): Blk[] => text.split(/\n+/).filter((s) => s.trim()).map((t) => ({ k: 'p', runs: [{ text: t }] }));
const kv = (label: string, v: string): Blk => ({ k: 'p', runs: [{ text: label + ': ', bold: true }, { text: v }] });

/* ---------- gather content ---------- */
export interface Gathered { book: Book; blocks: Blk[]; cover: string | null; title: string }

export async function gather(bookId: string, o: ExportOptions): Promise<Gathered> {
  const book = (await db.books.get(bookId))!;
  const storyJSON = ((await db.docs.get(storyDocId(bookId)))?.content as J | null) ?? { type: 'doc', content: [] };
  let nodes = storyJSON.content ?? [];
  if (o.sids) {
    const pm = docFromJSON(storyJSON);
    if (pm) {
      const outline = getOutline(pm, book);
      const ranges = outline.filter((s) => o.sids!.includes(s.sid)).map((s) => [s.pos, s.end] as const);
      const keep: J[] = [];
      let i = 0;
      pm.forEach((_n, pos) => { if (ranges.some(([a, b]) => pos >= a && pos < b)) keep.push(nodes[i]); i++; });
      nodes = keep;
    }
  }
  const blocks = flatten(nodes, book);

  const ap = o.appendix;
  if (ap.characters) {
    const chars = (await db.characters.where('bookId').equals(bookId).sortBy('order')) as Character[];
    if (chars.length) {
      const byId = new Map(chars.map((c) => [c.id, c]));
      blocks.push({ k: 'h', level: 1, runs: [{ text: 'Characters' }], split: true });
      for (const c of chars) {
        blocks.push({ k: 'h', level: 2, runs: [{ text: c.name || 'Unnamed' }] });
        if (c.aliases.length) blocks.push(kv('Also known as', c.aliases.join(', ')));
        if (c.role) blocks.push(kv('Role', c.role));
        if (c.traits.length) blocks.push(kv('Traits', c.traits.join(', ')));
        if (c.visual) blocks.push(kv('Appearance', c.visual));
        if (c.bio) blocks.push(...plainBlocks(c.bio));
        const rel = c.relations.filter((r) => byId.has(r.targetId)).map((r) => `${byId.get(r.targetId)!.name}${r.type ? ` (${r.type})` : ''}`);
        if (rel.length) blocks.push(kv('Connections', rel.join(', ')));
      }
    }
  }
  if (ap.timeline) {
    const evs = (await db.events.where('bookId').equals(bookId).toArray()) as TimelineEvent[];
    const pm = docFromJSON(storyJSON);
    const outline = pm ? getOutline(pm, book) : [];
    const items = [
      ...evs.map((e) => ({ abs: absDay(book.calendar, e.date), o: e.order, date: e.date, title: e.title || 'Untitled event', desc: e.description })),
      ...outline.filter((s) => book.sectionTimes[s.sid]).map((s) => ({ abs: absDay(book.calendar, book.sectionTimes[s.sid]), o: s.pos, date: book.sectionTimes[s.sid], title: sectionLabel(s), desc: '' })),
    ].sort((a, b) => a.abs - b.abs || a.o - b.o);
    if (items.length) {
      blocks.push({ k: 'h', level: 1, runs: [{ text: 'Timeline' }], split: true });
      for (const it of items) {
        blocks.push({ k: 'p', runs: [{ text: formatDate(book.calendar, it.date) + ' — ', bold: true }, { text: it.title }] });
        if (it.desc) blocks.push(...plainBlocks(it.desc));
      }
    }
  }
  if (ap.info) {
    const cards = (await db.infoCards.where('bookId').equals(bookId).toArray()) as InfoCard[];
    if (cards.length) {
      blocks.push({ k: 'h', level: 1, runs: [{ text: 'General info' }], split: true });
      const kids = (p: string | null) => cards.filter((c) => (c.parentId ?? null) === p || (p === null && c.parentId && !cards.some((x) => x.id === c.parentId))).sort((a, b) => a.order - b.order);
      const walk = (p: string | null, d: number) => {
        for (const c of kids(p)) {
          blocks.push({ k: 'h', level: Math.min(6, 2 + d), runs: [{ text: c.title || 'Untitled' }] });
          const inner = flatten(((c.content as J | null)?.content ?? []), book).map((b) => (b.k === 'h' ? ({ k: 'p', runs: b.runs.map((r) => ({ ...r, bold: true })) } as Blk) : b));
          blocks.push(...inner);
          walk(c.id, d + 1);
        }
      };
      walk(null, 0);
    }
  }
  if (ap.direction) {
    const dir = (await db.docs.get(directionDocId(bookId)))?.content as J | null;
    const inner = flatten(dir?.content ?? [], book);
    if (inner.some((b) => b.k !== 'hr' && 'runs' in b && b.runs.some((r) => r.text.trim()))) {
      blocks.push({ k: 'h', level: 1, runs: [{ text: 'Story direction' }], split: true }, ...inner);
    }
  }
  const cover = o.cover ? (await db.covers.get(bookId))?.data ?? null : null;
  return { book, blocks, cover, title: book.title };
}

/* ---------- renderers ---------- */
const runText = (rs: Run[]) => rs.map((r) => r.text).join('');

export function toText(g: Gathered) {
  const out: string[] = [g.title.toUpperCase(), ''];
  let prevLi = false;
  for (const b of g.blocks) {
    if (b.k === 'li') {
      if (!prevLi) out.push('');
      out.push('  '.repeat(b.depth) + (b.ordered ? (b.n ? `${b.n}. ` : '   ') : '• ') + runText(b.runs));
      prevLi = true; continue;
    }
    prevLi = false;
    out.push('');
    if (b.k === 'hr') out.push('* * *');
    else if (b.k === 'h') out.push(b.level <= 2 ? `\n${runText(b.runs).toUpperCase()}` : runText(b.runs));
    else out.push(runText(b.runs));
  }
  return out.join('\n').replace(/\n{4,}/g, '\n\n\n').trim() + '\n';
}

const mdEsc = (s: string) => s.replace(/([\\*_`[\]#<>])/g, '\\$1');
const mdRuns = (rs: Run[]) => rs.map((r) => {
  if (r.text === '\n') return '  \n';
  const lead = r.text.match(/^\s*/)![0], trail = r.text.match(/\s*$/)![0];
  let core = mdEsc(r.text.trim());
  if (!core) return r.text;
  if (r.bold) core = `**${core}**`;
  if (r.italic) core = `*${core}*`;
  return lead + core + trail;
}).join('');

export function toMarkdown(g: Gathered) {
  const out: string[] = [`# ${mdEsc(g.title)}`, ''];
  let prevLi = false;
  for (const b of g.blocks) {
    if (b.k === 'li') {
      if (!prevLi) out.push('');
      out.push('   '.repeat(b.depth) + (b.ordered ? `${b.n || 1}. ` : '- ') + mdRuns(b.runs));
      prevLi = true; continue;
    }
    prevLi = false;
    out.push('');
    if (b.k === 'hr') out.push('---');
    else if (b.k === 'h') out.push('#'.repeat(Math.min(6, b.level)) + ' ' + mdRuns(b.runs));
    else out.push(mdRuns(b.runs));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const htmlRuns = (rs: Run[], xhtml = false) => rs.map((r) => {
  if (r.text === '\n') return xhtml ? '<br/>' : '<br>';
  let s = esc(r.text);
  if (r.bold) s = `<strong>${s}</strong>`;
  if (r.italic) s = `<em>${s}</em>`;
  if (r.quote) s = `<span class="q">${s}</span>`;
  return s;
}).join('');

function htmlBody(blocks: Blk[], xhtml = false) {
  const out: string[] = [];
  let listStack: boolean[] = [];
  const closeLists = (to: number) => { while (listStack.length > to) out.push(listStack.pop() ? '</ol>' : '</ul>'); };
  for (const b of blocks) {
    if (b.k === 'li') {
      while (listStack.length < b.depth + 1) { listStack.push(b.ordered); out.push(b.ordered ? '<ol>' : '<ul>'); }
      closeLists(b.depth + 1);
      out.push(`<li>${htmlRuns(b.runs, xhtml)}</li>`);
      continue;
    }
    closeLists(0);
    const st = 'align' in b && b.align ? ` style="text-align:${b.align}"` : '';
    if (b.k === 'hr') out.push(xhtml ? '<hr/>' : '<hr>');
    else if (b.k === 'h') out.push(`<h${b.level}${st}>${htmlRuns(b.runs, xhtml)}</h${b.level}>`);
    else out.push(`<p${st}>${htmlRuns(b.runs, xhtml) || (xhtml ? '<br/>' : '<br>')}</p>`);
  }
  closeLists(0);
  return out.join('\n');
}

function bookCSS(book: Book, print = false) {
  const body = { 1: 32, 2: 26, 3: 21, 4: 18, 5: 15, 6: 13 }[book.bodyLevel] ?? 18;
  const pBody = print ? Math.round(body * 0.68) : body; // ~12pt on paper for the default size
  return `
body{margin:0;background:#fff;color:#1b1712}
.sb-export{max-width:${print ? 'none' : '720px'};margin:0 auto;padding:${print ? '0' : '40px 24px'};font-family:${book.dir === 'rtl' ? "'Noto Naskh Arabic','Amiri','Traditional Arabic',serif" : "'Literata',Georgia,'Times New Roman',serif"};font-size:${pBody}px;line-height:${book.dir === 'rtl' ? 1.9 : 1.65}}
.sb-export p{margin:0 0 .7em}
.sb-export h1,.sb-export h2,.sb-export h3,.sb-export h4,.sb-export h5,.sb-export h6{line-height:1.3;margin:1.4em 0 .6em;page-break-after:avoid;break-after:avoid}
.sb-export h1{font-size:2em}.sb-export h2{font-size:1.6em}.sb-export h3{font-size:1.3em}.sb-export h4{font-size:1.1em}.sb-export h5{font-size:1em}.sb-export h6{font-size:.9em}
.sb-export .split{${print ? 'break-before:page;page-break-before:always;' : ''}}
.sb-export hr{border:0;text-align:center;margin:1.6em 0}.sb-export hr:after{content:'* * *';color:#888}
.sb-export .q{color:#6b6359}
.sb-export .title{font-size:2.4em;text-align:center;margin:${print ? '30vh 0 0' : '0 0 1em'};}
.sb-export .cover{display:block;max-width:100%;max-height:${print ? '95vh' : '70vh'};margin:0 auto 2em}
${print ? '@page{margin:22mm 20mm}.sb-export .title,.sb-export .cover{break-after:page;page-break-after:always}' : ''}`;
}

function htmlInner(g: Gathered, print: boolean) {
  const blocks = g.blocks.map((b) => b);
  let body = htmlBody(blocks);
  // mark part/chapter headings so print can start them on a new page
  if (print) {
    let i = 0;
    body = body.replace(/<h(\d)( style="[^"]*")?>/g, (m, lvl, st) => {
      const b = blocks.filter((x) => x.k === 'h')[i++] as Extract<Blk, { k: 'h' }> | undefined;
      return b?.split && i > 1 ? `<h${lvl} class="split"${st ?? ''}>` : m;
    });
  }
  return `<div class="sb-export" dir="${g.book.dir}" lang="${esc(g.book.language)}">
${g.cover ? `<img class="cover" src="${g.cover}" alt="">` : ''}
<h1 class="title">${esc(g.title)}</h1>
${body}
</div>`;
}

export function toHTML(g: Gathered) {
  return `<!doctype html>
<html lang="${esc(g.book.language)}" dir="${g.book.dir}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(g.title)}</title>
<style>${bookCSS(g.book)}</style></head>
<body>${htmlInner(g, false)}</body></html>`;
}

/** Prints through a hidden frame that reuses the app's loaded fonts. */
export function printPDF(g: Gathered) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const d = frame.contentDocument!;
  const appStyles = [...document.querySelectorAll('link[rel="stylesheet"], style')].map((el) => el.outerHTML).join('\n');
  d.open();
  d.write(`<!doctype html><html lang="${esc(g.book.language)}" dir="${g.book.dir}"><head><meta charset="utf-8"><title>${esc(g.title)}</title>${appStyles}<style>${bookCSS(g.book, true)}html,body{background:#fff!important;color:#1b1712!important;height:auto!important;overflow:visible!important}</style></head><body>${htmlInner(g, true)}</body></html>`);
  d.close();
  const go = () => {
    setTimeout(() => {
      frame.contentWindow!.focus();
      frame.contentWindow!.print();
      setTimeout(() => frame.remove(), 60_000);
    }, 300);
  };
  const fonts = (d as Document & { fonts?: FontFaceSet }).fonts;
  if (fonts?.ready) fonts.ready.then(go); else frame.onload = go;
}

/* ---------- DOCX ---------- */
const x = (s: string) => esc(s).replace(/'/g, '&apos;');
function docxRuns(rs: Run[], rtl: boolean) {
  return rs.map((r) => {
    if (r.text === '\n') return '<w:r><w:br/></w:r>';
    const pr = [r.bold ? '<w:b/><w:bCs/>' : '', r.italic ? '<w:i/><w:iCs/>' : '', r.quote ? '<w:color w:val="6B6359"/>' : '', rtl ? '<w:rtl/>' : ''].join('');
    return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${x(r.text)}</w:t></w:r>`;
  }).join('');
}
function docxJc(align: string | undefined, rtl: boolean) {
  if (!align) return '';
  const v = align === 'center' ? 'center' : align === 'justify' ? 'both' : align === 'left' ? (rtl ? 'end' : 'start') : (rtl ? 'start' : 'end');
  return `<w:jc w:val="${v}"/>`;
}

export async function toDocx(g: Gathered): Promise<Uint8Array> {
  const { zipSync, strToU8 } = await import('fflate');
  const rtl = g.book.dir === 'rtl';
  const bidi = rtl ? '<w:bidi/>' : '';
  const ps: string[] = [];
  const para = (style: string, inner: string, extra = '') => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${bidi}${extra}</w:pPr>${inner}</w:p>`;
  ps.push(para('Title', docxRuns([{ text: g.title }], rtl)));
  let first = true;
  for (const b of g.blocks) {
    if (b.k === 'h') {
      const brk = b.split && !first ? '<w:pageBreakBefore/>' : '';
      ps.push(para(`Heading${Math.min(6, b.level)}`, docxRuns(b.runs, rtl), brk + docxJc(b.align, rtl)));
      first = false;
    } else if (b.k === 'p') ps.push(para('', docxRuns(b.runs, rtl), docxJc(b.align, rtl)));
    else if (b.k === 'hr') ps.push(para('', docxRuns([{ text: '* * *' }], rtl), '<w:jc w:val="center"/>'));
    else {
      const bullet = b.ordered ? (b.n ? `${b.n}.\t` : '\t') : '•\t';
      ps.push(para('', docxRuns([{ text: bullet }, ...b.runs], rtl), `<w:ind w:start="${720 * (b.depth + 1)}" w:hanging="360"/>`));
    }
  }
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>${ps.join('')}<w:sectPr>${rtl ? '<w:bidi/>' : ''}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1300" w:left="1300" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const hs = [40, 32, 28, 26, 24, 22];
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Arial"/><w:sz w:val="24"/><w:szCs w:val="28"/><w:lang w:val="${x(g.book.language)}" w:bidi="${x(g.book.language)}"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/><w:spacing w:after="480"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="52"/><w:szCs w:val="52"/></w:rPr></w:style>
${hs.map((sz, i) => `<w:style w:type="paragraph" w:styleId="Heading${i + 1}"><w:name w:val="heading ${i + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="160"/><w:outlineLvl w:val="${i}"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr></w:style>`).join('\n')}
</w:styles>`;
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`),
    'docProps/core.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(g.title)}</dc:title><dc:language>${x(g.book.language)}</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created></cp:coreProperties>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'word/document.xml': strToU8(docXml),
    'word/styles.xml': strToU8(styles),
  };
  return zipSync(files, { level: 6 });
}

/* ---------- EPUB 3 ---------- */
export async function toEpub(g: Gathered): Promise<Uint8Array> {
  const { zipSync, strToU8 } = await import('fflate');
  const lang = x(g.book.language);
  const dir = g.book.dir;
  // split into one file per part / chapter heading
  const chunks: { title: string; blocks: Blk[] }[] = [];
  for (const b of g.blocks) {
    if (b.k === 'h' && b.split) chunks.push({ title: runText(b.runs) || 'Untitled', blocks: [b] });
    else {
      if (!chunks.length) chunks.push({ title: g.title, blocks: [] });
      chunks[chunks.length - 1].blocks.push(b);
    }
  }
  if (!chunks.length) chunks.push({ title: g.title, blocks: [] });
  const css = bookCSS(g.book).replace(/\.sb-export /g, '').replace(/\.sb-export\{[^}]*\}/, `body{font-family:serif;line-height:1.6}`);
  const page = (title: string, body: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}" dir="${dir}">
<head><meta charset="utf-8"/><title>${x(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body dir="${dir}">${body}</body></html>`;
  const uidStr = 'urn:uuid:' + (crypto.randomUUID?.() ?? `${Date.now()}`);
  const modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const files: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`),
    'OEBPS/style.css': strToU8(css),
  };
  const manifest: string[] = ['<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>', '<item id="css" href="style.css" media-type="text/css"/>'];
  const spine: string[] = [];
  if (g.cover) {
    const b64 = g.cover.split(',')[1] ?? '';
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    files['OEBPS/cover.jpg'] = bin;
    files['OEBPS/cover.xhtml'] = strToU8(page(g.title, `<div style="text-align:center"><img src="cover.jpg" alt="${x(g.title)}" style="max-width:100%;max-height:100%"/></div>`));
    manifest.push('<item id="cover-image" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>', '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="cover"/>');
  }
  files['OEBPS/title.xhtml'] = strToU8(page(g.title, `<h1 class="title">${x(g.title)}</h1>`));
  manifest.push('<item id="title" href="title.xhtml" media-type="application/xhtml+xml"/>');
  spine.push('<itemref idref="title"/>');
  chunks.forEach((c, i) => {
    const name = `c${i + 1}.xhtml`;
    files['OEBPS/' + name] = strToU8(page(c.title, htmlBody(c.blocks, true)));
    manifest.push(`<item id="c${i + 1}" href="${name}" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="c${i + 1}"/>`);
  });
  files['OEBPS/nav.xhtml'] = strToU8(page('Contents', `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${chunks.map((c, i) => `<li><a href="c${i + 1}.xhtml">${x(c.title)}</a></li>`).join('')}</ol></nav>`));
  files['OEBPS/content.opf'] = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${lang}" dir="${dir}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">${uidStr}</dc:identifier><dc:title>${x(g.title)}</dc:title><dc:language>${lang}</dc:language><meta property="dcterms:modified">${modified}</meta>${g.cover ? '<meta name="cover" content="cover-image"/>' : ''}</metadata>
<manifest>${manifest.join('')}</manifest>
<spine${dir === 'rtl' ? ' page-progression-direction="rtl"' : ''}>${spine.join('')}</spine>
</package>`);
  return zipSync(files);
}

/* ---------- entry ---------- */
export async function runExport(bookId: string, o: ExportOptions) {
  if (o.format === 'json') {
    const d = await dumpBook(bookId);
    download(`${safeName(d.book.title)}.storybook.json`, JSON.stringify(d), 'application/json');
    return;
  }
  const g = await gather(bookId, o);
  const name = safeName(g.title);
  switch (o.format) {
    case 'txt': return download(`${name}.txt`, '\uFEFF' + toText(g), 'text/plain;charset=utf-8');
    case 'md': return download(`${name}.md`, toMarkdown(g), 'text/markdown;charset=utf-8');
    case 'html': return download(`${name}.html`, toHTML(g), 'text/html;charset=utf-8');
    case 'docx': return download(`${name}.docx`, (await toDocx(g)) as BlobPart, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    case 'epub': return download(`${name}.epub`, (await toEpub(g)) as BlobPart, 'application/epub+zip');
    case 'pdf': return printPDF(g);
  }
}

export const FULL_TEXT_EXPORT: ExportOptions = { format: 'txt', sids: null, appendix: { characters: true, timeline: true, info: true, direction: true }, cover: false };
