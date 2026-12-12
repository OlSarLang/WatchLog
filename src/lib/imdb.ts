/**
 * Import from an IMDb "ratings" or "watchlist" CSV export (imdb.com → Your ratings / Your
 * watchlist → Export). Every row carries IMDb's own id ("Const", e.g. tt0111161), which TMDB can
 * resolve exactly via /find — no name matching needed for movies or whole TV series.
 *
 * IMDb's export has no season/episode numbers, so a rated individual episode ("Title Type" =
 * tvEpisode) can't be matched to a show + episode here and is skipped. Rate the show itself (or
 * mark episodes watched in Watchlog directly) to have it count.
 */
import Papa from 'papaparse';
import type { FileReport, ImportMovie, ImportShow, ParseResult } from './tvtime';

type Row = Record<string, string>;

// tvSpecial is bucketed with movies: a one-off special isn't tracked episode by episode.
const MOVIE_TYPES = new Set(['movie', 'tvmovie', 'tvspecial', 'short', 'tvshort', 'video']);
const SHOW_TYPES = new Set(['tvseries', 'tvminiseries']);

function parseDate(v?: string) {
  const t = v ? Date.parse(v) : NaN;
  return Number.isFinite(t) && t > 0 ? t : undefined;
}
const toInt = (v?: string) => {
  const n = v ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

export function parseImdb(files: { name: string; text: string }[]): ParseResult {
  const shows = new Map<string, ImportShow>();
  const movies = new Map<string, ImportMovie>();
  const reports: FileReport[] = [];

  for (const file of files) {
    const res = Papa.parse<Row>(file.text, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.replace(/^﻿/, '').trim().toLowerCase(),
    });
    const rows = res.data;
    const headers = [...new Set(rows.slice(0, 50).flatMap((r) => Object.keys(r)))];
    const report: FileReport = { name: file.name, rows: rows.length, headers, episodes: 0, movies: 0, follows: 0 };
    // The ratings export has a "Your Rating" column; the watchlist export doesn't (nothing's rated yet).
    const isRatingsFile = headers.includes('your rating');

    for (const row of rows) {
      const imdbId = (row['const'] ?? '').trim();
      const title = (row['title'] ?? '').trim();
      const type = (row['title type'] ?? '').trim().toLowerCase();
      if (!imdbId || !title) continue;
      const year = toInt(row['year']);
      const ratingRaw = toInt(row['your rating']);
      const rating = ratingRaw ? ratingRaw / 2 : undefined; // IMDb's 1-10 -> this app's 0.5-5
      const ratedAt = parseDate(row['date rated']);

      if (MOVIE_TYPES.has(type)) {
        movies.set(`i:${imdbId}`, {
          name: title,
          year,
          imdbId,
          watched: isRatingsFile,
          watchedAt: isRatingsFile ? ratedAt : undefined,
          rating,
          ratedAt,
        });
        report.movies++;
      } else if (SHOW_TYPES.has(type)) {
        shows.set(`i:${imdbId}`, {
          name: title,
          year,
          imdbId,
          followed: true,
          archived: false,
          episodes: new Map(),
          rating,
          ratedAt,
        });
        report.follows++;
      }
      // tvEpisode and anything else (videoGame, ...) are skipped.
    }
    reports.push(report);
  }
  return { shows: [...shows.values()], movies: [...movies.values()], files: reports };
}
