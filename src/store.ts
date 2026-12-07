import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { del, get, set as idbSet } from 'idb-keyval';
import type { AppData, CustomList, Ep, MovieStatus, Rating, ShowStatus, TrackedMovie, TrackedShow } from './types';
import { epKey, isEnded, nextUp } from './lib/episodes';

// IndexedDB has far more room than localStorage, which matters for big TV Time imports.
const idbStorage: StateStorage = {
  getItem: async (name) => (await get<string>(name)) ?? null,
  setItem: (name, value) => idbSet(name, value),
  removeItem: (name) => del(name),
};

interface State extends AppData {
  hydrated: boolean;
  /** Insert or refresh shows. Existing shows keep their status and added date. */
  saveShows: (shows: TrackedShow[]) => void;
  setShowStatus: (id: number, status: ShowStatus) => void;
  removeShow: (id: number) => void;
  setWatched: (showId: number, eps: Ep[], watched: boolean) => void;
  /** Change when an already-watched episode was watched. */
  setEpisodeWatchedAt: (showId: number, ep: Ep, at: number) => void;
  /** Insert or refresh a movie. Existing movies keep their status and dates. */
  saveMovie: (movie: TrackedMovie) => void;
  saveMovies: (movies: TrackedMovie[]) => void;
  setMovieStatus: (id: number, status: MovieStatus) => void;
  setMovieWatchedAt: (id: number, at: number) => void;
  removeMovie: (id: number) => void;
  /** Update a rating ("show:<id>" / "movie:<id>"). Pass null to clear stars or reaction. */
  setRating: (key: string, patch: { stars?: number | null; reaction?: Rating['reaction'] | null }) => void;
  /** Custom lists. Returns the new list's id. */
  createList: (name: string) => string;
  renameList: (id: string, name: string) => void;
  deleteList: (id: string) => void;
  /** Add or remove an item ("show:<id>" / "movie:<id>") from a list. */
  setInList: (listId: string, item: string, inList: boolean) => void;
  /** Replace everything (used by Undo after a backup import). */
  replaceAll: (data: AppData) => void;
  merge: (data: AppData) => void;
  clearAll: () => void;
}

export function mergeData(cur: AppData, inc: AppData): AppData {
  const shows = { ...cur.shows };
  for (const s of Object.values(inc.shows)) {
    const c = shows[s.id];
    shows[s.id] = !c
      ? s
      : { ...(s.fetchedAt > c.fetchedAt ? s : c), status: c.status, addedAt: Math.min(c.addedAt, s.addedAt) };
  }
  const watched = { ...cur.watched };
  for (const [id, eps] of Object.entries(inc.watched)) {
    const merged = { ...(watched[+id] ?? {}) };
    for (const [k, t] of Object.entries(eps)) merged[k] = merged[k] ? Math.min(merged[k], t) : t;
    watched[+id] = merged;
  }
  const movies = { ...cur.movies };
  for (const m of Object.values(inc.movies)) {
    const c = movies[m.id];
    if (!c) movies[m.id] = m;
    else if (m.status === 'watched' && c.status === 'watchlist') movies[m.id] = { ...c, status: 'watched', watchedAt: m.watchedAt };
  }
  const ratings = { ...cur.ratings };
  for (const [k, r] of Object.entries(inc.ratings ?? {})) {
    if (!ratings[k] || r.at > ratings[k].at) ratings[k] = r;
  }
  // Lists: same list on both sides -> keep the newer name and combine the items.
  const lists = { ...(cur.lists ?? {}) };
  for (const l of Object.values(inc.lists ?? {})) {
    const c = lists[l.id];
    lists[l.id] = !c
      ? l
      : {
          ...(l.updatedAt > c.updatedAt ? l : c),
          items: [...new Set([...c.items, ...l.items])],
          updatedAt: Math.max(c.updatedAt, l.updatedAt),
        };
  }
  return { shows, movies, watched, ratings, lists };
}

/** Remove one item from every list (when a show or movie is removed). */
function withoutItem(lists: Record<string, CustomList>, item: string) {
  let changed = false;
  const out: Record<string, CustomList> = {};
  for (const l of Object.values(lists)) {
    if (l.items.includes(item)) {
      changed = true;
      out[l.id] = { ...l, items: l.items.filter((x) => x !== item), updatedAt: Date.now() };
    } else out[l.id] = l;
  }
  return changed ? out : lists;
}

export const ratingKey = (kind: 'show' | 'movie', id: number) => `${kind}:${id}`;
export const seasonRatingKey = (showId: number, season: number) => `season:${showId}:${season}`;

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      shows: {},
      movies: {},
      watched: {},
      ratings: {},
      lists: {},
      hydrated: false,

      saveShows: (list) =>
        set((s) => {
          const shows = { ...s.shows };
          for (const show of list) {
            const c = shows[show.id];
            shows[show.id] = c ? { ...show, status: c.status, addedAt: c.addedAt } : show;
          }
          return { shows };
        }),

      setShowStatus: (id, status) =>
        set((s) => (s.shows[id] ? { shows: { ...s.shows, [id]: { ...s.shows[id], status } } } : {})),

      removeShow: (id) =>
        set((s) => {
          const shows = { ...s.shows };
          const watched = { ...s.watched };
          const ratings = { ...s.ratings };
          delete shows[id];
          delete watched[id];
          delete ratings[ratingKey('show', id)];
          for (const k of Object.keys(ratings)) if (k.startsWith(`season:${id}:`)) delete ratings[k];
          return { shows, watched, ratings, lists: withoutItem(s.lists, ratingKey('show', id)) };
        }),

      setWatched: (showId, eps, isWatched) =>
        set((s) => {
          const cur = { ...(s.watched[showId] ?? {}) };
          const now = Date.now();
          for (const ep of eps) {
            const k = epKey(ep.season, ep.episode);
            if (isWatched) cur[k] ??= now;
            else delete cur[k];
          }
          let shows = s.shows;
          const show = s.shows[showId];
          if (show) {
            // Keep the show's status in sync with what's been watched, like TV Time did.
            let status = show.status;
            const next = nextUp(show, cur);
            if (isWatched && (status === 'plan' || status === 'dropped')) status = 'watching';
            if (isWatched && !next && isEnded(show)) status = 'finished';
            if (!isWatched && status === 'finished' && next) status = 'watching';
            if (status !== show.status) shows = { ...shows, [showId]: { ...show, status } };
          }
          return { watched: { ...s.watched, [showId]: cur }, shows };
        }),

      setEpisodeWatchedAt: (showId, ep, at) =>
        set((s) => {
          const k = epKey(ep.season, ep.episode);
          if (!s.watched[showId]?.[k]) return {};
          return { watched: { ...s.watched, [showId]: { ...s.watched[showId], [k]: at } } };
        }),

      saveMovie: (movie) => get().saveMovies([movie]),

      saveMovies: (list) =>
        set((s) => {
          const movies = { ...s.movies };
          for (const movie of list) {
            const c = movies[movie.id];
            movies[movie.id] = c ? { ...movie, status: c.status, addedAt: c.addedAt, watchedAt: c.watchedAt } : movie;
          }
          return { movies };
        }),

      setMovieStatus: (id, status) =>
        set((s) => {
          const m = s.movies[id];
          if (!m) return {};
          return {
            movies: { ...s.movies, [id]: { ...m, status, watchedAt: status === 'watched' ? Date.now() : undefined } },
          };
        }),

      setMovieWatchedAt: (id, at) =>
        set((s) => (s.movies[id]?.status === 'watched' ? { movies: { ...s.movies, [id]: { ...s.movies[id], watchedAt: at } } } : {})),

      removeMovie: (id) =>
        set((s) => {
          const movies = { ...s.movies };
          const ratings = { ...s.ratings };
          delete movies[id];
          delete ratings[ratingKey('movie', id)];
          return { movies, ratings, lists: withoutItem(s.lists, ratingKey('movie', id)) };
        }),

      setRating: (key, patch) =>
        set((s) => {
          const next: Rating = { ...s.ratings[key], at: Date.now() };
          if (patch.stars !== undefined) next.stars = patch.stars ?? undefined;
          if (patch.reaction !== undefined) next.reaction = patch.reaction ?? undefined;
          const ratings = { ...s.ratings };
          if (next.stars || next.reaction) ratings[key] = next;
          else delete ratings[key];
          return { ratings };
        }),

      createList: (name) => {
        const id = `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        const now = Date.now();
        set((s) => ({ lists: { ...s.lists, [id]: { id, name: name.trim(), items: [], createdAt: now, updatedAt: now } } }));
        return id;
      },

      renameList: (id, name) =>
        set((s) => (s.lists[id] ? { lists: { ...s.lists, [id]: { ...s.lists[id], name: name.trim(), updatedAt: Date.now() } } } : {})),

      deleteList: (id) =>
        set((s) => {
          const lists = { ...s.lists };
          delete lists[id];
          return { lists };
        }),

      setInList: (listId, item, inList) =>
        set((s) => {
          const l = s.lists[listId];
          if (!l || l.items.includes(item) === inList) return {};
          const items = inList ? [...l.items, item] : l.items.filter((x) => x !== item);
          return { lists: { ...s.lists, [listId]: { ...l, items, updatedAt: Date.now() } } };
        }),

      replaceAll: (data) =>
        set({ shows: data.shows, movies: data.movies, watched: data.watched, ratings: data.ratings, lists: data.lists }),

      merge: (data) => set((s) => mergeData(s, data)),

      clearAll: () => set({ shows: {}, movies: {}, watched: {}, ratings: {}, lists: {} }),
    }),
    {
      name: 'watchlog',
      version: 1,
      storage: createJSONStorage(() => idbStorage),
      partialize: (s) => ({ shows: s.shows, movies: s.movies, watched: s.watched, ratings: s.ratings, lists: s.lists }),
      onRehydrateStorage: () => () => useStore.setState({ hydrated: true }),
    },
  ),
);

export function exportBackup(): string {
  const { shows, movies, watched, ratings, lists } = useStore.getState();
  return JSON.stringify({
    app: 'watchlog',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: { shows, movies, watched, ratings, lists },
  });
}

export function parseBackup(text: string): AppData {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error("This doesn't look like a Watchlog backup file.");
  }
  if (j?.app !== 'watchlog' || !j.data) throw new Error("This doesn't look like a Watchlog backup file.");
  return {
    shows: j.data.shows ?? {},
    movies: j.data.movies ?? {},
    watched: j.data.watched ?? {},
    ratings: j.data.ratings ?? {},
    lists: j.data.lists ?? {},
  };
}
