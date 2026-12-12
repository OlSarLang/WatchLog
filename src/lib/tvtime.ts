/**
 * Import from a TV Time data export (the GDPR/"download my data" zip, or the CSV files inside it).
 *
 * TV Time's export layout has changed over the years, so instead of hard-coding one format this
 * looks at the column names of every CSV/JSON table and picks out anything that looks like
 * watched episodes, followed shows or movies. Shows are matched to TMDB via their TVDB id when
 * available (TV Time used TVDB ids), otherwise by name.
 */
import Papa from 'papaparse';
import { strFromU8, unzipSync } from 'fflate';
import { emptyData, ratingKey, useStore } from '../store';
import type { AppData, ShowStatus } from '../types';
import { epKey } from './episodes';
import { fromMovie, fromShow, importStatus, itemId, useUnmatched, type UnmatchedItem } from './unmatched';
import {
  findByImdb,
  findByTvdb,
  getMovie,
  getShow,
  searchMovie,
  searchTv,
  toTrackedMovie,
  toTrackedShow,
  type TmdbSearchItem,
  type TmdbShow,
} from './tmdb';

// The types and runImport() below are shared by the TV Time and Trakt importers.

export interface ImportShow {
  name: string;
  tmdbId?: number;
  tvdbId?: number;
  /** IMDb id (e.g. "tt0944947"), resolved to TMDB via /find. */
  imdbId?: string;
  year?: number;
  followed: boolean;
  archived: boolean;
  episodes: Map<string, number | undefined>;
  /** Whole-series star rating from the source (IMDb), 0.5–5. */
  rating?: number;
  ratedAt?: number;
}

export interface ImportMovie {
  name: string;
  tmdbId?: number;
  /** IMDb id (e.g. "tt0111161"), resolved to TMDB via /find. */
  imdbId?: string;
  year?: number;
  watched: boolean;
  watchedAt?: number;
  /** Star rating from the source (Letterboxd, IMDb), 0.5–5. */
  rating?: number;
  ratedAt?: number;
}

export interface FileReport {
  name: string;
  rows: number;
  headers: string[];
  episodes: number;
  movies: number;
  follows: number;
}

export interface ParseResult {
  shows: ImportShow[];
  movies: ImportMovie[];
  files: FileReport[];
}

type Row = Record<string, string>;
interface Table {
  name: string;
  rows: Row[];
}

// ---------- reading files ----------

export async function readFiles(files: File[]): Promise<{ name: string; text: string }[]> {
  const out: { name: string; text: string }[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      const entries = unzipSync(new Uint8Array(await f.arrayBuffer()), {
        filter: (e) => /\.(csv|json)$/i.test(e.name) && !e.name.startsWith('__MACOSX'),
      });
      for (const [name, data] of Object.entries(entries)) out.push({ name, text: strFromU8(data) });
    } else {
      out.push({ name: f.name, text: await f.text() });
    }
  }
  return out;
}

function flatten(obj: unknown, prefix = '', out: Row = {}): Row {
  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [k, v] of Object.entries(obj)) flatten(v, prefix ? `${prefix}_${k.toLowerCase()}` : k.toLowerCase(), out);
  } else if (prefix) {
    out[prefix] = obj == null ? '' : String(obj);
  }
  return out;
}

function toTables(name: string, text: string): Table[] {
  if (/\.json$/i.test(name)) {
    const tables: Table[] = [];
    const visit = (v: unknown, path: string) => {
      if (Array.isArray(v)) {
        if (v.length && v[0] && typeof v[0] === 'object' && !Array.isArray(v[0])) {
          tables.push({ name: path, rows: v.map((r) => flatten(r)) });
        }
      } else if (v && typeof v === 'object') {
        for (const [k, c] of Object.entries(v)) visit(c, `${path} › ${k}`);
      }
    };
    try {
      visit(JSON.parse(text), name);
    } catch {
      /* not valid JSON */
    }
    return tables;
  }
  const res = Papa.parse<Row>(text, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.replace(/^﻿/, '').trim().toLowerCase(),
  });
  return [{ name, rows: res.data }];
}

// ---------- parsing ----------

const COLS = {
  showName: ['tv_show_name', 'series_name', 'show_name', 'tv_show_title', 'show_title', 'tv_show', 'series', 'show'],
  showId: ['tv_show_id', 'series_id', 'show_id', 'tvdb_id', 'tvdb_show_id', 'show_tvdb_id', 'series_tvdb_id'],
  season: ['episode_season_number', 'season_number', 'season', 'episode_season'],
  episode: ['episode_number', 'episode_num', 'number_in_season', 'episode'],
  date: ['watched_at', 'seen_at', 'seen_date', 'watch_date', 'created_at', 'updated_at', 'date'],
  movieName: ['movie_name', 'movie_title', 'movie'],
  title: ['title', 'name'],
  entity: ['entity_type', 'object_type', 'media_type', 'kind'],
  type: ['type', 'action', 'status'],
  year: ['release_date', 'year', 'movie_year', 'release_year'],
  archived: ['archived', 'is_archived'],
};
type ColName = keyof typeof COLS;

const pick = (headers: string[], cands: string[]) => cands.find((c) => headers.includes(c));

export function norm(s: string) {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** "Doctor Who (2005)" -> { name: "Doctor Who", year: 2005 } */
function splitYear(raw: string): { name: string; year?: number } {
  const m = raw.match(/^(.*?)\s*\((\d{4})\)\s*$/);
  return m ? { name: m[1], year: Number(m[2]) } : { name: raw };
}

const toInt = (v?: string) => {
  if (v == null || v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : undefined;
};

function parseDate(v?: string) {
  if (!v) return undefined;
  const t = Date.parse(/^\d{4}-\d\d-\d\d \d/.test(v) ? v.replace(' ', 'T') : v);
  return Number.isFinite(t) && t > 0 ? t : undefined;
}

const truthy = (v?: string) => !!v && /^(1|true|yes|y)$/i.test(v.trim());
const minDefined = (a?: number, b?: number) => (a === undefined ? b : b === undefined ? a : Math.min(a, b));

export function parseTvTime(files: { name: string; text: string }[]): ParseResult {
  const shows = new Map<string, ImportShow>();
  const movies = new Map<string, ImportMovie>();
  const reports: FileReport[] = [];

  const showFor = (rawName: string, tvdbId?: number) => {
    const { name, year } = splitYear(rawName);
    const key = name ? `n:${norm(name)}|${year ?? ''}` : `i:${tvdbId}`;
    let s = shows.get(key);
    if (!s) {
      s = { name, year, tvdbId, followed: false, archived: false, episodes: new Map() };
      shows.set(key, s);
    }
    if (tvdbId && !s.tvdbId) s.tvdbId = tvdbId;
    return s;
  };

  for (const file of files) {
    for (const table of toTables(file.name, file.text)) {
      const headers = [...new Set(table.rows.slice(0, 50).flatMap((r) => Object.keys(r)))];
      const c = Object.fromEntries(Object.entries(COLS).map(([k, v]) => [k, pick(headers, v)])) as Record<
        ColName,
        string | undefined
      >;
      const get = (row: Row, col: ColName) => (c[col] ? (row[c[col]!] ?? '').trim() : '');
      // Use the first date column that actually has a value in this row.
      const dateCols = COLS.date.filter((d) => headers.includes(d));
      const getDate = (row: Row) => {
        for (const d of dateCols) {
          const t = parseDate(row[d]?.trim());
          if (t) return t;
        }
        return undefined;
      };
      const report: FileReport = { name: table.name, rows: table.rows.length, headers, episodes: 0, movies: 0, follows: 0 };
      const fileLooksLikeList = /follow|watchlist|want/i.test(table.name);

      for (const row of table.rows) {
        const entity = get(row, 'entity').toLowerCase();
        const type = get(row, 'type').toLowerCase();
        if (/unwatch|unfollow|remove|delete/.test(type)) continue;
        const when = getDate(row);

        let movieName = get(row, 'movieName');
        if (!movieName && entity.includes('movie')) movieName = get(row, 'title');
        if (movieName) {
          const split = splitYear(movieName);
          const year = toInt(get(row, 'year').slice(0, 4)) ?? split.year;
          const key = `${norm(split.name)}|${year ?? ''}`;
          const isList = /follow|watchlist|want|plan/.test(type) || (!type && fileLooksLikeList);
          const m = movies.get(key) ?? { name: split.name, year, watched: false };
          if (!isList) {
            m.watched = true;
            m.watchedAt = minDefined(m.watchedAt, when);
          }
          movies.set(key, m);
          report.movies++;
          continue;
        }
        if (entity.includes('movie')) continue;

        let showName = get(row, 'showName');
        if (!showName && /show|series|episode/.test(entity)) showName = get(row, 'title');
        const tvdbId = toInt(get(row, 'showId')) || undefined;
        if (!showName && !tvdbId) continue;

        const season = toInt(get(row, 'season'));
        const episode = toInt(get(row, 'episode'));
        if (c.season && c.episode) {
          if (season === undefined || episode === undefined) continue;
          const s = showFor(showName, tvdbId);
          const k = epKey(season, episode);
          s.episodes.set(k, minDefined(s.episodes.get(k), when));
          report.episodes++;
        } else {
          const s = showFor(showName, tvdbId);
          s.followed = true;
          if (truthy(get(row, 'archived'))) s.archived = true;
          report.follows++;
        }
      }
      reports.push(report);
    }
  }
  return { shows: [...shows.values()], movies: [...movies.values()], files: reports };
}

// ---------- matching against TMDB + importing ----------

export interface ImportOutcome {
  shows: number;
  episodes: number;
  movies: number;
  unmatched: string[];
  /** Matches where the TMDB title differs from the TV Time title, so the user can double-check. */
  fuzzy: string[];
}

const similar = (a: string, b: string) => a === b || (a.length > 3 && b.length > 3 && (a.includes(b) || b.includes(a)));

function bestMatch(results: TmdbSearchItem[], name: string) {
  const n = norm(name);
  return results.find((r) => norm(r.name ?? r.title ?? '') === n) ?? results[0];
}

export async function runImport(
  parsed: ParseResult,
  onProgress: (p: { done: number; total: number }) => void,
  source = 'TV Time',
): Promise<ImportOutcome> {
  const total = parsed.shows.length + parsed.movies.length;
  let done = 0;
  const tick = () => onProgress({ done: ++done, total });
  onProgress({ done: 0, total });

  const data: AppData = emptyData();
  const meta = new Map<number, { archived: boolean }>();
  const unmatched: string[] = [];
  const fuzzy: string[] = [];
  // For the "Fix unmatched imports" page: full details of what didn't match, and what did.
  const toFix: UnmatchedItem[] = [];
  const resolved: string[] = [];
  const showDetails = new Map<number, Promise<TmdbShow>>();

  async function resolveShow(s: ImportShow): Promise<TmdbSearchItem | undefined> {
    if (s.tmdbId) return { id: s.tmdbId, name: s.name };
    if (s.tvdbId) {
      try {
        const hit = (await findByTvdb(s.tvdbId))[0];
        if (hit && (!s.name || similar(norm(hit.name ?? ''), norm(s.name)))) return hit;
      } catch {
        /* fall back to name search */
      }
    }
    if (s.imdbId) {
      try {
        const hit = (await findByImdb(s.imdbId)).tv_results[0];
        if (hit) return hit;
      } catch {
        /* fall back to name search */
      }
    }
    if (!s.name) return undefined;
    let r = await searchTv(s.name, s.year);
    if (!r.length && s.year) r = await searchTv(s.name);
    return bestMatch(r, s.name);
  }

  await Promise.all(
    parsed.shows.map(async (s) => {
      const label = s.name || `TVDB #${s.tvdbId}`;
      try {
        const hit = await resolveShow(s);
        if (!hit) {
          unmatched.push(`TV: ${label}`);
          toFix.push(fromShow(s, source));
          return;
        }
        if (s.name && norm(hit.name ?? '') !== norm(s.name)) {
          fuzzy.push(`${label} → ${hit.name} (${hit.first_air_date?.slice(0, 4) ?? '?'})`);
          toFix.push({ ...fromShow(s, source), matched: { id: hit.id, title: hit.name ?? '', year: hit.first_air_date?.slice(0, 4) } });
        } else resolved.push(itemId('tv', s.name || `tvdb ${s.tvdbId}`, s.year));
        if (!showDetails.has(hit.id)) showDetails.set(hit.id, getShow(hit.id));
        const d = await showDetails.get(hit.id)!;
        data.shows[d.id] ??= toTrackedShow(d, 'watching');
        const w = (data.watched[d.id] ??= {});
        // Unknown watch dates get timestamp 1 so the episode still counts as watched.
        for (const [k, t] of s.episodes) w[k] = Math.min(w[k] ?? Infinity, t ?? 1);
        if (s.rating) data.ratings[ratingKey('show', d.id)] = { stars: s.rating, at: s.ratedAt ?? Date.now() };
        const m = meta.get(d.id) ?? { archived: false };
        m.archived ||= s.archived;
        meta.set(d.id, m);
      } catch {
        unmatched.push(`TV: ${label}`);
        toFix.push(fromShow(s, source));
      } finally {
        tick();
      }
    }),
  );

  await Promise.all(
    parsed.movies.map(async (m) => {
      try {
        let movieId = m.tmdbId;
        if (!movieId && m.imdbId) {
          try {
            movieId = (await findByImdb(m.imdbId)).movie_results[0]?.id;
          } catch {
            /* fall back to name search */
          }
        }
        if (!movieId) {
          let r = await searchMovie(m.name, m.year);
          if (!r.length && m.year) r = await searchMovie(m.name);
          const hit = bestMatch(r, m.name);
          if (!hit) {
            unmatched.push(`Movie: ${m.name}`);
            toFix.push(fromMovie(m, source));
            return;
          }
          if (norm(hit.title ?? '') !== norm(m.name)) {
            fuzzy.push(`${m.name} → ${hit.title} (${hit.release_date?.slice(0, 4) ?? '?'})`);
            toFix.push({ ...fromMovie(m, source), matched: { id: hit.id, title: hit.title ?? '', year: hit.release_date?.slice(0, 4) } });
          } else resolved.push(itemId('movie', m.name, m.year));
          movieId = hit.id;
        }
        const d = await getMovie(movieId);
        const existing = data.movies[d.id];
        if (existing?.status === 'watched' && !m.watched) return;
        data.movies[d.id] = {
          ...toTrackedMovie(d, m.watched ? 'watched' : 'watchlist'),
          watchedAt: m.watched ? m.watchedAt : undefined,
          addedAt: m.watchedAt ?? Date.now(),
        };
        if (m.rating) data.ratings[ratingKey('movie', d.id)] = { stars: m.rating, at: m.ratedAt ?? Date.now() };
      } catch {
        unmatched.push(`Movie: ${m.name}`);
        toFix.push(fromMovie(m, source));
      } finally {
        tick();
      }
    }),
  );

  // Work out a sensible status for each imported show.
  let episodes = 0;
  for (const show of Object.values(data.shows)) {
    const w = data.watched[show.id] ?? {};
    episodes += Object.keys(w).length;
    show.status = importStatus(show, w, !!meta.get(show.id)?.archived);
  }

  useStore.getState().merge(data);
  useUnmatched.getState().update(toFix, resolved);

  return {
    shows: Object.keys(data.shows).length,
    episodes,
    movies: Object.keys(data.movies).length,
    unmatched: unmatched.sort(),
    fuzzy: fuzzy.sort(),
  };
}
