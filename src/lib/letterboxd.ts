/**
 * Import from a Letterboxd data export (Settings → Data → Export your data: a .zip of CSV files).
 *
 * Letterboxd is films only. The files used:
 *  - watched.csv    Date, Name, Year, Letterboxd URI              -> watched
 *  - diary.csv      ..., Rating, Rewatch, Tags, Watched Date       -> watched (with the real watch date)
 *  - ratings.csv    Date, Name, Year, Letterboxd URI, Rating       -> star rating (0.5–5, half stars)
 *  - reviews.csv    ..., Rating, ..., Watched Date                 -> watched + rating
 *  - watchlist.csv  Date, Name, Year, Letterboxd URI               -> watchlist
 * Lists, likes and anything in the "deleted" folder are skipped.
 */
import Papa from 'papaparse';
import { norm, type FileReport, type ImportMovie, type ParseResult } from './tvtime';

type Row = Record<string, string>;

const KNOWN = ['watched', 'diary', 'ratings', 'reviews', 'watchlist'] as const;
type Kind = (typeof KNOWN)[number];

/** "2024-03-15" as a local-noon timestamp, so the date doesn't shift with time zones. */
function day(v?: string) {
  const m = v?.trim().match(/^(\d{4})-(\d\d)-(\d\d)/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime() : undefined;
}
const minDefined = (a?: number, b?: number) => (a === undefined ? b : b === undefined ? a : Math.min(a, b));

export function parseLetterboxd(files: { name: string; text: string }[]): ParseResult {
  const movies = new Map<string, ImportMovie>();
  const reports: FileReport[] = [];

  const movieFor = (row: Row) => {
    const name = (row['name'] ?? '').trim();
    if (!name) return undefined;
    const year = Number(row['year']) || undefined;
    const key = `${norm(name)}|${year ?? ''}`;
    let m = movies.get(key);
    if (!m) {
      m = { name, year, watched: false };
      movies.set(key, m);
    }
    return m;
  };

  for (const f of files) {
    const path = f.name.replace(/\\/g, '/').toLowerCase();
    const base = path.split('/').pop()!.replace(/\.csv$/, '');
    // The "deleted/", "lists/", "likes/" and "orphaned/" folders hold other things.
    const kind = (KNOWN as readonly string[]).includes(base) ? (base as Kind) : undefined;
    if (!kind || /(^|\/)(deleted|lists|likes|orphaned)\//.test(path)) {
      reports.push({ name: f.name, rows: 0, headers: [], episodes: 0, movies: 0, follows: 0 });
      continue;
    }
    const res = Papa.parse<Row>(f.text, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.replace(/^﻿/, '').trim().toLowerCase(),
    });
    let count = 0;
    for (const row of res.data) {
      const m = movieFor(row);
      if (!m) continue;
      count++;
      if (kind === 'watchlist') continue; // not watched yet: stays on the watchlist unless another file says otherwise
      const rating = Number(row['rating']);
      if (rating > 0 && rating <= 5) {
        const at = day(row['date']) ?? Date.now();
        if (!m.ratedAt || at > m.ratedAt) {
          m.rating = Math.round(rating * 2) / 2;
          m.ratedAt = at;
        }
      }
      if (kind === 'ratings') continue; // rating something doesn't always mean it was logged as watched…
      m.watched = true;
      m.watchedAt = minDefined(m.watchedAt, day(row['watched date']) ?? day(row['date']));
    }
    reports.push({ name: f.name, rows: res.data.length, headers: res.meta.fields ?? [], episodes: 0, movies: count, follows: 0 });
  }

  // …but on Letterboxd you can only rate films you've seen, so a rated film counts as watched.
  for (const m of movies.values()) if (m.rating) m.watched = true;

  return { shows: [], movies: [...movies.values()], files: reports };
}
