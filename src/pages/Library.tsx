import { useMemo, useState } from 'react';
import { ratingKey, useStore } from '../store';
import { RatingBadge } from '../components/rating';
import { QuickWatchButton } from '../components/QuickWatch';
import { FilterButton, FilterPanel } from '../components/filters';
import { activeFilterCount, matchesFilters, NO_FILTERS, useFilters, useSessionFlag } from '../lib/filters';
import type { MovieStatus, ShowStatus } from '../types';
import { lastWatchedAt, progress } from '../lib/episodes';
import { parseLocalDate, todayStr } from '../lib/util';
import { Empty, McuButton, PageHeader, Poster, ProgressBar, Tabs } from '../components/ui';

export const SHOW_STATUS_LABELS: Record<ShowStatus, string> = {
  watching: 'Watching',
  plan: 'Plan to watch',
  finished: 'Finished',
  dropped: 'Dropped',
};

/** Like useState, but remembered for the session so going back keeps the same tab. */
function useSessionState<T extends string>(key: string, allowed: readonly T[]) {
  const [v, setV] = useState<T>(() => {
    const saved = sessionStorage.getItem(key) as T | null;
    return saved && allowed.includes(saved) ? saved : allowed[0];
  });
  return [
    v,
    (nv: T) => {
      sessionStorage.setItem(key, nv);
      setV(nv);
    },
  ] as const;
}

/**
 * Shows-tab categories. "Caught up" isn't a stored status: it's a Watching show where every aired
 * episode has been seen. It moves back to Watching by itself when a new episode airs.
 */
type ShowTab = ShowStatus | 'caughtup';
const SHOW_TABS: readonly ShowTab[] = ['watching', 'caughtup', 'plan', 'finished', 'dropped'];
// Short labels so all five tabs fit across a phone screen.
const SHOW_TAB_LABELS: Record<ShowTab, string> = {
  watching: 'Watching',
  caughtup: 'Caught up',
  plan: 'Planned',
  finished: 'Finished',
  dropped: 'Dropped',
};
const EMPTY_TEXT: Record<ShowTab, string> = {
  watching: 'Shows with unwatched episodes show up here.',
  caughtup: "Shows you're fully up to date on, waiting for new episodes, show up here.",
  plan: 'Shows you want to watch later show up here.',
  finished: 'Ended shows you watched all of show up here.',
  dropped: "Shows you've stopped watching show up here.",
};
const MOVIE_TABS = ['watchlist', 'watched'] as const;

const uniqueGenres = (items: { genres?: string[] }[]) => [...new Set(items.flatMap((i) => i.genres ?? []))].sort();

function NoMatches({ onClear }: { onClear: () => void }) {
  return (
    <Empty title="Nothing matches your filters">
      <button className="btn" onClick={onClear}>
        Clear filters
      </button>
    </Empty>
  );
}

const shortDate = (s: string) => parseLocalDate(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export function ShowsPage() {
  const shows = useStore((s) => s.shows);
  const watched = useStore((s) => s.watched);
  const ratings = useStore((s) => s.ratings);
  const [filter, setFilter] = useSessionState<ShowTab>('showsFilter', SHOW_TABS);
  const [filters, setFilters] = useFilters('showsFilters');
  const [filtersOpen, setFiltersOpen] = useSessionFlag('showsFiltersOpen');
  const genres = useMemo(() => uniqueGenres(Object.values(shows)), [shows]);

  const all = useMemo(() => {
    const today = todayStr();
    return Object.values(shows)
      .map((s) => {
        const p = progress(s, watched[s.id]);
        const tab: ShowTab = s.status === 'watching' && p.aired > 0 && p.remaining === 0 ? 'caughtup' : s.status;
        const nextDate = s.nextToAir?.airDate && s.nextToAir.airDate >= today ? s.nextToAir.airDate : undefined;
        return { s, p, tab, nextDate, last: lastWatchedAt(watched[s.id]) || s.addedAt };
      })
      .sort((a, b) => b.last - a.last);
  }, [shows, watched]);

  const filtered = useMemo(
    () => all.filter((x) => matchesFilters(filters, ratings[ratingKey('show', x.s.id)], x.s.genres)),
    [all, filters, ratings],
  );

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const { tab } of filtered) c[tab] = (c[tab] ?? 0) + 1;
    return c;
  }, [filtered]);

  const list = useMemo(() => {
    const l = filtered.filter((x) => x.tab === filter);
    // Caught up: shows with the soonest new episode first, then the rest.
    if (filter === 'caughtup') l.sort((a, b) => (a.nextDate ?? '9999').localeCompare(b.nextDate ?? '9999') || b.last - a.last);
    return l;
  }, [filtered, filter]);

  const filtering = activeFilterCount(filters) > 0;

  return (
    <>
      <PageHeader title="Shows">
        <McuButton kind="tv" />
        <FilterButton filters={filters} open={filtersOpen} onToggle={() => setFiltersOpen(!filtersOpen)} />
      </PageHeader>
      <Tabs
        value={filter}
        onChange={setFilter}
        tabs={SHOW_TABS.map((id) => ({ id, label: SHOW_TAB_LABELS[id], count: counts[id] ?? 0 }))}
      />
      {filtersOpen && (
        <FilterPanel filters={filters} onChange={setFilters} genres={genres} shown={filtered.length} total={all.length} />
      )}
      {list.length === 0 ? (
        filtering ? (
          <NoMatches onClear={() => setFilters(NO_FILTERS)} />
        ) : (
          <Empty title={`No ${SHOW_TAB_LABELS[filter].toLowerCase()} shows`}>
            <p>{EMPTY_TEXT[filter]}</p>
          </Empty>
        )
      ) : (
        <div className="grid">
          {list.map(({ s, p, tab, nextDate }) => (
            <a className="tile" key={s.id} href={`#/show/${s.id}`}>
              <Poster
                path={s.posterPath}
                title={s.name}
                badge={
                  <>
                    <RatingBadge rating={ratings[ratingKey('show', s.id)]} />
                    <QuickWatchButton kind="tv" id={s.id} title={s.name} />
                  </>
                }
              />
              <ProgressBar value={p.seen} max={p.aired} />
              <div className="tile-title">{s.name}</div>
              <div className="muted small">
                {tab === 'caughtup' ? (nextDate ? `New ep ${shortDate(nextDate)}` : 'No date yet') : `${p.seen}/${p.aired} episodes`}
              </div>
            </a>
          ))}
        </div>
      )}
    </>
  );
}

export function MoviesPage() {
  const movies = useStore((s) => s.movies);
  const ratings = useStore((s) => s.ratings);
  const [tab, setTab] = useSessionState<MovieStatus>('moviesTab', MOVIE_TABS);
  const [filters, setFilters] = useFilters('moviesFilters');
  const [filtersOpen, setFiltersOpen] = useSessionFlag('moviesFiltersOpen');
  const genres = useMemo(() => uniqueGenres(Object.values(movies)), [movies]);

  const { watchlist, watched, total, shown } = useMemo(() => {
    const all = Object.values(movies);
    const f = all.filter((m) => matchesFilters(filters, ratings[ratingKey('movie', m.id)], m.genres));
    return {
      watchlist: f.filter((m) => m.status === 'watchlist').sort((a, b) => b.addedAt - a.addedAt),
      watched: f.filter((m) => m.status === 'watched').sort((a, b) => (b.watchedAt ?? 0) - (a.watchedAt ?? 0)),
      total: all.length,
      shown: f.length,
    };
  }, [movies, filters, ratings]);
  const list = tab === 'watchlist' ? watchlist : watched;
  const filtering = activeFilterCount(filters) > 0;

  return (
    <>
      <PageHeader title="Movies">
        <McuButton kind="movie" />
        <FilterButton filters={filters} open={filtersOpen} onToggle={() => setFiltersOpen(!filtersOpen)} />
      </PageHeader>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'watchlist', label: 'Watchlist', count: watchlist.length },
          { id: 'watched', label: 'Watched', count: watched.length },
        ]}
      />
      {filtersOpen && <FilterPanel filters={filters} onChange={setFilters} genres={genres} shown={shown} total={total} />}
      {list.length === 0 ? (
        filtering ? (
          <NoMatches onClear={() => setFilters(NO_FILTERS)} />
        ) : (
          <Empty title={tab === 'watchlist' ? 'Your watchlist is empty' : 'No watched movies yet'}>
            <p>Use search to find movies.</p>
          </Empty>
        )
      ) : (
        <div className="grid">
          {list.map((m) => (
            <a className="tile" key={m.id} href={`#/movie/${m.id}`}>
              <Poster
                path={m.posterPath}
                title={m.title}
                badge={
                  <>
                    <RatingBadge rating={ratings[ratingKey('movie', m.id)]} />
                    <QuickWatchButton kind="movie" id={m.id} title={m.title} />
                  </>
                }
              />
              <div className="tile-title">{m.title}</div>
              <div className="muted small">{m.year ?? ''}</div>
            </a>
          ))}
        </div>
      )}
    </>
  );
}
