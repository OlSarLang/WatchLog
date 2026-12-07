/**
 * Import from a Trakt data export (the .zip, or the .json files inside it).
 *
 * Trakt exports use the same object shapes as its API, and every show/movie carries its TMDB id,
 * so titles can be matched exactly. Files are recognised by their contents, not their names:
 *  - watched shows:  { show, seasons: [{ number, episodes: [{ number, last_watched_at }] }] }
 *  - watched movies: { movie, plays, last_watched_at }
 *  - history:        { watched_at, type: 'episode' | 'movie', episode?, show?, movie? }
 *  - watchlist:      { listed_at, type, show? | movie? }   (only in files named *watchlist*)
 *  - hidden shows:   { hidden_at, type: 'show', show }      (marked as dropped)
 * Collection and ratings files are skipped: collecting or rating something isn't watching it.
 */
import { epKey } from './episodes';
import { norm, type FileReport, type ImportMovie, type ImportShow, type ParseResult } from './tvtime';

interface TraktMedia {
  title?: string;
  year?: number | null;
  ids?: { trakt?: number; tmdb?: number | null; tvdb?: number | null };
}
// Trakt objects are loosely shaped, so items are inspected field by field.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Item = Record<string, any>;

const ts = (v: unknown) => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) && t > 0 ? t : undefined;
};
const minDefined = (a?: number, b?: number) => (a === undefined ? b : b === undefined ? a : Math.min(a, b));

/** Pull the array(s) of objects out of a JSON file, whether it's a bare array or wrapped in an object. */
function itemArrays(json: unknown): Item[][] {
  if (Array.isArray(json)) return [json.filter((x) => x && typeof x === 'object')];
  if (json && typeof json === 'object') return Object.values(json).flatMap(itemArrays);
  return [];
}

export function parseTrakt(files: { name: string; text: string }[]): ParseResult {
  const shows = new Map<string, ImportShow>();
  const movies = new Map<string, ImportMovie>();
  const reports: FileReport[] = [];

  const keyOf = (m: TraktMedia) =>
    m.ids?.tmdb ? `tmdb:${m.ids.tmdb}` : m.ids?.trakt ? `trakt:${m.ids.trakt}` : `n:${norm(m.title ?? '')}|${m.year ?? ''}`;

  const showFor = (m: TraktMedia) => {
    const key = keyOf(m);
    let s = shows.get(key);
    if (!s) {
      s = {
        name: m.title ?? '',
        year: m.year ?? undefined,
        tmdbId: m.ids?.tmdb ?? undefined,
        tvdbId: m.ids?.tvdb ?? undefined,
        followed: false,
        archived: false,
        episodes: new Map(),
      };
      shows.set(key, s);
    }
    return s;
  };

  const movieFor = (m: TraktMedia) => {
    const key = keyOf(m);
    let mv = movies.get(key);
    if (!mv) {
      mv = { name: m.title ?? '', year: m.year ?? undefined, tmdbId: m.ids?.tmdb ?? undefined, watched: false };
      movies.set(key, mv);
    }
    return mv;
  };

  for (const file of files) {
    const report: FileReport = { name: file.name, rows: 0, headers: [], episodes: 0, movies: 0, follows: 0 };
    reports.push(report);
    if (!/\.json$/i.test(file.name)) continue;
    let json: unknown;
    try {
      json = JSON.parse(file.text);
    } catch {
      continue;
    }
    const isWatchlistFile = /watchlist/i.test(file.name);

    for (const items of itemArrays(json)) {
      report.rows += items.length;
      report.headers = [...new Set([...report.headers, ...items.slice(0, 20).flatMap((i) => Object.keys(i))])];

      for (const it of items) {
        // Skip things that aren't "watched": collection, ratings, and comments.
        if (it.rated_at || it.collected_at || it.last_collected_at || it.comment) continue;
        if (it.action && !['watch', 'scrobble', 'checkin'].includes(it.action)) continue;

        // Hidden from progress: treat as dropped.
        if (it.hidden_at) {
          if (it.show) {
            showFor(it.show).archived = true;
            report.follows++;
          }
          continue;
        }

        // Watchlist entries
        if (it.listed_at) {
          if (!isWatchlistFile) continue; // custom lists aren't a watchlist
          if (it.movie && (it.type === 'movie' || !it.type)) {
            movieFor(it.movie);
            report.movies++;
          } else if (it.show && (it.type === 'show' || !it.type)) {
            showFor(it.show).followed = true;
            report.follows++;
          }
          continue;
        }

        // Watched shows (summary with seasons and episodes)
        if (it.show && Array.isArray(it.seasons)) {
          const s = showFor(it.show);
          for (const season of it.seasons) {
            if (typeof season?.number !== 'number' || !Array.isArray(season.episodes)) continue;
            for (const ep of season.episodes) {
              if (typeof ep?.number !== 'number' || ep.collected_at) continue;
              const k = epKey(season.number, ep.number);
              s.episodes.set(k, minDefined(s.episodes.get(k), ts(ep.last_watched_at)));
              report.episodes++;
            }
          }
          continue;
        }

        // History entry for an episode
        if (it.episode && it.show) {
          const { season, number } = it.episode;
          if (typeof season !== 'number' || typeof number !== 'number') continue;
          const s = showFor(it.show);
          const k = epKey(season, number);
          s.episodes.set(k, minDefined(s.episodes.get(k), ts(it.watched_at)));
          report.episodes++;
          continue;
        }

        // Watched movie (summary or history entry)
        if (it.movie && (it.watched_at || it.last_watched_at || it.plays)) {
          const mv = movieFor(it.movie);
          mv.watched = true;
          mv.watchedAt = minDefined(mv.watchedAt, ts(it.watched_at) ?? ts(it.last_watched_at));
          report.movies++;
        }
      }
    }
  }
  return { shows: [...shows.values()], movies: [...movies.values()], files: reports };
}
