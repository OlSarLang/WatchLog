import { useStore } from '../store';
import type { FollowedPerson, TitleProviders, TrackedMovie, TrackedShow } from '../types';
import { getApiKey, getMovie, getPerson, getShow, toTrackedMovie, toTrackedShow } from './tmdb';
import { DAY, todayStr } from './util';
import { getRegion } from './region';
import { getMyServices } from './services';
import { notifyAvailable, notifyNewCredit, notifyNewEpisode, notifyReleased, notifyRenewed } from './notifications';

/** True when `next` carries one of `mine`'s provider ids that `prev` didn't have yet. */
function newlyAvailable(mine: number[], prev: TitleProviders | undefined, next: TitleProviders | undefined): boolean {
  if (!mine.length || !next) return false;
  const had = new Set(prev?.ids ?? []);
  return next.ids.some((id) => mine.includes(id) && !had.has(id));
}

let current: Promise<void> | null = null;

/**
 * Keep library info fresh in the background:
 *  - shows: re-fetch when their data is old (new episodes, air dates), or when genres are missing
 *  - movies: fetch once if genres are missing (older data didn't store them), and keep release
 *    dates fresh for watchlist movies that aren't out on streaming/digital yet
 * Results are saved in batches so a big library doesn't rewrite storage hundreds of times.
 */
export function refreshLibrary(opts: { force?: boolean } = {}): Promise<void> {
  if (!getApiKey()) return Promise.resolve();
  // Already running: a normal refresh just waits for it; a forced one runs again right after.
  if (current) return opts.force ? current.then(() => refreshLibrary(opts)) : current;
  current = run(!!opts.force).finally(() => (current = null));
  return current;
}

/**
 * force (pull to refresh): re-fetch every show you're watching right now, however
 * fresh its data is, so a new episode shows up straight away.
 */
/** A watchlist movie's cinema/digital (or, lacking those, general release) date lands on today. */
function checkMovieReleases(movies: Record<number, TrackedMovie>) {
  const today = todayStr();
  for (const m of Object.values(movies)) {
    if (m.status !== 'watchlist') continue;
    const r = m.releases;
    if (r?.cinema === today) notifyReleased(m.id, m.title, m.posterPath, 'cinema', 'In cinemas today');
    if (r?.digital === today) notifyReleased(m.id, m.title, m.posterPath, 'digital', 'Streaming, rental & purchase today');
    if (!r?.cinema && !r?.digital && m.releaseDate === today) notifyReleased(m.id, m.title, m.posterPath, 'release', 'Out today');
  }
}

/** Re-fetch each followed person's filmography and notify about any credit that's new since you followed (or last checked). */
async function checkFollowedPeople() {
  const { people } = useStore.getState();
  const stale = Object.values(people).filter((p) => Date.now() - p.fetchedAt > DAY);
  for (const p of stale) {
    let fresh;
    try {
      fresh = await getPerson(p.id);
    } catch {
      continue; // offline, or removed from TMDB; try again next time
    }
    const known = new Set(p.knownCredits);
    const newCredits = fresh.credits.filter((c) => !known.has(`${c.kind}:${c.id}`));
    for (const c of newCredits) notifyNewCredit(fresh, c);
    const patch: Partial<FollowedPerson> = {
      name: fresh.name,
      profilePath: fresh.profilePath,
      knownCredits: [...new Set([...p.knownCredits, ...fresh.credits.map((c) => `${c.kind}:${c.id}`)])],
      fetchedAt: Date.now(),
    };
    useStore.getState().setFollowedPerson(p.id, patch);
  }
}

async function run(force: boolean) {
  const now = Date.now();
  const { shows, movies } = useStore.getState();
  const mine = getMyServices();

  checkMovieReleases(movies);
  await checkFollowedPeople();

  const region = getRegion();
  const staleShows = Object.values(shows).filter((s) => {
    if (!s.genres) return true;
    if (!s.providers || s.providers.region !== region) return true;
    if (force && s.status === 'watching') return true;
    const maxAge = s.tmdbStatus === 'Ended' || s.tmdbStatus === 'Canceled' ? 7 * DAY : DAY / 2;
    return now - (s.fetchedAt || 0) > maxAge;
  });
  const today = todayStr();
  const moviesToRefresh = Object.values(movies).filter((m) => {
    if (!m.genres) return true;
    if (m.status !== 'watchlist') return false;
    if (!m.providers || m.providers.region !== region) return true;
    const r = m.releases;
    if (!r || r.region !== region) return true;
    // Out digitally already: dates won't change any more.
    if (r.digital && r.digital <= today) return false;
    // Older films often have no digital date on TMDB at all; don't keep asking.
    if (m.releaseDate && m.releaseDate < todayStr(new Date(now - 365 * DAY))) return false;
    return now - r.fetchedAt > 3 * DAY;
  });

  await inBatches(staleShows, async (s) => toTrackedShow(await getShow(s.id), s.status), (list: TrackedShow[]) => {
    for (const updated of list) {
      const prev = shows[updated.id];
      const lastAiredChanged =
        prev?.lastAired && updated.lastAired &&
        (prev.lastAired.season !== updated.lastAired.season || prev.lastAired.episode !== updated.lastAired.episode);
      // Wasn't scheduled before, now is: a renewal just got announced.
      const justScheduled = !prev?.nextToAir && !!updated.nextToAir;
      if (updated.status === 'watching' && lastAiredChanged) notifyNewEpisode(updated);
      else if ((updated.status === 'finished' || updated.status === 'dropped') && (lastAiredChanged || justScheduled)) {
        notifyRenewed(updated);
      }
      if (updated.status === 'plan' && newlyAvailable(mine, prev?.providers, updated.providers)) {
        notifyAvailable('tv', updated.id, updated.name, updated.posterPath);
      }
    }
    useStore.getState().saveShows(list);
  });
  await inBatches(moviesToRefresh, async (m) => toTrackedMovie(await getMovie(m.id), m.status), (list: TrackedMovie[]) => {
    for (const updated of list) {
      const prev = movies[updated.id];
      if (updated.status === 'watchlist' && newlyAvailable(mine, prev?.providers, updated.providers)) {
        notifyAvailable('movie', updated.id, updated.title, updated.posterPath);
      }
    }
    useStore.getState().saveMovies(list);
  });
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
