import type { EpisodeRef, MovieStatus, ShowStatus, TrackedMovie, TrackedShow } from '../types';

const BASE = 'https://api.themoviedb.org/3';
const KEY_STORAGE = 'watchlog.tmdbKey';

export function getApiKey() {
  return localStorage.getItem(KEY_STORAGE)?.trim() ?? '';
}
export function setApiKey(key: string) {
  localStorage.setItem(KEY_STORAGE, key.trim());
}

type ImgSize = 'w92' | 'w185' | 'w342' | 'w500' | 'w780' | 'w1280';
export function img(path: string | null | undefined, size: ImgSize = 'w342') {
  return path ? `https://image.tmdb.org/t/p/${size}${path}` : undefined;
}

// Keep at most a handful of requests in flight so big imports don't hit the rate limit.
const MAX_CONCURRENT = 6;
let active = 0;
const waiting: (() => void)[] = [];
function acquire(): Promise<void> {
  if (active < MAX_CONCURRENT) {
    active++;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(resolve));
}
function release() {
  const next = waiting.shift();
  if (next) next();
  else active--;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class TmdbError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

export async function tmdb<T>(
  path: string,
  params: Record<string, string | number | undefined> = {},
  key = getApiKey(),
): Promise<T> {
  if (!key) throw new TmdbError('No TMDB API key set', 0);
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  }
  const headers: Record<string, string> = { accept: 'application/json' };
  // Support both the v4 "Read Access Token" (a JWT) and the v3 "API Key".
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  else url.searchParams.set('api_key', key);

  await acquire();
  try {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, { headers });
      if (res.status === 429 && attempt < 5) {
        const retryAfter = Number(res.headers.get('retry-after'));
        await sleep((retryAfter > 0 ? retryAfter : attempt + 1) * 1000);
        continue;
      }
      if (!res.ok) {
        const msg =
          res.status === 401 ? 'Invalid TMDB API key' : res.status === 404 ? 'Not found on TMDB' : `TMDB error ${res.status}`;
        throw new TmdbError(msg, res.status);
      }
      return (await res.json()) as T;
    }
  } finally {
    release();
  }
}

export interface TmdbEpisode {
  id: number;
  season_number: number;
  episode_number: number;
  name: string;
  overview?: string;
  air_date: string | null;
  runtime?: number | null;
  still_path?: string | null;
}

export interface TmdbShow {
  id: number;
  name: string;
  overview?: string;
  poster_path: string | null;
  backdrop_path: string | null;
  first_air_date?: string;
  status?: string;
  episode_run_time?: number[];
  genres?: { id: number; name: string }[];
  networks?: { name: string }[];
  seasons?: { season_number: number; episode_count: number; air_date: string | null; name: string }[];
  last_episode_to_air?: TmdbEpisode | null;
  next_episode_to_air?: TmdbEpisode | null;
}

export interface TmdbMovie {
  id: number;
  title: string;
  overview?: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date?: string;
  runtime?: number | null;
  genres?: { id: number; name: string }[];
}

export interface TmdbSearchItem {
  id: number;
  media_type?: 'tv' | 'movie' | 'person';
  name?: string;
  title?: string;
  poster_path?: string | null;
  first_air_date?: string;
  release_date?: string;
  overview?: string;
}

interface Paged<T> {
  results: T[];
}

export const getShow = (id: number) => tmdb<TmdbShow>(`/tv/${id}`);
export const getSeason = (id: number, season: number) => tmdb<{ episodes: TmdbEpisode[] }>(`/tv/${id}/season/${season}`);
export const getMovie = (id: number) => tmdb<TmdbMovie>(`/movie/${id}`);

export async function searchMulti(query: string) {
  const r = await tmdb<Paged<TmdbSearchItem>>('/search/multi', { query, include_adult: 'false' });
  return r.results.filter((x) => x.media_type === 'tv' || x.media_type === 'movie');
}
export async function searchTv(query: string, year?: number) {
  return (await tmdb<Paged<TmdbSearchItem>>('/search/tv', { query, first_air_date_year: year })).results;
}
export async function searchMovie(query: string, year?: number) {
  return (await tmdb<Paged<TmdbSearchItem>>('/search/movie', { query, year })).results;
}
export async function findByTvdb(tvdbId: number) {
  return (await tmdb<{ tv_results: TmdbSearchItem[] }>(`/find/${tvdbId}`, { external_source: 'tvdb_id' })).tv_results;
}

const epRef = (e?: TmdbEpisode | null): EpisodeRef | null =>
  e ? { season: e.season_number, episode: e.episode_number, name: e.name, airDate: e.air_date } : null;

export function toTrackedShow(d: TmdbShow, status: ShowStatus): TrackedShow {
  return {
    id: d.id,
    name: d.name,
    posterPath: d.poster_path,
    backdropPath: d.backdrop_path,
    year: d.first_air_date?.slice(0, 4) || undefined,
    status,
    addedAt: Date.now(),
    seasons: (d.seasons ?? [])
      .map((s) => ({ season: s.season_number, episodeCount: s.episode_count, name: s.name, airDate: s.air_date }))
      .sort((a, b) => a.season - b.season),
    lastAired: epRef(d.last_episode_to_air),
    nextToAir: epRef(d.next_episode_to_air),
    tmdbStatus: d.status,
    runtime: d.episode_run_time?.[0] || d.last_episode_to_air?.runtime || undefined,
    genres: d.genres?.map((g) => g.name) ?? [],
    fetchedAt: Date.now(),
  };
}

export function toTrackedMovie(d: TmdbMovie, status: MovieStatus): TrackedMovie {
  return {
    id: d.id,
    title: d.title,
    posterPath: d.poster_path,
    year: d.release_date?.slice(0, 4) || undefined,
    releaseDate: d.release_date || undefined,
    runtime: d.runtime || undefined,
    genres: d.genres?.map((g) => g.name) ?? [],
    status,
    addedAt: Date.now(),
    watchedAt: status === 'watched' ? Date.now() : undefined,
  };
}
