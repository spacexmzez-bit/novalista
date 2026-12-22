import { useEditorState, type Editor } from '@tiptap/react';
import type { ReactNode } from 'react';
import { roleOf, type Book } from './db';
import { quoteActive } from './extensions';
import { I } from './ui';
import { Select } from './Select';

export function setBlock(editor: Editor, v: string) {
  const ch = editor.chain().focus();
  if (v === 'p') return ch.setParagraph().run();
  const level = Number(v) as 1 | 2 | 3 | 4 | 5 | 6;
  // keep the heading's stable id when only the level changes
  if (editor.isActive('heading')) return ch.updateAttributes('heading', { level }).run();
  return ch.setNode('heading', { level }).run();
}

export function Toolbar({ editor, book, reduced, autoQuote, children }: { editor: Editor; book: Book; reduced?: boolean; autoQuote?: { on: boolean; toggle: () => void }; children?: ReactNode }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      quote: !reduced && quoteActive(e.state),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      align: (['left', 'center', 'right', 'justify'] as const).find((a) => e.isActive({ textAlign: a })) ?? '',
      block: e.isActive('heading') ? String(e.getAttributes('heading').level) : 'p',
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const btn = (active: boolean, onClick: () => void, label: string, content: ReactNode, disabled = false) => (
    <button type="button" className={'tb' + (active ? ' on' : '')} title={label} aria-label={label} aria-pressed={active} disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{content}</button>
  );
  const c = () => editor.chain().focus();
  return (
    <div className="toolbar" role="toolbar">
      <Select className="tb-select" value={s.block} onChange={(v) => setBlock(editor, v)} label="Text size" keepFocus options={[
        { value: 'p', label: `Body (H${book.bodyLevel} size)` },
        ...[1, 2, 3, 4, 5, 6].map((l) => {
          const r = roleOf(book, l);
          return { value: String(l), label: `H${l}`, hint: l === book.bodyLevel ? 'body size' : r !== 'none' && !reduced ? r : undefined };
        }),
      ]} />
      <span className="tb-sep" />
      {btn(s.bold, () => c().toggleBold().run(), 'Bold (Ctrl+B)', <b>B</b>)}
      {btn(s.italic, () => c().toggleItalic().run(), 'Italic (Ctrl+I)', <i style={{ fontFamily: 'Georgia, serif' }}>I</i>)}
      {!reduced && btn(s.quote, () => c().toggleQuote().run(), 'Quotation — character speech (Ctrl+Shift+Q)', <span className="tb-quote">❝</span>)}
      <span className="tb-sep" />
      {btn(s.align === 'left', () => c().setTextAlign('left').run(), 'Align left', I.alignLeft)}
      {btn(s.align === 'center', () => c().setTextAlign('center').run(), 'Center', I.alignCenter)}
      {btn(s.align === 'right', () => c().setTextAlign('right').run(), 'Align right', I.alignRight)}
      {btn(s.align === 'justify', () => c().setTextAlign('justify').run(), 'Justify', I.alignJustify)}
      {autoQuote && <>
        <span className="tb-sep" />
        {btn(autoQuote.on, autoQuote.toggle, autoQuote.on ? 'Auto quotation is on: text typed between two quotation marks becomes a Quotation' : 'Auto quotation is off', <span className="tb-autoq">❝<small>auto</small></span>)}
      </>}
      <span className="tb-sep" />
      {btn(s.bullet, () => c().toggleBulletList().run(), 'Bullet list', I.bullets)}
      {btn(s.ordered, () => c().toggleOrderedList().run(), 'Numbered list', I.numbers)}
      <span className="tb-sep" />
      {btn(false, () => c().undo().run(), 'Undo', I.undo, !s.canUndo)}
      {btn(false, () => c().redo().run(), 'Redo', I.redo, !s.canRedo)}
      {children && <span className="tb-sep" />}
      {children}
    </div>
  );
}
