import type { Ep, SeasonSummary, ShowStatus, TrackedShow } from '../types';

export const epKey = (season: number, episode: number) => `${season}:${episode}`;

export const fmtEp = (season: number, episode: number) =>
  `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;

export const isEnded = (show: TrackedShow) => show.tmdbStatus === 'Ended' || show.tmdbStatus === 'Canceled';

/** Has this episode aired, judging by the show's latest aired episode? Specials (season 0) always count as aired. */
export function isAired(show: TrackedShow, season: number, episode: number) {
  const last = show.lastAired;
  if (!last) return false;
  if (season === 0) return true;
  return season < last.season || (season === last.season && episode <= last.episode);
}

/**
 * All aired episodes in order. Specials (season 0) are excluded by default; with
 * `includeSpecials` on, they're appended after the regular seasons, since TMDB gives us no
 * reliable air-date ordering for them against the rest of the show.
 */
export function* airedEpisodes(show: TrackedShow): Generator<Ep> {
  for (const s of show.seasons) {
    if (s.season === 0) continue;
    for (let e = 1; e <= s.episodeCount; e++) {
      if (!isAired(show, s.season, e)) return;
      yield { season: s.season, episode: e };
    }
  }
  if (show.includeSpecials) {
    const specials = show.seasons.find((s) => s.season === 0);
    for (let e = 1; e <= (specials?.episodeCount ?? 0); e++) yield { season: 0, episode: e };
  }
}

export function airedInSeason(show: TrackedShow, s: SeasonSummary): Ep[] {
  const out: Ep[] = [];
  for (let e = 1; e <= s.episodeCount; e++) if (isAired(show, s.season, e)) out.push({ season: s.season, episode: e });
  return out;
}

/**
 * Is every episode of this season out? True when the season's last episode has aired and nothing
 * more is scheduled for it (the show has moved on to a later season, has ended, or has no next episode
 * scheduled in this season).
 */
export function seasonFullyReleased(show: TrackedShow, season: number) {
  const s = show.seasons.find((x) => x.season === season);
  const last = show.lastAired;
  if (!s || season === 0 || s.episodeCount === 0 || !last) return false;
  if (!isAired(show, season, s.episodeCount)) return false;
  const next = show.nextToAir;
  return last.season > season || isEnded(show) || !next || next.season > season;
}

/**
 * "Ready to binge": you've started the show and are up to episode 1 of a season that's fully out.
 * Returns that season's summary, or null.
 */
export function bingeSeason(show: TrackedShow, watched: Record<string, number> = {}): SeasonSummary | null {
  const next = nextUp(show, watched);
  if (!next || next.episode !== 1 || Object.keys(watched).length === 0) return null;
  if (!seasonFullyReleased(show, next.season)) return null;
  return show.seasons.find((s) => s.season === next.season) ?? null;
}

export function nextUp(show: TrackedShow, watched: Record<string, number> = {}): Ep | null {
  for (const ep of airedEpisodes(show)) if (!watched[epKey(ep.season, ep.episode)]) return ep;
  return null;
}

export function progress(show: TrackedShow, watched: Record<string, number> = {}) {
  let aired = 0;
  let seen = 0;
  for (const ep of airedEpisodes(show)) {
    aired++;
    if (watched[epKey(ep.season, ep.episode)]) seen++;
  }
  return { aired, seen, remaining: aired - seen };
}

/**
 * One color per show state, shared by the progress bar and the quick-watch checkmark so they
 * always agree: plan (not started) / watching (in progress) / caughtup (nothing left to watch
 * yet) / done (finished) / dropped.
 */
export type ShowTone = 'plan' | 'watching' | 'caughtup' | 'done' | 'dropped';

export function showTone(status: ShowStatus, p?: { aired: number; remaining: number } | null): ShowTone {
  if (status === 'finished') return 'done';
  if (status === 'dropped') return 'dropped';
  if (status === 'plan') return 'plan';
  return p && p.aired > 0 && p.remaining === 0 ? 'caughtup' : 'watching';
}

export function lastWatchedAt(watched: Record<string, number> = {}) {
  let max = 0;
  for (const t of Object.values(watched)) if (t > max) max = t;
  return max;
}

/** Unwatched aired episodes that come before the given one. */
export function earlierUnwatched(show: TrackedShow, watched: Record<string, number>, season: number, episode: number): Ep[] {
  const out: Ep[] = [];
  for (const ep of airedEpisodes(show)) {
    if (ep.season > season || (ep.season === season && ep.episode >= episode)) break;
    if (!watched[epKey(ep.season, ep.episode)]) out.push(ep);
  }
  return out;
}

/**
 * Did a new episode of this show air today, and is it the very next thing to watch (not buried
 * behind older unwatched episodes)? Matches the "New today" tag shown on its Up Next card exactly,
 * so the count on the nav icon always corresponds to a tag you can actually find on that page.
 */
export function newToday(show: TrackedShow, watched: Record<string, number> = {}, today: string) {
  if (show.status !== 'watching') return false;
  const last = show.lastAired;
  if (!last || last.airDate !== today || last.season === 0) return false;
  const next = nextUp(show, watched);
  return !!next && next.season === last.season && next.episode === last.episode;
}

/** Typical episode length when TMDB doesn't say. */
export const DEFAULT_EPISODE_MIN = 40;

/** Rough watch time for `episodes` episodes of this show, in minutes. */
export const minutesFor = (show: TrackedShow, episodes: number) => episodes * (show.runtime || DEFAULT_EPISODE_MIN);
