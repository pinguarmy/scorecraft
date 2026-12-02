import { useMemo, useState } from 'react';
import type { LibraryItem } from './library-items';

/** Below this many scores the plain list is easier to scan than a search box. */
export const SEARCH_THRESHOLD = 8;

const fold = (value: string) =>
  value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/(\p{Script=Latin})\p{Mark}+/gu, '$1')
    // Recompose characters such as voiced kana so substring matching still distinguishes カ from ガ.
    .normalize('NFC')
    .trim();

/**
 * Filter My scores by title, composer and source filename. Every word must match, in any order.
 * Filtering never changes an item's saved state or its order.
 */
export function useLibraryDiscovery(documents: readonly LibraryItem[]) {
  const [query, setQuery] = useState('');
  const searchable = documents.length >= SEARCH_THRESHOLD;
  const terms = searchable ? fold(query) : '';
  const visible = useMemo(() => {
    if (!terms) return documents;
    const words = terms.split(/\s+/);
    return documents.filter((item) => {
      const haystack = fold(`${item.title} ${item.composer ?? ''} ${item.source ?? ''}`);
      return words.every((word) => haystack.includes(word));
    });
  }, [documents, terms]);
  return { query, setQuery, searchable, filtering: Boolean(terms), visible };
}
