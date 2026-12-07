import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import type { TrackedShow } from '../types';
import { epKey, fmtEp } from '../lib/episodes';
import { movieReleaseEvents } from '../lib/releases';
import { loadSeason } from '../lib/seasonCache';
import type { TmdbEpisode } from '../lib/tmdb';
import { img } from '../lib/tmdb';
import { go } from '../lib/router';
import { DAY, haptic, parseLocalDate, todayStr } from '../lib/util';
import { CheckCircle, Icon, Poster, Spinner } from '../components/ui';

interface DayItem {
  key: string;
  date: string;
  title: string;
  sub: string;
  poster: string | null;
  href: string;
  /** For episodes: lets you tick it off from the calendar */
  ep?: { showId: number; season: number; episode: number; watched: boolean; aired: boolean };
  /** For movies */
  movieWatched?: boolean;
}

const SESSION_KEY = 'calendarMonth';

/** First day of the week for the user's locale (0 = Sunday, 1 = Monday). Defaults to Monday. */
function firstDayOfWeek(): number {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const loc = new Intl.Locale(navigator.language) as any;
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info?.firstDay) return info.firstDay % 7;
  } catch {
    /* not supported */
  }
  return 1;
}

function monthRange(year: number, month: number) {
  return { start: todayStr(new Date(year, month, 1)), end: todayStr(new Date(year, month + 1, 0)) };
}

/**
 * Which seasons could have episodes in [start, end]? Only those are fetched.
 * Skips dropped shows, shows with nothing aired or scheduled in/after the month, and seasons that
 * ended before the month (a later season had already started) or begin after it.
 */
export function relevantSeasons(shows: TrackedShow[], start: string, end: string) {
  const out: { show: TrackedShow; season: number; maxAge: number }[] = [];
  for (const show of shows) {
    if (show.status === 'dropped') continue;
    const lastDate = show.lastAired?.airDate;
    const nextDate = show.nextToAir?.airDate;
    if ((!lastDate || lastDate < start) && !nextDate) continue;
    const regular = show.seasons.filter((s) => s.season > 0);
    regular.forEach((s, i) => {
      // Nothing has aired since before this month: only the upcoming season (or later) can be in it.
      if (lastDate && lastDate < start && s.season < (show.nextToAir?.season ?? Infinity)) return;
      const seasonStart = s.airDate ?? (s.season === show.nextToAir?.season ? nextDate : undefined);
      if (!seasonStart || seasonStart > end) return;
      const nextSeasonStart = regular[i + 1]?.airDate;
      if (nextSeasonStart && nextSeasonStart <= start) return;
      const finished = !!show.lastAired && show.lastAired.season > s.season;
      out.push({ show, season: s.season, maxAge: finished ? 30 * DAY : DAY });
    });
  }
  return out;
}

function useMonthEpisodes(year: number, month: number) {
  const shows = useStore((s) => s.shows);
  const [episodes, setEpisodes] = useState<{ show: TrackedShow; e: TmdbEpisode }[] | null>(null);

  useEffect(() => {
    let alive = true;
    const { start, end } = monthRange(year, month);
    const jobs = relevantSeasons(Object.values(shows), start, end);
    Promise.all(
      jobs.map(async ({ show, season, maxAge }) => {
        try {
          const list = await loadSeason(show.id, season, maxAge);
          return list.filter((e) => e.air_date && e.air_date >= start && e.air_date <= end).map((e) => ({ show, e }));
        } catch {
          return [];
        }
      }),
    ).then((res) => alive && setEpisodes(res.flat()));
    return () => {
      alive = false;
    };
  }, [year, month, shows]);

  return episodes;
}

export function CalendarView() {
  const today = todayStr();
  const [{ year, month }, setYM] = useState(() => {
    const saved = sessionStorage.getItem(SESSION_KEY);
    if (saved) {
      const [y, m] = saved.split('-').map(Number);
      if (y && m >= 0) return { year: y, month: m };
    }
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const [selected, setSelected] = useState<string | null>(null);
  const movies = useStore((s) => s.movies);
  const watched = useStore((s) => s.watched);
  const setWatched = useStore((s) => s.setWatched);
  const episodes = useMonthEpisodes(year, month);

  const changeMonth = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    const next = { year: d.getFullYear(), month: d.getMonth() };
    sessionStorage.setItem(SESSION_KEY, `${next.year}-${next.month}`);
    setYM(next);
    setSelected(null);
  };
  const goToday = () => {
    const d = new Date();
    sessionStorage.setItem(SESSION_KEY, `${d.getFullYear()}-${d.getMonth()}`);
    setYM({ year: d.getFullYear(), month: d.getMonth() });
    setSelected(today);
  };

  const byDate = useMemo(() => {
    const map = new Map<string, DayItem[]>();
    const add = (i: DayItem) => map.set(i.date, [...(map.get(i.date) ?? []), i]);
    for (const { show, e } of episodes ?? []) {
      const isWatched = !!watched[show.id]?.[epKey(e.season_number, e.episode_number)];
      add({
        key: `e${show.id}-${e.season_number}-${e.episode_number}`,
        date: e.air_date!,
        title: show.name,
        sub: `${fmtEp(e.season_number, e.episode_number)}${e.name && !/^Episode \d+$/.test(e.name) ? ` · ${e.name}` : ''}`,
        poster: show.posterPath,
        href: `/show/${show.id}`,
        ep: { showId: show.id, season: e.season_number, episode: e.episode_number, watched: isWatched, aired: e.air_date! <= today },
      });
    }
    const { start, end } = monthRange(year, month);
    for (const m of Object.values(movies)) {
      for (const r of movieReleaseEvents(m)) {
        if (r.date < start || r.date > end) continue;
        add({
          key: `m${m.id}${r.kind}`,
          date: r.date,
          title: m.title,
          sub: r.label,
          poster: m.posterPath,
          href: `/movie/${m.id}`,
          movieWatched: m.status === 'watched',
        });
      }
    }
    for (const list of map.values()) list.sort((a, b) => a.title.localeCompare(b.title) || a.sub.localeCompare(b.sub));
    return map;
  }, [episodes, movies, watched, year, month, today]);

  // Build the grid: blanks before day 1 so weeks line up with the locale's first weekday.
  const fdw = firstDayOfWeek();
  const offset = (new Date(year, month, 1).getDay() - fdw + 7) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = [
    ...Array<null>(offset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => todayStr(new Date(year, month, i + 1))),
  ];
  while (cells.length % 7) cells.push(null);

  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Date(2024, 0, 7 + ((fdw + i) % 7)).toLocaleDateString(undefined, { weekday: 'short' }),
  );
  const monthLabel = new Date(year, month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  // Default selection: today if it's in this month, else the first day with something on it.
  const selectedDay =
    selected ?? (today.startsWith(monthRange(year, month).start.slice(0, 7)) ? today : [...byDate.keys()].sort()[0] ?? null);
  const dayItems = selectedDay ? (byDate.get(selectedDay) ?? []) : [];

  return (
    <>
      <div className="cal-nav">
        <button className="icon-btn" onClick={() => changeMonth(-1)} aria-label="Previous month">
          <Icon name="back" />
        </button>
        <div className="cal-month">{monthLabel}</div>
        <button className="btn small" onClick={goToday}>
          Today
        </button>
        <button className="icon-btn" onClick={() => changeMonth(1)} aria-label="Next month">
          <Icon name="back" className="flip" />
        </button>
      </div>

      <div className="cal-grid" role="grid" aria-label={monthLabel}>
        {weekdays.map((w) => (
          <div key={w} className="cal-weekday">
            {w}
          </div>
        ))}
        {cells.map((date, i) => {
          if (!date) return <div key={`b${i}`} className="cal-cell blank" />;
          const items = byDate.get(date) ?? [];
          const first = items[0];
          const allDone =
            items.length > 0 && items.every((x) => (x.ep ? x.ep.watched : x.movieWatched));
          return (
            <button
              key={date}
              className={[
                'cal-cell',
                date === today && 'today',
                date === selectedDay && 'selected',
                items.length > 0 && 'has-items',
                allDone && 'done',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => setSelected(date)}
              aria-label={`${parseLocalDate(date).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}: ${items.length} items`}
            >
              {first?.poster && <img className="cal-poster" src={img(first.poster, 'w92')} alt="" loading="lazy" />}
              <span className="cal-day">{Number(date.slice(8))}</span>
              {items.length > 1 && <span className="cal-count">{items.length}</span>}
            </button>
          );
        })}
      </div>
      {episodes === null && <p className="muted small center">Loading episodes…</p>}

      {selectedDay && (
        <section>
          <h2 className="section">
            {parseLocalDate(selectedDay).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
          </h2>
          {episodes === null && !dayItems.length ? (
            <Spinner />
          ) : dayItems.length === 0 ? (
            <p className="muted small">Nothing airs this day.</p>
          ) : (
            <div className="list">
              {dayItems.map((i) => (
                <div className="card compact" role="link" key={i.key} onClick={() => go(i.href)}>
                  <Poster path={i.poster} title={i.title} size="w92" />
                  <div className="card-body">
                    <div className="card-title">{i.title}</div>
                    <div className="muted small ellipsis">{i.sub}</div>
                  </div>
                  {i.ep && (
                    <CheckCircle
                      checked={i.ep.watched}
                      disabled={!i.ep.aired && !i.ep.watched}
                      label="Mark watched"
                      onClick={(e) => {
                        e.stopPropagation();
                        const ep = i.ep!;
                        setWatched(ep.showId, [{ season: ep.season, episode: ep.episode }], !ep.watched);
                        if (!ep.watched) haptic();
                      }}
                    />
                  )}
                  {i.movieWatched && <Icon name="check" size={20} className="accent" />}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
