import { Extension, Mark, getSchema, mergeAttributes, type AnyExtension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Heading from '@tiptap/extension-heading';
import Paragraph from '@tiptap/extension-paragraph';
import TextAlign from '@tiptap/extension-text-align';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { AddMarkStep, RemoveMarkStep, ReplaceStep } from '@tiptap/pm/transform';
import type { Node as PMNode, MarkType } from '@tiptap/pm/model';
import { uid } from './db';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    quote: { toggleQuote: () => ReturnType };
  }
}

/* ---------- Quotation (character speech) ---------- */
/** The selection without the spaces at its ends, so selecting "sentence + space" still counts as the sentence. */
function trimmedSelection(state: EditorState): { from: number; to: number } | null {
  const { from, to, empty } = state.selection;
  if (empty) return null;
  const t = state.doc.textBetween(from, to, '\n', '\ufffc');
  const a = t.length - t.trimStart().length, b = t.length - t.trimEnd().length;
  return a + b < t.length && !t.includes('\n') ? { from: from + a, to: to - b } : { from, to };
}
/** Is all text of the selection in Quotation style? */
export function quoteActive(state: EditorState): boolean {
  const type = state.schema.marks.quote;
  const r = trimmedSelection(state);
  if (!r) return !!type.isInSet(state.storedMarks ?? state.selection.$from.marks());
  let any = false, all = true;
  state.doc.nodesBetween(r.from, r.to, (n) => { if (n.isText && n.text!.trim()) { any = true; if (!type.isInSet(n.marks)) all = false; } });
  return any && all;
}

export const Quote = Mark.create({
  name: 'quote',
  parseHTML: () => [{ tag: 'span[data-quote]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-quote': '', class: 'q' }), 0],
  addCommands() {
    return {
      toggleQuote: () => ({ state, tr, dispatch, commands }) => {
        const r = trimmedSelection(state);
        if (!r) return commands.toggleMark(this.name);
        if (dispatch) { if (quoteActive(state)) tr.removeMark(r.from, r.to, this.type); else tr.addMark(r.from, r.to, this.type.create()); }
        return true;
      },
    };
  },
  addKeyboardShortcuts() {
    return { 'Mod-Shift-q': () => this.editor.commands.toggleQuote() };
  },
});

/* ---------- Per-occurrence "do not link this name" ---------- */
export const NoLink = Mark.create({
  name: 'nolink',
  inclusive: false,
  excludes: '',
  parseHTML: () => [{ tag: 'span[data-nolink]' }],
  renderHTML: () => ['span', { 'data-nolink': '' }, 0],
});

/* ---------- Time override on a sentence / paragraph ---------- */
export const TimeTag = Mark.create({
  name: 'timeTag',
  inclusive: false,
  excludes: 'timeTag',
  addAttributes() {
    return {
      time: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-time'),
        renderHTML: (a) => (a.time ? { 'data-time': a.time } : {}),
      },
    };
  },
  parseHTML: () => [{ tag: 'span[data-time]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { class: 'time-tag' }), 0],
});

/* ---------- Headings with stable ids ---------- */
export const SidHeading = Heading.extend<{ levels: (1 | 2 | 3 | 4 | 5 | 6)[]; HTMLAttributes: Record<string, any>; sidTaken: (sid: string) => boolean }>({
  addOptions() {
    // sidTaken: does another section of the story (not open in this editor) already use this id?
    return { ...(this.parent?.() as any), sidTaken: () => false };
  },
  addAttributes() {
    return {
      ...this.parent?.(),
      sid: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-sid'),
        renderHTML: (a) => (a.sid ? { 'data-sid': a.sid } : {}),
      },
    };
  },
  addProseMirrorPlugins() {
    const { sidTaken } = this.options;
    return [
      new Plugin({
        key: new PluginKey('headingSid'),
        appendTransaction(trs, _old, state) {
          if (!trs.some((t) => t.docChanged)) return null;
          const seen = new Set<string>();
          let tr: Transaction | null = null;
          state.doc.forEach((node, pos) => {
            if (node.type.name !== 'heading') return;
            let sid = node.attrs.sid as string | null;
            if (!sid || seen.has(sid) || sidTaken(sid)) {
              sid = uid();
              tr = tr ?? state.tr;
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, sid });
            }
            seen.add(sid);
          });
          if (tr) (tr as Transaction).setMeta('addToHistory', false);
          return tr;
        },
      }),
    ];
  },
});

/* ---------- Paragraph that can be connected to a story section (Direction tab) ---------- */
export const LinkParagraph = Paragraph.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      linkSid: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-link'),
        renderHTML: (a) => (a.linkSid ? { 'data-link': a.linkSid, class: 'linked-para' } : {}),
      },
    };
  },
});

/** Extensions that define the document schema (shared by every editor). */
export function baseExtensions(opts: { sidTaken?: (sid: string) => boolean } = {}): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: false,
      paragraph: false,
      blockquote: false,
      codeBlock: false,
      code: false,
      link: false,
      underline: false,
      strike: false,
    }),
    SidHeading.configure({ levels: [1, 2, 3, 4, 5, 6], ...(opts.sidTaken ? { sidTaken: opts.sidTaken } : {}) }),
    LinkParagraph,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Quote,
    NoLink,
    TimeTag,
  ];
}

let _schema: ReturnType<typeof getSchema> | null = null;
export const storySchema = () => (_schema ??= getSchema(baseExtensions()));

export function docFromJSON(json: unknown): PMNode | null {
  if (!json) return null;
  try {
    return storySchema().nodeFromJSON(json);
  } catch {
    return null;
  }
}

/* ---------- Character name detection ---------- */
export interface Matcher {
  regex: RegExp;
  lookup: Map<string, string>; // lower-cased term -> character id
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildMatcher(
  chars: { id: string; name: string; aliases: string[]; linksEnabled: boolean }[],
  language: string,
): Matcher | null {
  const lookup = new Map<string, string>();
  for (const c of chars) {
    if (!c.linksEnabled) continue;
    for (const raw of [c.name, ...c.aliases]) {
      const t = raw.trim().replace(/\s+/g, ' ');
      if (!t) continue;
      const k = t.toLowerCase();
      if (!lookup.has(k)) lookup.set(k, c.id);
    }
  }
  if (!lookup.size) return null;
  const alt = [...lookup.keys()]
    .sort((a, b) => b.length - a.length)
    .map((t) => escapeRe(t).replace(/ /g, '\\s+'))
    .join('|');
  const B = '[\\p{L}\\p{M}\\p{N}_]';
  // Arabic: allow attached prefixes و ف + ب ل ك (e.g. وأحمد، لأحمد، فبأحمد). Unprefixed match is tried first.
  const prefix = language === 'ar' ? '([وف]?[بلك]?)' : '()';
  const src = `(?<!${B})(?:(${alt})|${prefix}(${alt}))\\p{M}*(?!${B})`;
  return { regex: new RegExp(src, 'giu'), lookup };
}

export const charDetectKey = new PluginKey<DecorationSet>('charDetect');

function decorateBlock(doc: PMNode, node: PMNode, pos: number, m: Matcher, nolink: MarkType, out: Decoration[]) {
  const text = node.textBetween(0, node.content.size, undefined, '\ufffc');
  const re = m.regex;
  re.lastIndex = 0;
  let r: RegExpExecArray | null;
  while ((r = re.exec(text))) {
    if (r[0].length === 0) { re.lastIndex++; continue; }
    const name = r[1] ?? r[3];
    const pre = r[1] != null ? 0 : (r[2]?.length ?? 0);
    const id = m.lookup.get(name.toLowerCase().replace(/\s+/g, ' '));
    if (!id) continue;
    const from = pos + 1 + r.index + pre;
    const to = from + name.length;
    if (doc.rangeHasMark(from, to, nolink)) continue;
    out.push(Decoration.inline(from, to, { class: 'char-link', 'data-char': id, nodeName: 'span' }, { charId: id }));
  }
}

function fullDecorations(doc: PMNode, m: Matcher | null): DecorationSet {
  if (!m) return DecorationSet.empty;
  const nolink = doc.type.schema.marks.nolink;
  const out: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock) { decorateBlock(doc, node, pos, m, nolink, out); return false; }
    return true;
  });
  return DecorationSet.create(doc, out);
}

function changedRanges(tr: Transaction): [number, number][] {
  const maps = tr.mapping.maps;
  const res: [number, number][] = [];
  const carry = (from: number, to: number, i: number) => {
    for (let j = i + 1; j < maps.length; j++) { from = maps[j].map(from, -1); to = maps[j].map(to, 1); }
    res.push([from, to]);
  };
  tr.steps.forEach((step, i) => {
    let had = false;
    maps[i].forEach((_os, _oe, ns, ne) => { had = true; carry(ns, ne, i); });
    if (!had && (step instanceof AddMarkStep || step instanceof RemoveMarkStep)) carry(step.from, step.to, i);
  });
  return res;
}

export interface CharDetectOptions {
  getMatcher: () => Matcher | null;
  onCharClick: (charId: string, from: number, to: number, rect: DOMRect) => void;
}

export const CharacterDetect = Extension.create<CharDetectOptions>({
  name: 'characterDetect',
  addOptions() {
    return { getMatcher: () => null, onCharClick: () => {} };
  },
  addProseMirrorPlugins() {
    const opts = this.options;
    return [
      new Plugin<DecorationSet>({
        key: charDetectKey,
        state: {
          init: (_, state) => fullDecorations(state.doc, opts.getMatcher()),
          apply(tr, old, _o, state) {
            if (tr.getMeta(charDetectKey) === 'refresh') return fullDecorations(state.doc, opts.getMatcher());
            if (!tr.docChanged) return old;
            const m = opts.getMatcher();
            let set = old.map(tr.mapping, tr.doc);
            if (!m) return DecorationSet.empty;
            const nolink = state.schema.marks.nolink;
            const size = tr.doc.content.size;
            const done = new Set<number>();
            for (const [a, b] of changedRanges(tr)) {
              const from = Math.max(0, Math.min(a, size));
              const to = Math.max(from, Math.min(b, size));
              tr.doc.nodesBetween(from, to, (node, pos) => {
                if (!node.isTextblock) return true;
                if (done.has(pos)) return false;
                done.add(pos);
                const end = pos + node.nodeSize;
                set = set.remove(set.find(pos, end));
                const out: Decoration[] = [];
                decorateBlock(tr.doc, node, pos, m, nolink, out);
                set = set.add(tr.doc, out);
                return false;
              });
            }
            return set;
          },
        },
        props: {
          decorations: (state) => charDetectKey.getState(state),
          handleDOMEvents: {
            click(view, event) {
              const el = (event.target as HTMLElement | null)?.closest?.('.char-link') as HTMLElement | null;
              if (!el) return false;
              const pos = view.posAtDOM(el, 0);
              const set = charDetectKey.getState(view.state);
              const hit = set?.find(pos - 1, pos + 1).find((d) => d.from <= pos && d.to >= pos);
              const charId = (hit?.spec as { charId?: string } | undefined)?.charId ?? el.dataset.char;
              if (charId) opts.onCharClick(charId, hit?.from ?? pos, hit?.to ?? pos, el.getBoundingClientRect());
              return false;
            },
          },
        },
      }),
    ];
  },
});

/* ---------- Connector chips in the Direction tab ---------- */
export interface DirChipOptions {
  getSection: (sid: string) => { title: string; role: string } | null;
  onChipClick: (sid: string) => void;
}
export const dirChipKey = new PluginKey('dirChips');

export const DirectionChips = Extension.create<DirChipOptions>({
  name: 'directionChips',
  addOptions() {
    return { getSection: () => null, onChipClick: () => {} };
  },
  addProseMirrorPlugins() {
    const opts = this.options;
    return [
      new Plugin({
        key: dirChipKey,
        props: {
          decorations(state) {
            const decos: Decoration[] = [];
            state.doc.descendants((node, pos) => {
              if (node.type.name === 'paragraph' && node.attrs.linkSid) {
                const sid = node.attrs.linkSid as string;
                const sec = opts.getSection(sid);
                const label = sec ? `${sec.role} · ${sec.title || 'Untitled'}` : 'Missing section';
                decos.push(
                  Decoration.widget(
                    pos + 1,
                    () => {
                      const el = document.createElement('span');
                      el.className = 'dir-chip' + (sec ? '' : ' broken');
                      el.contentEditable = 'false';
                      el.textContent = (sec ? '↳ ' : '⚠ ') + label;
                      el.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); opts.onChipClick(sid); });
                      return el;
                    },
                    { side: -1, key: `${sid}:${label}`, stopEvent: () => true, ignoreSelection: true },
                  ),
                );
              }
              return !node.isTextblock;
            });
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
    ];
  },
});

/* ---------- Auto quotation: two typed quotation marks become Quotation style ---------- */
const QUOTE_CHARS = /["\u201c\u201d\u201e\u00ab\u00bb]/;
export const autoQuoteKey = new PluginKey<{ open: number | null }>('autoQuote');

/** Positions (in the new document) of quotation marks the user just typed. Pasted, dropped, undone or loaded text is ignored. */
function typedQuotes(trs: readonly Transaction[], doc: PMNode): number[] {
  const res: number[] = [];
  trs.forEach((tr, k) => {
    if (!tr.docChanged || tr.getMeta('paste') || tr.getMeta('uiEvent') || tr.getMeta('history$') || tr.getMeta('preventUpdate') !== undefined || tr.getMeta(autoQuoteKey)) return;
    tr.steps.forEach((step, i) => {
      if (!(step instanceof ReplaceStep) || step.slice.size === 0 || step.slice.size > 60 || step.slice.openStart || step.slice.openEnd) return;
      let text = '';
      step.slice.content.forEach((n) => { text += n.isText ? n.text! : '\ufffc'; });
      // typing on some phones replaces the whole word, so the mark may come together with letters
      if ((text.match(new RegExp(QUOTE_CHARS, 'g')) ?? []).length !== 1) return;
      const old = tr.docs[i].textBetween(step.from, step.to, '\n', '\ufffc');
      if (QUOTE_CHARS.test(old)) return;
      let pos = step.from + text.search(QUOTE_CHARS);
      pos = tr.mapping.slice(i + 1).map(pos, 1);
      for (let j = k + 1; j < trs.length; j++) pos = trs[j].mapping.map(pos, 1);
      if (pos < doc.content.size && QUOTE_CHARS.test(doc.textBetween(pos, pos + 1, '\n', '\ufffc'))) res.push(pos);
    });
  });
  return res;
}

export const AutoQuote = Extension.create<{ enabled: () => boolean }>({
  name: 'autoQuote',
  addOptions() {
    return { enabled: () => false };
  },
  addProseMirrorPlugins() {
    const opts = this.options;
    return [
      new Plugin<{ open: number | null }>({
        key: autoQuoteKey,
        state: {
          init: () => ({ open: null }),
          apply(tr, v) {
            const m = tr.getMeta(autoQuoteKey) as { open: number | null } | undefined;
            if (m) return m;
            if (v.open === null || !tr.docChanged) return v;
            const r = tr.mapping.mapResult(v.open, 1);
            return { open: r.deletedAfter ? null : r.pos };
          },
        },
        appendTransaction(trs, _old, state) {
          if (!opts.enabled()) return null;
          const typed = typedQuotes(trs, state.doc);
          if (typed.length !== 1) return null;
          const close = typed[0];
          const open = autoQuoteKey.getState(state)?.open ?? null;
          const $close = state.doc.resolve(close);
          const pair = open !== null && open < close && state.doc.resolve(open).sameParent($close)
            && QUOTE_CHARS.test(state.doc.textBetween(open, open + 1, '\n', '\ufffc'))
            && state.doc.textBetween(open + 1, close, '\n', '\ufffc').trim() !== '';
          if (!pair) return state.tr.setMeta(autoQuoteKey, { open: close });
          const type = state.schema.marks.quote;
          const atEnd = state.selection.empty && state.selection.from === close + 1;
          const tr = state.tr.delete(close, close + 1).delete(open!, open! + 1).addMark(open!, close - 1, type.create()).setMeta(autoQuoteKey, { open: null });
          if (atEnd) { tr.setSelection(TextSelection.create(tr.doc, close - 1)); tr.setStoredMarks(tr.selection.$from.marks().filter((m) => m.type !== type)); }
          return tr;
        },
      }),
    ];
  },
});
