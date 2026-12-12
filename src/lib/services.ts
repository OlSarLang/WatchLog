/**
 * "My streaming services": the subscriptions you pick, used to badge library tiles with where a
 * title streams and to filter down to what's available to you. Separate from "Where to watch"
 * (lib/watch.ts), which shows every service for one title on its detail page.
 */
import { useEffect, useMemo, useState } from 'react';
import { get, set } from 'idb-keyval';
import { tmdb } from './tmdb';
import { getRegion } from './region';
import { dedupe, type Provider } from './watch';
import { DAY } from './util';

const MY_SERVICES_KEY = 'watchlog.myServices';

export function getMyServices(): number[] {
  try {
    const list = JSON.parse(localStorage.getItem(MY_SERVICES_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export function setMyServices(ids: number[]) {
  localStorage.setItem(MY_SERVICES_KEY, JSON.stringify(ids));
}

/** Any of a title's streaming provider_ids match one you're subscribed to. */
export function availableToMe(ids: number[] | undefined, mine: number[]) {
  return !!ids?.length && !!mine.length && ids.some((id) => mine.includes(id));
}

/** The first of your own services a title streams on, for a "On Netflix" badge. */
export function myProvider(ids: number[] | undefined, mine: number[], map: Map<number, Provider>): Provider | undefined {
  const hit = ids?.find((id) => mine.includes(id));
  return hit !== undefined ? map.get(hit) : undefined;
}

const CACHE_PREFIX = 'providers:';

/** Every provider offered in a country (movie + tv lists merged), cached on-device for a day. */
export async function loadAllProviders(region = getRegion(), force = false): Promise<Provider[]> {
  const key = CACHE_PREFIX + region;
  const cached = await get<{ list: Provider[]; at: number }>(key);
  if (!force && cached && Date.now() - cached.at < DAY) return cached.list;
  try {
    const [tv, movie] = await Promise.all([
      tmdb<{ results: Provider[] }>('/watch/providers/tv', { watch_region: region }),
      tmdb<{ results: Provider[] }>('/watch/providers/movie', { watch_region: region }),
    ]);
    const list = dedupeByPriority([...tv.results, ...movie.results], region);
    await set(key, { list, at: Date.now() });
    return list;
  } catch (e) {
    if (cached) return cached.list; // offline: use the last list we had
    throw e;
  }
}

function dedupeByPriority(list: Provider[], region: string) {
  const byId = new Map<number, Provider>();
  for (const p of list) if (!byId.has(p.provider_id)) byId.set(p.provider_id, p);
  return [...byId.values()].sort(
    (a, b) =>
      (a.display_priorities?.[region] ?? a.display_priority ?? 999) -
      (b.display_priorities?.[region] ?? b.display_priority ?? 999),
  );
}

export function useAllProviders(region = getRegion()) {
  const [list, setList] = useState<Provider[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    loadAllProviders(region).then(
      (l) => alive && setList(l),
      (e) => alive && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      alive = false;
    };
  }, [region]);
  return { list, error };
}

/** id -> Provider, for turning a title's provider_ids into names/logos (e.g. for a badge). */
export function useProviderMap(region = getRegion()) {
  const { list } = useAllProviders(region);
  return useMemo(() => new Map(list.map((p) => [p.provider_id, p])), [list]);
}
