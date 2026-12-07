/**
 * Marvel Cinematic Universe titles. TMDB has no official MCU list, but titles are tagged with a
 * "marvel cinematic universe" keyword, so this asks TMDB's discover API for every movie and show
 * with that keyword (documentaries excluded). Cached on-device for a day.
 */
import { get, set } from 'idb-keyval';
import { tmdb, type TmdbSearchItem } from './tmdb';
import { DAY } from './util';

export interface McuItem {
  id: number;
  kind: 'movie' | 'tv';
  title: string;
  date?: string; // release / first air date
  poster: string | null;
}

const CACHE_KEY = 'mcu:v1';
const DOCUMENTARY = 99; // same genre id for movies and TV

async function keywordId(): Promise<number> {
  const r = await tmdb<{ results: { id: number; name: string }[] }>('/search/keyword', { query: 'marvel cinematic universe' });
  const hit = r.results.find((k) => /^marvel cinematic universe/i.test(k.name)) ?? r.results[0];
  if (!hit) throw new Error("Couldn't find the MCU keyword on TMDB");
  return hit.id;
}

async function discoverAll(kind: 'movie' | 'tv', keyword: number) {
  const out: TmdbSearchItem[] = [];
  for (let page = 1, total = 1; page <= total && page <= 10; page++) {
    const r = await tmdb<{ results: TmdbSearchItem[]; total_pages: number }>(`/discover/${kind}`, {
      with_keywords: keyword,
      without_genres: DOCUMENTARY,
      include_adult: 'false',
      sort_by: kind === 'movie' ? 'primary_release_date.asc' : 'first_air_date.asc',
      page,
    });
    out.push(...r.results);
    total = r.total_pages;
  }
  return out;
}

export async function loadMcu(force = false): Promise<{ items: McuItem[]; at: number }> {
  const cached = await get<{ items: McuItem[]; at: number }>(CACHE_KEY);
  if (!force && cached && Date.now() - cached.at < DAY) return cached;
  try {
    const kw = await keywordId();
    const [movies, shows] = await Promise.all([discoverAll('movie', kw), discoverAll('tv', kw)]);
    const items: McuItem[] = [
      ...movies.map((m) => ({ id: m.id, kind: 'movie' as const, title: m.title ?? '', date: m.release_date || undefined, poster: m.poster_path ?? null })),
      ...shows.map((s) => ({ id: s.id, kind: 'tv' as const, title: s.name ?? '', date: s.first_air_date || undefined, poster: s.poster_path ?? null })),
    ];
    const result = { items, at: Date.now() };
    await set(CACHE_KEY, result);
    return result;
  } catch (e) {
    if (cached) return cached; // offline: use the last list we had
    throw e;
  }
}
