import { useStore } from '../store';
import type { TrackedMovie, TrackedShow } from '../types';
import { getApiKey, getMovie, getShow, toTrackedMovie, toTrackedShow } from './tmdb';
import { DAY } from './util';

let running = false;

/**
 * Keep library info fresh in the background:
 *  - shows: re-fetch when their data is old (new episodes, air dates), or when genres are missing
 *  - movies: fetch once if genres are missing (older data didn't store them)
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
    const moviesMissingGenres = Object.values(movies).filter((m) => !m.genres);

    await inBatches(staleShows, async (s) => toTrackedShow(await getShow(s.id), s.status), (list: TrackedShow[]) =>
      useStore.getState().saveShows(list),
    );
    await inBatches(moviesMissingGenres, async (m) => toTrackedMovie(await getMovie(m.id), m.status), (list: TrackedMovie[]) =>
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
