import { useState } from 'react';

/** Lowercase, no accents, no punctuation: "Amélie" matches "amelie", "Grey's" matches "greys". */
export const normTitle = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export function matchesSearch(title: string, query: string) {
  const q = normTitle(query);
  if (!q) return true;
  const t = normTitle(title);
  return q.split(' ').every((word) => t.includes(word));
}

export type SortId = 'recent' | 'title' | 'rating' | 'release';
export const SORT_LABELS: Record<SortId, string> = {
  recent: 'Recent',
  title: 'A–Z',
  rating: 'My rating',
  release: 'Release date',
};
export const SORT_IDS = Object.keys(SORT_LABELS) as SortId[];

export interface Sortable {
  title: string;
  recent: number; // bigger = more recent
  stars?: number;
  release?: string; // "YYYY" or "YYYY-MM-DD"
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
// "The Office" sorts under O.
const sortTitle = (t: string) => t.replace(/^(the|a|an)\s+/i, '');

export function compareBy(sort: SortId) {
  return (a: Sortable, b: Sortable) => {
    switch (sort) {
      case 'title':
        return collator.compare(sortTitle(a.title), sortTitle(b.title));
      case 'rating':
        // Rated first, best first; unrated at the end.
        return (b.stars ?? -1) - (a.stars ?? -1) || b.recent - a.recent;
      case 'release':
        // Newest first; unknown dates at the end.
        return (b.release ?? '').localeCompare(a.release ?? '') || collator.compare(a.title, b.title);
      default:
        return b.recent - a.recent;
    }
  };
}

/** A string setting kept in localStorage (survives restarts), e.g. the chosen sort. */
export function useStoredChoice<T extends string>(key: string, allowed: readonly T[], initial: T) {
  const [v, setV] = useState<T>(() => {
    const s = localStorage.getItem(key) as T | null;
    return s && allowed.includes(s) ? s : initial;
  });
  return [
    v,
    (nv: T) => {
      localStorage.setItem(key, nv);
      setV(nv);
    },
  ] as const;
}

/** Text kept for the session (the library search box). */
export function useSessionText(key: string) {
  const [v, setV] = useState(() => sessionStorage.getItem(key) ?? '');
  return [
    v,
    (nv: string) => {
      sessionStorage.setItem(key, nv);
      setV(nv);
    },
  ] as const;
}
