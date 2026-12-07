import { useStore } from '../store';
import type { TrackedMovie, TrackedShow } from '../types';
import { getApiKey, getMovie, getShow, toTrackedMovie, toTrackedShow } from './tmdb';
import { DAY, todayStr } from './util';
import { getRegion } from './region';

let running = false;

/**
 * Keep library info fresh in the background:
 *  - shows: re-fetch when their data is old (new episodes, air dates), or when genres are missing
 *  - movies: fetch once if genres are missing (older data didn't store them), and keep release
 *    dates fresh for watchlist movies that aren't out on streaming/digital yet
 * Results are saved in batches so a big library doesn't rewrite storage hundreds of times.
 */
export async function refreshLibrary() {
  if (running || !getApiKey()) return;
  running = true;
  try {
    const now = Date.now();
    const { shows, movies } = useStore.getState();

    const staleShows = Object.values(shows).filter((s) => {
      if (!s.genres) return true;
      const maxAge = s.tmdbStatus === 'Ended' || s.tmdbStatus === 'Canceled' ? 7 * DAY : DAY / 2;
      return now - (s.fetchedAt || 0) > maxAge;
    });
    const region = getRegion();
    const today = todayStr();
    const moviesToRefresh = Object.values(movies).filter((m) => {
      if (!m.genres) return true;
      if (m.status !== 'watchlist') return false;
      const r = m.releases;
      if (!r || r.region !== region) return true;
      // Out digitally already: dates won't change any more.
      if (r.digital && r.digital <= today) return false;
      // Older films often have no digital date on TMDB at all; don't keep asking.
      if (m.releaseDate && m.releaseDate < todayStr(new Date(now - 365 * DAY))) return false;
      return now - r.fetchedAt > 3 * DAY;
    });

    await inBatches(staleShows, async (s) => toTrackedShow(await getShow(s.id), s.status), (list: TrackedShow[]) =>
      useStore.getState().saveShows(list),
    );
    await inBatches(moviesToRefresh, async (m) => toTrackedMovie(await getMovie(m.id), m.status), (list: TrackedMovie[]) =>
      useStore.getState().saveMovies(list),
    );
  } finally {
    running = false;
  }
}

async function inBatches<In, Out>(items: In[], fetchOne: (item: In) => Promise<Out>, save: (list: Out[]) => void, size = 50) {
  for (let i = 0; i < items.length; i += size) {
    const results: Out[] = [];
    await Promise.all(
      items.slice(i, i + size).map(async (item) => {
        try {
          results.push(await fetchOne(item));
        } catch {
          /* offline or removed from TMDB; try again next time */
        }
      }),
    );
    if (results.length) save(results);
  }
}
