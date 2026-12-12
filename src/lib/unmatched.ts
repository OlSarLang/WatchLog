/**
 * Titles from a TV Time / Trakt / Letterboxd import that couldn't be matched to TMDB automatically
 * (or were matched under a different name, so worth a check). Everything the export said about
 * them is kept: episode numbers + watch dates, movie watch date and rating. Linking one to the
 * right TMDB title later applies all of it, exactly like the import would have.
 *
 * Kept on this device only (not in backups): it's a to-do list for after an import.
 */
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { del, get, set } from 'idb-keyval';
import { emptyData, pickData, ratingKey, useStore } from '../store';
import type { AppData, ShowStatus, TrackedShow } from '../types';
import { isEnded, nextUp } from './episodes';
import { getMovie, getShow, toTrackedMovie, toTrackedShow } from './tmdb';

export interface UnmatchedItem {
  id: string;
  source: string; // "TV Time", "Trakt", "Letterboxd"
  kind: 'tv' | 'movie';
  name: string;
  year?: number;
  tvdbId?: number;
  /** Shows: "season:episode" -> when watched (undefined = date unknown) */
  episodes?: [string, number | undefined][];
  archived?: boolean;
  /** Movies */
  watched?: boolean;
  watchedAt?: number;
  rating?: number;
  ratedAt?: number;
  /** Set when the import matched it, but under a different title: "check this one". */
  matched?: { id: number; title: string; year?: string };
  addedAt: number;
}

const normName = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const itemId = (kind: 'tv' | 'movie', name: string, year?: number) => `${kind}:${normName(name)}:${year ?? ''}`;

interface ImportShowLike {
  name: string;
  year?: number;
  tvdbId?: number;
  archived: boolean;
  episodes: Map<string, number | undefined>;
  rating?: number;
  ratedAt?: number;
}
interface ImportMovieLike {
  name: string;
  year?: number;
  watched: boolean;
  watchedAt?: number;
  rating?: number;
  ratedAt?: number;
}

export const fromShow = (s: ImportShowLike, source: string): UnmatchedItem => ({
  id: itemId('tv', s.name || `tvdb ${s.tvdbId}`, s.year),
  source,
  kind: 'tv',
  name: s.name || `TVDB #${s.tvdbId}`,
  year: s.year,
  tvdbId: s.tvdbId,
  episodes: [...s.episodes],
  archived: s.archived,
  rating: s.rating,
  ratedAt: s.ratedAt,
  addedAt: Date.now(),
});

export const fromMovie = (m: ImportMovieLike, source: string): UnmatchedItem => ({
  id: itemId('movie', m.name, m.year),
  source,
  kind: 'movie',
  name: m.name,
  year: m.year,
  watched: m.watched,
  watchedAt: m.watchedAt,
  rating: m.rating,
  ratedAt: m.ratedAt,
  addedAt: Date.now(),
});

/** Status for an imported show: what you've watched decides it, like TV Time did. */
export function importStatus(show: TrackedShow, w: Record<string, number>, archived: boolean): ShowStatus {
  const count = Object.keys(w).length;
  if (count === 0) return archived ? 'dropped' : 'plan';
  if (!nextUp(show, w) && isEnded(show)) return 'finished';
  if (archived) return 'dropped';
  return 'watching';
}

const idbStorage: StateStorage = {
  getItem: async (name) => (await get<string>(name)) ?? null,
  setItem: (name, value) => set(name, value),
  removeItem: (name) => del(name),
};

interface UnmatchedState {
  items: UnmatchedItem[];
  /** Add/replace items, and drop ones a newer import did match. */
  update: (add: UnmatchedItem[], resolvedIds: string[]) => void;
  remove: (id: string) => void;
  clear: () => void;
}

export const useUnmatched = create<UnmatchedState>()(
  persist(
    (setState) => ({
      items: [],
      update: (add, resolvedIds) =>
        setState((s) => {
          const map = new Map(s.items.map((i) => [i.id, i]));
          for (const id of resolvedIds) map.delete(id);
          for (const i of add) map.set(i.id, i);
          return { items: [...map.values()] };
        }),
      remove: (id) => setState((s) => ({ items: s.items.filter((i) => i.id !== id) })),
      clear: () => setState({ items: [] }),
    }),
    { name: 'watchlog-unmatched', storage: createJSONStorage(() => idbStorage) },
  ),
);

/** Short description of what linking will bring in. */
export function describeItem(i: UnmatchedItem) {
  if (i.kind === 'tv') {
    const eps = (i.episodes ?? [])
      .map(([k, t]) => {
        const [s, e] = k.split(':').map(Number);
        return { s, e, t };
      })
      .filter((x) => x.s > 0)
      .sort((a, b) => a.s - b.s || a.e - b.e);
    const ratingNote = i.rating ? ` · ★ ${i.rating}` : '';
    if (!eps.length) {
      return (i.archived ? 'Followed, then archived · no episodes watched' : 'Followed · no episodes watched') + ratingNote;
    }
    const code = (x: { s: number; e: number }) => `S${String(x.s).padStart(2, '0')}E${String(x.e).padStart(2, '0')}`;
    const last = Math.max(...eps.map((x) => x.t ?? 0));
    const range = eps.length > 1 ? `${code(eps[0])} → ${code(eps[eps.length - 1])}` : code(eps[0]);
    return (
      `${eps.length} episode${eps.length === 1 ? '' : 's'} watched (${range})${last > 1 ? ` · last ${new Date(last).toLocaleDateString()}` : ''}` +
      ratingNote
    );
  }
  const parts = [
    i.watched ? `Watched${i.watchedAt ? ` ${new Date(i.watchedAt).toLocaleDateString()}` : ''}` : 'On your watchlist',
    i.rating ? `★ ${i.rating}` : '',
  ];
  return parts.filter(Boolean).join(' · ');
}

/**
 * Link an item to a TMDB title and import everything it carried.
 * Returns the title's name and an undo function.
 */
export async function linkItem(item: UnmatchedItem, tmdbId: number) {
  const before = pickData(useStore.getState());
  const data: AppData = emptyData();
  let title: string;
  if (item.kind === 'tv') {
    const show = toTrackedShow(await getShow(tmdbId), 'watching');
    const w: Record<string, number> = {};
    for (const [k, t] of item.episodes ?? []) w[k] = t ?? 1; // 1 = watched, date unknown
    show.status = importStatus(show, w, !!item.archived);
    data.shows[show.id] = show;
    if (Object.keys(w).length) data.watched[show.id] = w;
    if (item.rating) data.ratings[ratingKey('show', show.id)] = { stars: item.rating, at: item.ratedAt ?? Date.now() };
    title = show.name;
  } else {
    const d = await getMovie(tmdbId);
    data.movies[d.id] = {
      ...toTrackedMovie(d, item.watched ? 'watched' : 'watchlist'),
      watchedAt: item.watched ? item.watchedAt : undefined,
      addedAt: item.watchedAt ?? Date.now(),
    };
    if (item.rating) data.ratings[ratingKey('movie', d.id)] = { stars: item.rating, at: item.ratedAt ?? Date.now() };
    title = d.title;
  }
  useStore.getState().merge(data);
  useUnmatched.getState().remove(item.id);
  return {
    title,
    undo: () => {
      useStore.getState().replaceAll(before);
      useUnmatched.getState().update([item], []);
    },
  };
}
