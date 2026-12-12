import type { EpisodeRef, MovieReleases, MovieStatus, ShowStatus, TitleProviders, TrackedMovie, TrackedShow } from '../types';
import { getRegion } from './region';
import { getLanguage } from './language';
import type { CountryProviders } from './watch';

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
  const merged = { language: getLanguage(), ...params };
  for (const [k, v] of Object.entries(merged)) {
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
  'watch/providers'?: { results: Record<string, CountryProviders> };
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
  belongs_to_collection?: { id: number; name: string; poster_path: string | null } | null;
  release_dates?: { results: { iso_3166_1: string; release_dates: { type: number; release_date: string }[] }[] };
  'watch/providers'?: { results: Record<string, CountryProviders> };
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
  // People only
  profile_path?: string | null;
  known_for_department?: string;
  known_for?: { title?: string; name?: string }[];
}

interface Paged<T> {
  results: T[];
}

// Watch providers come along so the library can badge "On Netflix" without a request per title.
export const getShow = (id: number) => tmdb<TmdbShow>(`/tv/${id}`, { append_to_response: 'watch/providers' });
export const getSeason = (id: number, season: number) => tmdb<{ episodes: TmdbEpisode[] }>(`/tv/${id}/season/${season}`);
// Release dates come along so Upcoming can show cinema and digital dates for your country.
export const getMovie = (id: number) => tmdb<TmdbMovie>(`/movie/${id}`, { append_to_response: 'release_dates,watch/providers' });

export interface TmdbCollection {
  id: number;
  name: string;
  parts: { id: number; title: string; poster_path: string | null; release_date?: string }[];
}
export const getCollection = (id: number) => tmdb<TmdbCollection>(`/collection/${id}`);

/**
 * Cinema and digital release dates for a country. TMDB release types: 2 = limited cinema,
 * 3 = cinema, 4 = digital (streaming/rent/buy). Falls back to the US when the country has no dates.
 */
export function pickReleases(d: TmdbMovie, region = getRegion()): MovieReleases | undefined {
  const all = d.release_dates?.results;
  if (!all) return undefined;
  const forRegion = (code: string) => {
    const list = all.find((r) => r.iso_3166_1 === code)?.release_dates ?? [];
    const first = (types: number[]) =>
      list
        .filter((x) => types.includes(x.type) && x.release_date)
        .map((x) => x.release_date.slice(0, 10))
        .sort()[0];
    const cinema = first([3]) ?? first([2]);
    const digital = first([4]);
    return cinema || digital ? { region, country: code, cinema, digital, fetchedAt: Date.now() } : undefined;
  };
  return forRegion(region) ?? (region !== 'US' ? forRegion('US') : undefined) ?? { region, fetchedAt: Date.now() };
}

/** Streaming/free/with-ads providers for your country, from an append_to_response "watch/providers" block. */
export function pickProviders(results: Record<string, CountryProviders> | undefined, region = getRegion()): TitleProviders {
  const p = results?.[region];
  const ids = new Set<number>();
  for (const x of [...(p?.flatrate ?? []), ...(p?.free ?? []), ...(p?.ads ?? [])]) ids.add(x.provider_id);
  return { region, ids: [...ids], fetchedAt: Date.now() };
}

export async function searchMulti(query: string) {
  const r = await tmdb<Paged<TmdbSearchItem>>('/search/multi', { query, include_adult: 'false' });
  // Shows, movies and people (actors, directors), in TMDB's order of relevance.
  return r.results.filter((x) => x.media_type === 'tv' || x.media_type === 'movie' || (x.media_type === 'person' && !!x.name));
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
export async function findByImdb(imdbId: string) {
  return tmdb<{ movie_results: TmdbSearchItem[]; tv_results: TmdbSearchItem[] }>(`/find/${imdbId}`, {
    external_source: 'imdb_id',
  });
}

let languagesPromise: Promise<{ code: string; name: string }[]> | null = null;
export function getLanguages() {
  languagesPromise ??= tmdb<{ iso_639_1: string; english_name: string }[]>('/configuration/languages')
    .then((r) => r.map((x) => ({ code: x.iso_639_1, name: x.english_name })).sort((a, b) => a.name.localeCompare(b.name)))
    .catch((e) => {
      languagesPromise = null;
      throw e;
    });
  return languagesPromise;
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
    providers: pickProviders(d['watch/providers']?.results),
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
    releases: pickReleases(d),
    providers: pickProviders(d['watch/providers']?.results),
  };
}

// ---------- cast & people ----------

export interface CastMember {
  id: number;
  name: string;
  profilePath: string | null;
  role: string;
}

interface RawCast {
  id: number;
  name: string;
  profile_path: string | null;
  character?: string;
  roles?: { character: string; episode_count: number }[];
  total_episode_count?: number;
}

/** Main cast of a show (across all seasons) or a movie, in billing order. */
export async function getCast(kind: 'tv' | 'movie', id: number): Promise<CastMember[]> {
  const r = await tmdb<{ cast: RawCast[] }>(kind === 'tv' ? `/tv/${id}/aggregate_credits` : `/movie/${id}/credits`);
  return r.cast.slice(0, 20).map((c) => ({
    id: c.id,
    name: c.name,
    profilePath: c.profile_path,
    role: (kind === 'tv' ? c.roles?.[0]?.character : c.character) || '',
  }));
}

export interface PersonCredit {
  kind: 'tv' | 'movie';
  id: number;
  title: string;
  poster: string | null;
  date?: string;
  role: string;
  votes: number;
}

export interface Person {
  id: number;
  name: string;
  profilePath: string | null;
  biography: string;
  birthday?: string | null;
  deathday?: string | null;
  knownFor?: string;
  credits: PersonCredit[];
}

interface RawCredit {
  id: number;
  media_type: 'tv' | 'movie';
  title?: string;
  name?: string;
  poster_path: string | null;
  release_date?: string;
  first_air_date?: string;
  character?: string;
  job?: string;
  vote_count?: number;
  genre_ids?: number[];
}

// Talk shows, news and reality TV are mostly guest appearances as "Self", which just clutter the list.
const SKIP_TV_GENRES = new Set([10767, 10763, 10764]);
const isSelf = (role?: string) => !!role && /^(self|himself|herself|themselves)\b/i.test(role.trim());

export async function getPerson(id: number): Promise<Person> {
  const p = await tmdb<{
    id: number;
    name: string;
    profile_path: string | null;
    biography: string;
    birthday?: string | null;
    deathday?: string | null;
    known_for_department?: string;
    combined_credits: { cast: RawCredit[]; crew: RawCredit[] };
  }>(`/person/${id}`, { append_to_response: 'combined_credits' });

  const byKey = new Map<string, PersonCredit>();
  const add = (c: RawCredit, role: string) => {
    if (c.media_type !== 'tv' && c.media_type !== 'movie') return;
    if (c.media_type === 'tv' && c.genre_ids?.some((g) => SKIP_TV_GENRES.has(g))) return;
    if (isSelf(role)) return;
    const key = `${c.media_type}:${c.id}`;
    const prev = byKey.get(key);
    if (prev) {
      if (role && !prev.role.split(', ').includes(role)) prev.role = prev.role ? `${prev.role}, ${role}` : role;
      return;
    }
    byKey.set(key, {
      kind: c.media_type,
      id: c.id,
      title: (c.title ?? c.name ?? '').trim(),
      poster: c.poster_path,
      date: (c.release_date || c.first_air_date) || undefined,
      role,
      votes: c.vote_count ?? 0,
    });
  };
  for (const c of p.combined_credits.cast) add(c, c.character ?? '');
  // Directors, writers etc.: include their crew work too.
  for (const c of p.combined_credits.crew) if (c.job === 'Director' || c.job === 'Creator' || c.job === 'Screenplay' || c.job === 'Writer') add(c, c.job);

  return {
    id: p.id,
    name: p.name,
    profilePath: p.profile_path,
    biography: p.biography,
    birthday: p.birthday,
    deathday: p.deathday,
    knownFor: p.known_for_department,
    credits: [...byKey.values()].filter((c) => c.title),
  };
}

/** Guest stars of one episode (the regular cast is on the show page). */
export async function getEpisodeGuests(showId: number, season: number, episode: number): Promise<CastMember[]> {
  const r = await tmdb<{ guest_stars?: RawCast[] }>(`/tv/${showId}/season/${season}/episode/${episode}/credits`);
  return (r.guest_stars ?? []).slice(0, 12).map((c) => ({ id: c.id, name: c.name, profilePath: c.profile_path, role: c.character || '' }));
}
