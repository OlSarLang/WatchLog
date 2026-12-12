/**
 * "What's new on your services": TMDB's discover API filtered to the provider ids in
 * lib/services.ts's "my services", sorted by popularity. Cached on-device for a day, keyed by
 * kind + region + the exact set of services, so switching services or region refetches.
 */
import { get, set } from 'idb-keyval';
import { tmdb, type TmdbSearchItem } from './tmdb';
import { DAY } from './util';

export interface DiscoverItem {
  id: number;
  kind: 'movie' | 'tv';
  title: string;
  date?: string;
  poster: string | null;
}

export async function loadDiscover(
  kind: 'movie' | 'tv',
  region: string,
  providerIds: number[],
  force = false,
): Promise<{ items: DiscoverItem[]; at: number }> {
  const cacheKey = `discover:${kind}:${region}:${[...providerIds].sort((a, b) => a - b).join(',')}`;
  const cached = await get<{ items: DiscoverItem[]; at: number }>(cacheKey);
  if (!force && cached && Date.now() - cached.at < DAY) return cached;
  try {
    const r = await tmdb<{ results: TmdbSearchItem[] }>(`/discover/${kind}`, {
      watch_region: region,
      with_watch_providers: providerIds.join('|'),
      sort_by: 'popularity.desc',
      include_adult: 'false',
    });
    const items: DiscoverItem[] = r.results.map((x) => ({
      id: x.id,
      kind,
      title: (kind === 'tv' ? x.name : x.title) ?? '',
      date: (kind === 'tv' ? x.first_air_date : x.release_date) || undefined,
      poster: x.poster_path ?? null,
    }));
    const result = { items, at: Date.now() };
    await set(cacheKey, result);
    return result;
  } catch (e) {
    if (cached) return cached; // offline: use the last list we had
    throw e;
  }
}
