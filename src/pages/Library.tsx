import { useMemo, useState } from 'react';
import { ratingKey, useStore } from '../store';
import { RatingBadge } from '../components/rating';
import { QuickWatchButton } from '../components/QuickWatch';
import { FilterPanel } from '../components/filters';
import { ListChips, UNLISTED } from '../components/Lists';
import { LibraryToolbar } from '../components/LibraryToolbar';
import { RandomPickButton, type PickItem } from '../components/RandomPick';
import { useStableList } from '../lib/stableList';
import { compareBy, matchesSearch, SORT_IDS, useSessionText, useStoredChoice, type SortId } from '../lib/library';
import { activeFilterCount, matchesFilters, NO_FILTERS, useFilters, useSessionFlag } from '../lib/filters';
import type { MovieStatus, Rating, ShowStatus, TrackedMovie, TrackedShow } from '../types';
import { lastWatchedAt, progress } from '../lib/episodes';
import { parseLocalDate, plural, todayStr } from '../lib/util';
import { Empty, Icon, McuButton, PageHeader, Poster, ProgressBar, Tabs } from '../components/ui';
import { DiscoverGrid } from './Discover';
import { ServiceBadge } from '../components/ServiceBadge';
import { getMyServices, myProvider, useProviderMap } from '../lib/services';
import { toast } from '../lib/toast';
import { useSelection, type Selection } from '../lib/selection';
import { useLongPress } from '../lib/longPress';
import { BulkListSheet, BulkStatusSheet, SelectionBar } from '../components/BulkActions';
import type { Provider } from '../lib/watch';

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
type ShowTab = ShowStatus | 'caughtup' | 'discover';
const SHOW_TABS: readonly ShowTab[] = ['watching', 'caughtup', 'plan', 'finished', 'dropped', 'discover'];
// Short labels so all six tabs fit across a phone screen.
const SHOW_TAB_LABELS: Record<ShowTab, string> = {
  watching: 'Watching',
  caughtup: 'Caught up',
  plan: 'Planned',
  finished: 'Finished',
  dropped: 'Dropped',
  discover: 'New',
};
const EMPTY_TEXT: Record<ShowTab, string> = {
  watching: 'Shows with unwatched episodes show up here.',
  caughtup: "Shows you're fully up to date on, waiting for new episodes, show up here.",
  plan: 'Shows you want to watch later show up here.',
  finished: 'Ended shows you watched all of show up here.',
  dropped: "Shows you've stopped watching show up here.",
  discover: '',
};
const MOVIE_STATUS_TABS = ['watchlist', 'watched'] as const;
type MovieTab = MovieStatus | 'discover';
const MOVIE_TABS: readonly MovieTab[] = [...MOVIE_STATUS_TABS, 'discover'];
const MOVIE_STATUS_LABELS: Record<MovieStatus, string> = { watchlist: 'Watchlist', watched: 'Watched' };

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

/** Green bar for finished shows, red for dropped ones. */
export const barTone = (status: ShowStatus) =>
  status === 'finished' ? ('done' as const) : status === 'dropped' ? ('dropped' as const) : undefined;

const shortDate = (s: string) => parseLocalDate(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** The list chip only shows titles that are in the chosen list. */
/** The list chip filter: one list, "Unlisted" (in none of your lists), or everything. */
function useListFilter(storageKey: string) {
  const lists = useStore((s) => s.lists);
  const [listId, setListId] = useSessionText(storageKey);
  const list = listId && listId !== UNLISTED ? lists[listId] : undefined;
  const unlisted = listId === UNLISTED && Object.keys(lists).length > 0;
  const inFilter = useMemo(() => {
    if (list) {
      const set = new Set(list.items);
      return (key: string) => set.has(key);
    }
    if (unlisted) {
      const anyList = new Set(Object.values(lists).flatMap((l) => l.items));
      return (key: string) => !anyList.has(key);
    }
    return null;
  }, [list, unlisted, lists]);
  // A deleted list (or no lists left) falls back to "All".
  return [list || unlisted ? listId : '', setListId, inFilter] as const;
}

/** Small checkbox on a tile's poster: tap to start selecting (picking this one), or to toggle it once active. */
function SelectToggle({ id, title, selection }: { id: number; title: string; selection: Selection }) {
  const picked = selection.active && selection.ids.has(id);
  return (
    <button
      className={`select-toggle${picked ? ' on' : ''}`}
      aria-label={picked ? `Deselect ${title}` : `Select ${title}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (selection.active) selection.toggle(id);
        else selection.enter(id);
      }}
    >
      <Icon name="check" size={14} />
    </button>
  );
}

function ShowTile({
  s,
  p,
  tab,
  nextDate,
  rating,
  provider,
  selection,
}: {
  s: TrackedShow;
  p: ReturnType<typeof progress>;
  tab: ShowTab;
  nextDate?: string;
  rating?: Rating;
  provider?: Provider;
  selection: Selection;
}) {
  const picked = selection.active && selection.ids.has(s.id);
  const longPress = useLongPress(() => (selection.active ? selection.toggle(s.id) : selection.enter(s.id)));
  return (
    <a
      className={`tile${picked ? ' picked' : ''}`}
      href={`#/show/${s.id}`}
      {...longPress}
      onClick={(e) => {
        if (selection.active) {
          e.preventDefault();
          selection.toggle(s.id);
        }
      }}
    >
      <Poster
        path={s.posterPath}
        title={s.name}
        badge={
          <>
            <RatingBadge rating={rating} />
            <ServiceBadge provider={provider} />
            <SelectToggle id={s.id} title={s.name} selection={selection} />
            {selection.active ? (
              <span className={`quick-watch select-mark${picked ? ' on' : ''}`} aria-hidden>
                {picked && <Icon name="check" size={18} />}
              </span>
            ) : (
              <QuickWatchButton kind="tv" id={s.id} title={s.name} />
            )}
          </>
        }
      />
      <ProgressBar value={p.seen} max={p.aired} tone={barTone(s.status)} />
      <div className="tile-title">{s.name}</div>
      <div className="muted small">
        {tab === 'caughtup' ? (nextDate ? `New ep ${shortDate(nextDate)}` : 'No date yet') : `${p.seen}/${p.aired} episodes`}
      </div>
    </a>
  );
}

function MovieTile({
  m,
  rating,
  provider,
  selection,
}: {
  m: TrackedMovie;
  rating?: Rating;
  provider?: Provider;
  selection: Selection;
}) {
  const picked = selection.active && selection.ids.has(m.id);
  const longPress = useLongPress(() => (selection.active ? selection.toggle(m.id) : selection.enter(m.id)));
  return (
    <a
      className={`tile${picked ? ' picked' : ''}`}
      href={`#/movie/${m.id}`}
      {...longPress}
      onClick={(e) => {
        if (selection.active) {
          e.preventDefault();
          selection.toggle(m.id);
        }
      }}
    >
      <Poster
        path={m.posterPath}
        title={m.title}
        badge={
          <>
            <RatingBadge rating={rating} />
            <ServiceBadge provider={provider} />
            <SelectToggle id={m.id} title={m.title} selection={selection} />
            {selection.active ? (
              <span className={`quick-watch select-mark${picked ? ' on' : ''}`} aria-hidden>
                {picked && <Icon name="check" size={18} />}
              </span>
            ) : (
              <QuickWatchButton kind="movie" id={m.id} title={m.title} />
            )}
          </>
        }
      />
      <div className="tile-title">{m.title}</div>
      <div className="muted small">{m.year ?? ''}</div>
    </a>
  );
}

export function ShowsPage() {
  const shows = useStore((s) => s.shows);
  const watched = useStore((s) => s.watched);
  const ratings = useStore((s) => s.ratings);
  const notes = useStore((s) => s.notes);
  const [filter, setFilter] = useSessionState<ShowTab>('showsFilter', SHOW_TABS);
  const [filters, setFilters] = useFilters('showsFilters');
  const [filtersOpen, setFiltersOpen] = useSessionFlag('showsFiltersOpen');
  const [query, setQuery] = useSessionText('showsSearch');
  const [sort, setSort] = useStoredChoice<SortId>('watchlog.showsSort', SORT_IDS, 'recent');
  const [listId, setListId, listItems] = useListFilter('showsList');
  const genres = useMemo(() => uniqueGenres(Object.values(shows)), [shows]);
  const providerMap = useProviderMap();
  const myServices = getMyServices();
  const selection = useSelection();
  const [sheet, setSheet] = useState<'list' | 'status' | null>(null);

  const all = useMemo(() => {
    const today = todayStr();
    return Object.values(shows).map((s) => {
      const p = progress(s, watched[s.id]);
      const tab: ShowTab = s.status === 'watching' && p.aired > 0 && p.remaining === 0 ? 'caughtup' : s.status;
      const nextDate = s.nextToAir?.airDate && s.nextToAir.airDate >= today ? s.nextToAir.airDate : undefined;
      return { s, p, tab, nextDate, last: lastWatchedAt(watched[s.id]) || s.addedAt };
    });
  }, [shows, watched]);

  const filtered = useMemo(
    () =>
      all.filter(
        (x) =>
          (!listItems || listItems(ratingKey('show', x.s.id))) &&
          // Search looks in your notes too ("recommended by Anna").
          matchesSearch(`${x.s.name} ${notes[ratingKey('show', x.s.id)]?.text ?? ''}`, query) &&
          matchesFilters(filters, ratings[ratingKey('show', x.s.id)], x.s.genres, x.s.providers?.ids),
      ),
    [all, filters, ratings, query, listItems, notes],
  );

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const { tab } of filtered) c[tab] = (c[tab] ?? 0) + 1;
    return c;
  }, [filtered]);

  const sortedList = useMemo(() => {
    const l = filtered.filter((x) => x.tab === filter);
    if (filter === 'caughtup' && sort === 'recent') {
      // Caught up: shows with the soonest new episode first, then the rest.
      return l.sort((a, b) => (a.nextDate ?? '9999').localeCompare(b.nextDate ?? '9999') || b.last - a.last);
    }
    const cmp = compareBy(sort);
    const key = (x: (typeof l)[number]) => ({
      title: x.s.name,
      recent: x.last,
      stars: ratings[ratingKey('show', x.s.id)]?.stars,
      release: x.s.year,
    });
    return l.map((x) => ({ x, k: key(x) })).sort((a, b) => cmp(a.k, b.k)).map((y) => y.x);
  }, [filtered, filter, sort, ratings]);

  // Marked shows stay where they are (even if they now belong to another tab) until you switch
  // tab, sort or filter, or come back to the page.
  const allById = useMemo(() => new Map(all.map((x) => [String(x.s.id), x])), [all]);
  const list = useStableList(
    sortedList,
    (x) => String(x.s.id),
    `${filter}|${sort}|${query}|${listId}|${JSON.stringify(filters)}`,
    (k) => allById.get(k),
  );

  const narrowed = activeFilterCount(filters) > 0 || !!query.trim() || !!listId;
  const clearAll = () => {
    setFilters(NO_FILTERS);
    setQuery('');
    setListId('');
  };

  return (
    <>
      <PageHeader title="Shows">
        <McuButton kind="tv" />
      </PageHeader>
      <Tabs
        value={filter}
        onChange={setFilter}
        tabs={SHOW_TABS.map((id) => ({ id, label: SHOW_TAB_LABELS[id], count: id === 'discover' ? undefined : counts[id] ?? 0 }))}
      />
      {filter === 'discover' ? (
        <DiscoverGrid kind="tv" />
      ) : (
        <>
          <LibraryToolbar
            query={query}
            onQuery={setQuery}
            sort={sort}
            onSort={setSort}
            placeholder="Search your shows"
            filters={filters}
            filtersOpen={filtersOpen}
            onToggleFilters={() => setFiltersOpen(!filtersOpen)}
          />
          <ListChips kind="show" value={listId} onChange={setListId} />
          {filtersOpen && (
            <FilterPanel filters={filters} onChange={setFilters} genres={genres} shown={filtered.length} total={all.length} />
          )}
          {list.length === 0 ? (
            narrowed ? (
              <NoMatches onClear={clearAll} />
            ) : (
              <Empty title={`No ${SHOW_TAB_LABELS[filter].toLowerCase()} shows`}>
                <p>{EMPTY_TEXT[filter]}</p>
              </Empty>
            )
          ) : (
            <div className="grid">
              {list.map(({ s, p, tab, nextDate }) => (
                <ShowTile
                  key={s.id}
                  s={s}
                  p={p}
                  tab={tab}
                  nextDate={nextDate}
                  rating={ratings[ratingKey('show', s.id)]}
                  provider={myProvider(s.providers?.ids, myServices, providerMap)}
                  selection={selection}
                />
              ))}
            </div>
          )}
        </>
      )}

      <SelectionBar
        selection={selection}
        visibleIds={list.map(({ s }) => s.id)}
        onList={() => setSheet('list')}
        onStatus={() => setSheet('status')}
        onRemove={() => {
          const n = selection.ids.size;
          if (!confirm(`Remove ${plural(n, 'show')} and their watch history?`)) return;
          const { removeShow } = useStore.getState();
          for (const id of selection.ids) removeShow(id);
          toast(`Removed ${plural(n, 'show')}`);
          selection.exit();
        }}
      />
      {sheet === 'list' && (
        <BulkListSheet items={[...selection.ids].map((id) => ratingKey('show', id))} onClose={() => setSheet(null)} />
      )}
      {sheet === 'status' && (
        <BulkStatusSheet
          options={(Object.keys(SHOW_STATUS_LABELS) as ShowStatus[]).map((id) => ({ id, label: SHOW_STATUS_LABELS[id] }))}
          onPick={(status) => {
            const { setShowStatus } = useStore.getState();
            for (const id of selection.ids) setShowStatus(id, status);
            toast(`Set ${plural(selection.ids.size, 'show')} to ${SHOW_STATUS_LABELS[status]}`);
          }}
          onClose={() => setSheet(null)}
        />
      )}
    </>
  );
}

export function MoviesPage() {
  const movies = useStore((s) => s.movies);
  const ratings = useStore((s) => s.ratings);
  const notes = useStore((s) => s.notes);
  const [tab, setTab] = useSessionState<MovieTab>('moviesTab', MOVIE_TABS);
  const [filters, setFilters] = useFilters('moviesFilters');
  const [filtersOpen, setFiltersOpen] = useSessionFlag('moviesFiltersOpen');
  const [query, setQuery] = useSessionText('moviesSearch');
  const [sort, setSort] = useStoredChoice<SortId>('watchlog.moviesSort', SORT_IDS, 'recent');
  const [listId, setListId, listItems] = useListFilter('moviesList');
  const genres = useMemo(() => uniqueGenres(Object.values(movies)), [movies]);
  const providerMap = useProviderMap();
  const myServices = getMyServices();
  const selection = useSelection();
  const [sheet, setSheet] = useState<'list' | 'status' | null>(null);

  const { watchlist, watched, total, shown } = useMemo(() => {
    const all = Object.values(movies);
    const f = all.filter(
      (m) =>
        (!listItems || listItems(ratingKey('movie', m.id))) &&
        matchesSearch(`${m.title} ${notes[ratingKey('movie', m.id)]?.text ?? ''}`, query) &&
        matchesFilters(filters, ratings[ratingKey('movie', m.id)], m.genres, m.providers?.ids),
    );
    const cmp = compareBy(sort);
    const sorted = (status: MovieStatus) =>
      f
        .filter((m) => m.status === status)
        .map((m) => ({
          m,
          k: {
            title: m.title,
            recent: (status === 'watched' ? m.watchedAt : m.addedAt) ?? 0,
            stars: ratings[ratingKey('movie', m.id)]?.stars,
            release: m.releaseDate ?? m.year,
          },
        }))
        .sort((a, b) => cmp(a.k, b.k))
        .map((x) => x.m);
    return { watchlist: sorted('watchlist'), watched: sorted('watched'), total: all.length, shown: f.length };
  }, [movies, filters, ratings, query, sort, listItems, notes]);
  // A movie you mark stays put (instead of jumping to the other tab) until you switch tab, sort or
  // filter, or come back to the page.
  const list = useStableList(
    tab === 'watchlist' ? watchlist : watched,
    (m) => String(m.id),
    `${tab}|${sort}|${query}|${listId}|${JSON.stringify(filters)}`,
    (k) => movies[+k],
  );
  const narrowed = activeFilterCount(filters) > 0 || !!query.trim() || !!listId;
  const clearAll = () => {
    setFilters(NO_FILTERS);
    setQuery('');
    setListId('');
  };
  // The dice picks from the watchlist, narrowed by the same filters, search and list.
  const pickable: PickItem[] = useMemo(
    () => watchlist.map((m) => ({ kind: 'movie', id: m.id, title: m.title, posterPath: m.posterPath, year: m.year, genres: m.genres })),
    [watchlist],
  );

  return (
    <>
      <PageHeader title="Movies">
        <McuButton kind="movie" />
        <RandomPickButton items={pickable} what="watchlist" />
      </PageHeader>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'watchlist', label: 'Watchlist', count: watchlist.length },
          { id: 'watched', label: 'Watched', count: watched.length },
          { id: 'discover', label: 'New' },
        ]}
      />
      {tab === 'discover' ? (
        <DiscoverGrid kind="movie" />
      ) : (
        <>
          <LibraryToolbar
            query={query}
            onQuery={setQuery}
            sort={sort}
            onSort={setSort}
            placeholder="Search your movies"
            filters={filters}
            filtersOpen={filtersOpen}
            onToggleFilters={() => setFiltersOpen(!filtersOpen)}
          />
          <ListChips kind="movie" value={listId} onChange={setListId} />
          {filtersOpen && <FilterPanel filters={filters} onChange={setFilters} genres={genres} shown={shown} total={total} />}
          {list.length === 0 ? (
            narrowed ? (
              <NoMatches onClear={clearAll} />
            ) : (
              <Empty title={tab === 'watchlist' ? 'Your watchlist is empty' : 'No watched movies yet'}>
                <p>Use search to find movies.</p>
              </Empty>
            )
          ) : (
            <div className="grid">
              {list.map((m) => (
                <MovieTile
                  key={m.id}
                  m={m}
                  rating={ratings[ratingKey('movie', m.id)]}
                  provider={myProvider(m.providers?.ids, myServices, providerMap)}
                  selection={selection}
                />
              ))}
            </div>
          )}
        </>
      )}

      <SelectionBar
        selection={selection}
        visibleIds={list.map((m) => m.id)}
        onList={() => setSheet('list')}
        onStatus={() => setSheet('status')}
        onRemove={() => {
          const n = selection.ids.size;
          if (!confirm(`Remove ${plural(n, 'movie')}?`)) return;
          const { removeMovie } = useStore.getState();
          for (const id of selection.ids) removeMovie(id);
          toast(`Removed ${plural(n, 'movie')}`);
          selection.exit();
        }}
      />
      {sheet === 'list' && (
        <BulkListSheet items={[...selection.ids].map((id) => ratingKey('movie', id))} onClose={() => setSheet(null)} />
      )}
      {sheet === 'status' && (
        <BulkStatusSheet
          options={(Object.keys(MOVIE_STATUS_LABELS) as MovieStatus[]).map((id) => ({ id, label: MOVIE_STATUS_LABELS[id] }))}
          onPick={(status) => {
            const { setMovieStatus } = useStore.getState();
            for (const id of selection.ids) setMovieStatus(id, status);
            toast(`Set ${plural(selection.ids.size, 'movie')} to ${MOVIE_STATUS_LABELS[status]}`);
          }}
          onClose={() => setSheet(null)}
        />
      )}
    </>
  );
}
