import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { del, get, set as idbSet } from 'idb-keyval';
import type { AppData, CustomList, Ep, FollowedPerson, MovieStatus, Rating, ShowStatus, TrackedMovie, TrackedShow } from './types';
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
  setIncludeSpecials: (id: number, on: boolean) => void;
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
  /** Private note on a show/movie ("show:<id>" / "movie:<id>"). Empty text deletes it. */
  setNote: (key: string, text: string) => void;
  /** Where you stopped ("ep:<showId>:<s>:<e>" / "movie:<id>"), in seconds. null clears it. */
  setPaused: (key: string, seconds: number | null) => void;
  /** Replace everything (used by Undo after a backup import). */
  replaceAll: (data: AppData) => void;
  merge: (data: AppData) => void;
  /** Follow a person for new-release notifications. `creditIds` is their current full filmography ("tv:<id>"/"movie:<id>"), so it never notifies about their back catalog. */
  followPerson: (p: { id: number; name: string; profilePath: string | null }, creditIds: string[]) => void;
  unfollowPerson: (id: number) => void;
  /** Refresh a followed person's known credits after a background check (lib/refresh.ts). */
  setFollowedPerson: (id: number, patch: Partial<FollowedPerson>) => void;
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
  // Notes and pause points: the newer one wins.
  const newer = <T extends { at: number }>(a: Record<string, T> = {}, b: Record<string, T> = {}) => {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) if (!out[k] || v.at > out[k].at) out[k] = v;
    return out;
  };
  // Followed people: same person on both sides -> combine known credits, keep the oldest follow date.
  const people = { ...(cur.people ?? {}) };
  for (const p of Object.values(inc.people ?? {})) {
    const c = people[p.id];
    people[p.id] = !c
      ? p
      : {
          ...(p.fetchedAt > c.fetchedAt ? p : c),
          followedAt: Math.min(c.followedAt, p.followedAt),
          knownCredits: [...new Set([...c.knownCredits, ...p.knownCredits])],
        };
  }
  return { shows, movies, watched, ratings, lists, notes: newer(cur.notes, inc.notes), paused: newer(cur.paused, inc.paused), people };
}

/** An empty library. */
export const emptyData = (): AppData => ({ shows: {}, movies: {}, watched: {}, ratings: {}, lists: {}, notes: {}, paused: {}, people: {} });

/** Just the saved data out of the store (everything that goes into backups and sync). */
export const pickData = (s: AppData): AppData => ({
  shows: s.shows,
  movies: s.movies,
  watched: s.watched,
  ratings: s.ratings,
  lists: s.lists,
  notes: s.notes,
  paused: s.paused,
  people: s.people,
});

/** Copy of a record without the keys that match. Returns the same object if nothing matched. */
function without<T>(rec: Record<string, T>, match: (k: string) => boolean) {
  const keys = Object.keys(rec).filter(match);
  if (!keys.length) return rec;
  const out = { ...rec };
  for (const k of keys) delete out[k];
  return out;
}

export const pauseKey = (showId: number, season: number, episode: number) => `ep:${showId}:${season}:${episode}`;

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
export const episodeRatingKey = (showId: number, season: number, episode: number) => `episode:${showId}:${season}:${episode}`;

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      shows: {},
      movies: {},
      watched: {},
      ratings: {},
      lists: {},
      notes: {},
      paused: {},
      people: {},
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

      setIncludeSpecials: (id, on) =>
        set((s) => (s.shows[id] ? { shows: { ...s.shows, [id]: { ...s.shows[id], includeSpecials: on } } } : {})),

      removeShow: (id) =>
        set((s) => {
          const shows = { ...s.shows };
          const watched = { ...s.watched };
          const ratings = { ...s.ratings };
          delete shows[id];
          delete watched[id];
          delete ratings[ratingKey('show', id)];
          for (const k of Object.keys(ratings)) if (k.startsWith(`season:${id}:`) || k.startsWith(`episode:${id}:`)) delete ratings[k];
          return {
            shows,
            watched,
            ratings,
            lists: withoutItem(s.lists, ratingKey('show', id)),
            notes: without(s.notes, (k) => k === ratingKey('show', id)),
            paused: without(s.paused, (k) => k.startsWith(`ep:${id}:`)),
          };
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
          // Watched now, so any "stopped at" for these episodes is done with.
          const paused = isWatched ? without(s.paused, (k) => eps.some((e) => k === pauseKey(showId, e.season, e.episode))) : s.paused;
          return { watched: { ...s.watched, [showId]: cur }, shows, paused };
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
            paused: status === 'watched' ? without(s.paused, (k) => k === ratingKey('movie', id)) : s.paused,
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
          return {
            movies,
            ratings,
            lists: withoutItem(s.lists, ratingKey('movie', id)),
            notes: without(s.notes, (k) => k === ratingKey('movie', id)),
            paused: without(s.paused, (k) => k === ratingKey('movie', id)),
          };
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

      setNote: (key, text) =>
        set((s) => {
          const t = text.trim();
          if (!t) return { notes: without(s.notes, (k) => k === key) };
          if (s.notes[key]?.text === t) return {};
          return { notes: { ...s.notes, [key]: { text: t, at: Date.now() } } };
        }),

      setPaused: (key, seconds) =>
        set((s) =>
          seconds && seconds > 0
            ? { paused: { ...s.paused, [key]: { seconds: Math.round(seconds), at: Date.now() } } }
            : { paused: without(s.paused, (k) => k === key) },
        ),

      replaceAll: (data) => set({ ...emptyData(), ...pickData(data) }),

      merge: (data) => set((s) => mergeData(s, data)),

      followPerson: (p, creditIds) =>
        set((s) =>
          s.people[p.id]
            ? {}
            : {
                people: {
                  ...s.people,
                  [p.id]: { id: p.id, name: p.name, profilePath: p.profilePath, followedAt: Date.now(), knownCredits: creditIds, fetchedAt: Date.now() },
                },
              },
        ),

      unfollowPerson: (id) =>
        set((s) => {
          const people = { ...s.people };
          delete people[id];
          return { people };
        }),

      setFollowedPerson: (id, patch) =>
        set((s) => (s.people[id] ? { people: { ...s.people, [id]: { ...s.people[id], ...patch } } } : {})),

    }),
    {
      name: 'watchlog',
      version: 1,
      storage: createJSONStorage(() => idbStorage),
      partialize: (s) => pickData(s),
      onRehydrateStorage: () => () => useStore.setState({ hydrated: true }),
    },
  ),
);

export function exportBackup(): string {
  return JSON.stringify({
    app: 'watchlog',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: pickData(useStore.getState()),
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
  // Older backups don't have every field yet.
  return { ...emptyData(), ...pickData({ ...emptyData(), ...j.data }) };
}
