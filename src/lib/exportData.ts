/** Export the library as spreadsheets (CSV) or in Letterboxd's import format. */
import { episodeRatingKey, ratingKey, useStore } from '../store';
import type { AppData, MovieStatus, ShowStatus } from '../types';
import { progress } from './episodes';
import { downloadText, todayStr } from './util';

type Cell = string | number | undefined | null;

const cell = (v: Cell) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows: Cell[][]) => rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';

/** Imports without a watch date are stored as timestamp 1; those get an empty date. */
const day = (t?: number) => (t && t > 1 ? todayStr(new Date(t)) : '');
const tmdbLink = (kind: 'tv' | 'movie', id: number) => `https://www.themoviedb.org/${kind}/${id}`;

const SHOW_STATUS: Record<ShowStatus, string> = { watching: 'Watching', plan: 'Plan to watch', finished: 'Finished', dropped: 'Dropped' };
const MOVIE_STATUS: Record<MovieStatus, string> = { watchlist: 'Watchlist', watched: 'Watched' };

/** One row per show and movie. */
export function libraryCsv(d: AppData) {
  const listsOf = (key: string) =>
    Object.values(d.lists)
      .filter((l) => l.items.includes(key))
      .map((l) => l.name)
      .join('; ');
  const rows: Cell[][] = [
    ['Type', 'Title', 'Year', 'Status', 'Added', 'Last watched', 'Episodes seen', 'Episodes aired', 'Stars', 'Reaction', 'Lists', 'Note', 'TMDB ID', 'TMDB link'],
  ];
  const shows = Object.values(d.shows).sort((a, b) => a.name.localeCompare(b.name));
  for (const s of shows) {
    const key = ratingKey('show', s.id);
    const eps = d.watched[s.id] ?? {};
    const p = progress(s, eps);
    const last = Math.max(0, ...Object.values(eps));
    const r = d.ratings[key];
    rows.push(['Show', s.name, s.year, SHOW_STATUS[s.status], day(s.addedAt), day(last), p.seen, p.aired, r?.stars, r?.reaction, listsOf(key), d.notes[key]?.text, s.id, tmdbLink('tv', s.id)]);
  }
  const movies = Object.values(d.movies).sort((a, b) => a.title.localeCompare(b.title));
  for (const m of movies) {
    const key = ratingKey('movie', m.id);
    const r = d.ratings[key];
    rows.push(['Movie', m.title, m.year, MOVIE_STATUS[m.status], day(m.addedAt), m.status === 'watched' ? day(m.watchedAt) : '', '', '', r?.stars, r?.reaction, listsOf(key), d.notes[key]?.text, m.id, tmdbLink('movie', m.id)]);
  }
  return toCsv(rows);
}

/** One row per watched episode and watched movie, newest first (undated ones last). */
export function historyCsv(d: AppData) {
  const entries: { at: number; row: Cell[] }[] = [];
  for (const [sid, eps] of Object.entries(d.watched)) {
    const s = d.shows[+sid];
    if (!s) continue;
    for (const [k, at] of Object.entries(eps)) {
      const [season, episode] = k.split(':').map(Number);
      const r = d.ratings[episodeRatingKey(s.id, season, episode)];
      entries.push({ at, row: [day(at), 'Episode', s.name, s.year, season, episode, r?.stars, r?.reaction, s.id] });
    }
  }
  for (const m of Object.values(d.movies)) {
    if (m.status !== 'watched') continue;
    const r = d.ratings[ratingKey('movie', m.id)];
    entries.push({ at: m.watchedAt ?? 0, row: [day(m.watchedAt), 'Movie', m.title, m.year, '', '', r?.stars, r?.reaction, m.id] });
  }
  entries.sort((a, b) => b.at - a.at);
  return toCsv([['Date', 'Type', 'Title', 'Year', 'Season', 'Episode', 'Stars', 'Reaction', 'TMDB ID'], ...entries.map((e) => e.row)]);
}

/**
 * Watched movies in Letterboxd's import format (letterboxd.com/import). The TMDB id makes
 * Letterboxd match every film exactly. Movies without a watch date are imported as "watched" only.
 */
export function letterboxdCsv(d: AppData) {
  const rows: Cell[][] = [['Title', 'Year', 'tmdbID', 'WatchedDate', 'Rating']];
  const watched = Object.values(d.movies)
    .filter((m) => m.status === 'watched')
    .sort((a, b) => (a.watchedAt ?? 0) - (b.watchedAt ?? 0));
  for (const m of watched) rows.push([m.title, m.year, m.id, day(m.watchedAt), d.ratings[ratingKey('movie', m.id)]?.stars]);
  return { csv: toCsv(rows), count: watched.length };
}

const data = () => useStore.getState();
// The BOM makes Excel read accents (é, ö) correctly.
const BOM = '﻿';

export function downloadLibraryCsv() {
  downloadText(`watchlog-library-${todayStr()}.csv`, BOM + libraryCsv(data()), 'text/csv');
}
export function downloadHistoryCsv() {
  downloadText(`watchlog-history-${todayStr()}.csv`, BOM + historyCsv(data()), 'text/csv');
}
export function downloadLetterboxdCsv() {
  const { csv, count } = letterboxdCsv(data());
  downloadText(`watchlog-letterboxd-${todayStr()}.csv`, csv, 'text/csv');
  return count;
}
