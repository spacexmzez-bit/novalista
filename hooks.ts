import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, storyDocId, type Book } from './db';
import { docFromJSON } from './extensions';
import { getOutline, type Section } from './outline';

/** Outline of the saved story (for tabs other than Story). */
export function useOutline(book: Book): Section[] | undefined {
  const row = useLiveQuery(() => db.docs.get(storyDocId(book.id)), [book.id]);
  return useMemo(() => {
    if (row === undefined) return undefined;
    const doc = docFromJSON(row?.content);
    return doc ? getOutline(doc, book) : [];
  }, [row, book]);
}
