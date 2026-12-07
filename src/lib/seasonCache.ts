import { useEffect, useState } from 'react';
import { get, set } from 'idb-keyval';
import { getSeason, type TmdbEpisode } from './tmdb';
import { DAY, errMsg } from './util';

// Episode lists are cached on-device so the app stays fast and works offline.
const mem = new Map<string, TmdbEpisode[]>();
const inflight = new Map<string, Promise<TmdbEpisode[]>>();

export const cachedSeason = (showId: number, season: number) => mem.get(`${showId}:${season}`);

export function loadSeason(showId: number, season: number, maxAge = 3 * DAY): Promise<TmdbEpisode[]> {
  const k = `${showId}:${season}`;
  const existing = inflight.get(k);
  if (existing) return existing;
  const p = (async () => {
    const stored = await get<{ at: number; episodes: TmdbEpisode[] }>(`season:${k}`);
    if (stored) {
      mem.set(k, stored.episodes);
      if (Date.now() - stored.at < maxAge) return stored.episodes;
    }
    try {
      const { episodes } = await getSeason(showId, season);
      const slim = episodes.map((e) => ({
        id: e.id,
        season_number: e.season_number,
        episode_number: e.episode_number,
        name: e.name,
        overview: e.overview,
        air_date: e.air_date,
        runtime: e.runtime,
      }));
      mem.set(k, slim);
      await set(`season:${k}`, { at: Date.now(), episodes: slim });
      return slim;
    } catch (e) {
      if (stored) return stored.episodes; // offline: fall back to stale data
      throw e;
    }
  })().finally(() => inflight.delete(k));
  inflight.set(k, p);
  return p;
}

export function useSeason(showId: number, season: number, enabled = true) {
  const [state, setState] = useState<{ episodes?: TmdbEpisode[]; error?: string }>(() => ({
    episodes: cachedSeason(showId, season),
  }));
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setState({ episodes: cachedSeason(showId, season) });
    loadSeason(showId, season).then(
      (episodes) => alive && setState({ episodes }),
      (e) => alive && setState((s) => ({ ...s, error: errMsg(e) })),
    );
    return () => {
      alive = false;
    };
  }, [showId, season, enabled]);
  return state;
}
