import { useMemo, useState } from 'react';
import { pauseKey, useStore } from '../store';
import type { Ep, SeasonSummary, TrackedMovie, TrackedShow } from '../types';
import { airedInSeason, bingeSeason, fmtEp, lastWatchedAt, minutesFor, nextUp, progress } from '../lib/episodes';
import { useSeason } from '../lib/seasonCache';
import { go } from '../lib/router';
import { toast } from '../lib/toast';
import { DAY, errMsg, fmtDuration, haptic, plural, todayStr } from '../lib/util';
import { Empty, Icon, PageHeader, Poster, Tabs } from '../components/ui';
import { PirateButton } from '../components/PirateButton';
import { RandomPickButton, type PickItem } from '../components/RandomPick';
import { pirateQuery } from '../lib/pirate';
import { BackupBanner } from '../components/Backup';
import { SwipeToCheck } from '../components/SwipeToCheck';
import { PullToRefresh } from '../components/PullToRefresh';
import { fmtTime } from '../components/PauseEditor';
import { refreshLibrary } from '../lib/refresh';
import { useStableList } from '../lib/stableList';
import { CalendarExportButton, UpcomingList } from './Upcoming';
import { CalendarView } from './Calendar';

type View = 'next' | 'upcoming' | 'calendar';
const VIEWS: readonly View[] = ['next', 'upcoming', 'calendar'];

/**
 * Pool for "Pick something for me" on Up Next: movies on the watchlist, plus any show that's
 * being watched and has something left to watch. Shows whose next season is ready to binge are
 * added twice, weighting the pick toward things you could sit down and get through right now.
 */
function buildPickPool(shows: Record<number, TrackedShow>, movies: Record<number, TrackedMovie>, watched: Record<number, Record<string, number>>): PickItem[] {
  const pool: PickItem[] = [];
  for (const m of Object.values(movies)) {
    if (m.status !== 'watchlist') continue;
    pool.push({ kind: 'movie', id: m.id, title: m.title, posterPath: m.posterPath, year: m.year, genres: m.genres });
  }
  for (const s of Object.values(shows)) {
    if (s.status !== 'watching') continue;
    const w = watched[s.id] ?? {};
    if (!nextUp(s, w)) continue;
    const item: PickItem = { kind: 'tv', id: s.id, title: s.name, posterPath: s.posterPath, year: s.year, genres: s.genres };
    pool.push(item);
    if (bingeSeason(s, w)) pool.push(item);
  }
  return pool;
}

interface Item {
  show: TrackedShow;
  next: Ep;
  remaining: number;
  last: number;
  binge: SeasonSummary | null;
}

export function markNext(show: TrackedShow, next: Ep) {
  const { setWatched } = useStore.getState();
  setWatched(show.id, [next], true);
  haptic();
  toast(`${show.name} ${fmtEp(next.season, next.episode)} watched`, {
    label: 'Undo',
    run: () => setWatched(show.id, [next], false),
  });
}

const bingeLabel = (season: SeasonSummary) => (season.name && !/^Season \d+$/.test(season.name) ? season.name : `Season ${season.season}`);

function markBingeSeason(show: TrackedShow, season: SeasonSummary) {
  const eps = airedInSeason(show, season);
  if (!eps.length) return;
  const { setWatched } = useStore.getState();
  setWatched(show.id, eps, true);
  haptic();
  toast(`Marked all ${plural(eps.length, 'episode')} of ${show.name} ${bingeLabel(season)} as watched`, {
    label: 'Undo',
    run: () => setWatched(show.id, eps, false),
  });
}

function UpNextCard({ show, next, remaining, binge }: Item) {
  const { episodes } = useSeason(show.id, next.season);
  const ep = episodes?.find((e) => e.episode_number === next.episode);
  const last = show.lastAired;
  const isNew = !!last && last.airDate === todayStr() && last.season === next.season && last.episode === next.episode;
  const paused = useStore((s) => s.paused[pauseKey(show.id, next.season, next.episode)]);
  return (
    <SwipeToCheck onSwipe={() => markNext(show, next)}>
      <div className={`card${binge ? ' binge' : ''}`} role="link" onClick={() => go(`/show/${show.id}`)}>
        <Poster path={show.posterPath} title={show.name} size="w185" />
        <div className="card-body">
          <div className="card-title">{show.name}</div>
          {binge && (
            <div className="binge-tag">
              {bingeLabel(binge)} · all {plural(binge.episodeCount, 'episode')} out
            </div>
          )}
          <div className="ep-code">
            {fmtEp(next.season, next.episode)}
            {isNew && <span className="new-tag">New today</span>}
          </div>
          <div className="ep-name">{ep?.name || ' '}</div>
          {paused && <div className="pause-chip small">⏸ Stopped at {fmtTime(paused.seconds)}</div>}
          <div className="muted small">
            {plural(remaining, 'episode')} left · about {fmtDuration(minutesFor(show, remaining))}
          </div>
          {binge && (
            <button
              className="text-btn left"
              onClick={(e) => {
                e.stopPropagation();
                markBingeSeason(show, binge);
              }}
            >
              Mark all {plural(binge.episodeCount, 'episode')} of {bingeLabel(binge)} watched
            </button>
          )}
        </div>
        {/* Ready to binge: search for the whole season pack (S03), not just the first episode */}
        <PirateButton query={binge ? pirateQuery(show.name, { season: binge.season }) : pirateQuery(show.name, { ep: next })} />
        <button
          className="check-btn"
          aria-label="Mark watched"
          onClick={(e) => {
            e.stopPropagation();
            markNext(show, next);
          }}
        >
          <Icon name="check" size={26} />
        </button>
      </div>
    </SwipeToCheck>
  );
}

interface AiringItem {
  show: TrackedShow;
  airDate: string;
  ep: Ep;
}

function weekdayLabel(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00');
  const today = new Date(todayStr() + 'T00:00:00');
  const diffDays = Math.round((d.getTime() - today.getTime()) / DAY);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  return d.toLocaleDateString(undefined, { weekday: 'short' });
}

/** Shows you're watching with a next episode airing in the next 7 days — a quick glance, no permission needed. */
function AiringThisWeek({ items }: { items: AiringItem[] }) {
  if (!items.length) return null;
  return (
    <>
      <h2 className="section">Airing this week</h2>
      <div className="airing-strip">
        {items.map((a) => (
          <div key={a.show.id} className="airing-card" role="link" onClick={() => go(`/show/${a.show.id}`)}>
            <Poster path={a.show.posterPath} title={a.show.name} size="w92" />
            <div className="muted small">{weekdayLabel(a.airDate)}</div>
            <div className="small">{fmtEp(a.ep.season, a.ep.episode)}</div>
          </div>
        ))}
      </div>
    </>
  );
}

interface ForgottenItem {
  kind: 'tv' | 'movie';
  id: number;
  title: string;
  posterPath: string | null;
  addedAt: number;
}

function agoLabel(at: number): string {
  const days = Math.floor((Date.now() - at) / DAY);
  const months = Math.floor(days / 30);
  return months < 12 ? `${months}mo ago` : `${Math.floor(months / 12)}y ago`;
}

/** Plan-to-watch shows and watchlist movies that have sat untouched for 60+ days, oldest first. */
function Forgotten({ items }: { items: ForgottenItem[] }) {
  if (!items.length) return null;
  return (
    <>
      <h2 className="section">Haven't gotten to these</h2>
      <div className="airing-strip">
        {items.map((i) => (
          <div key={`${i.kind}${i.id}`} className="airing-card" role="link" onClick={() => go(`/${i.kind === 'tv' ? 'show' : 'movie'}/${i.id}`)}>
            <Poster path={i.posterPath} title={i.title} size="w92" />
            <div className="muted small">{agoLabel(i.addedAt)}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function Section({ id, title, items }: { id: string; title?: string; items: Item[] }) {
  // Cards keep their place while you mark episodes (instead of jumping to the top as "most recent").
  // Finished shows still drop out; the order is refreshed next time you open Up Next.
  const stable = useStableList(items, (i) => String(i.show.id), id);
  if (!stable.length) return null;
  return (
    <>
      {title && <h2 className="section">{title}</h2>}
      <div className="list">
        {stable.map((i) => (
          <UpNextCard key={i.show.id} {...i} />
        ))}
      </div>
    </>
  );
}

export function UpNextPage() {
  const shows = useStore((s) => s.shows);
  const movies = useStore((s) => s.movies);
  const watched = useStore((s) => s.watched);
  const [view, setViewState] = useState<View>(() => {
    const saved = sessionStorage.getItem('upnextView') as View | null;
    return saved && VIEWS.includes(saved) ? saved : 'next';
  });
  const setView = (v: View) => {
    sessionStorage.setItem('upnextView', v);
    setViewState(v);
  };
  const pickPool = useMemo(() => buildPickPool(shows, movies, watched), [shows, movies, watched]);
  const pickGenres = useMemo(() => [...new Set(pickPool.flatMap((i) => i.genres ?? []))].sort(), [pickPool]);

  const airingThisWeek = useMemo(() => {
    const today = todayStr();
    const end = todayStr(new Date(Date.now() + 6 * DAY));
    const items: AiringItem[] = [];
    for (const show of Object.values(shows)) {
      if (show.status !== 'watching') continue;
      const next = show.nextToAir;
      if (next?.airDate && next.airDate >= today && next.airDate <= end) {
        items.push({ show, airDate: next.airDate, ep: { season: next.season, episode: next.episode } });
      }
    }
    items.sort((a, b) => a.airDate.localeCompare(b.airDate));
    return items;
  }, [shows]);

  const forgotten = useMemo(() => {
    const cutoff = Date.now() - 60 * DAY;
    const items: ForgottenItem[] = [];
    for (const s of Object.values(shows)) {
      if (s.status === 'plan' && s.addedAt < cutoff) items.push({ kind: 'tv', id: s.id, title: s.name, posterPath: s.posterPath, addedAt: s.addedAt });
    }
    for (const m of Object.values(movies)) {
      if (m.status === 'watchlist' && m.addedAt < cutoff) items.push({ kind: 'movie', id: m.id, title: m.title, posterPath: m.posterPath, addedAt: m.addedAt });
    }
    items.sort((a, b) => a.addedAt - b.addedAt);
    return items.slice(0, 15);
  }, [shows, movies]);

  const { binge, started, notStarted } = useMemo(() => {
    const items: Item[] = [];
    for (const show of Object.values(shows)) {
      if (show.status !== 'watching') continue;
      const w = watched[show.id] ?? {};
      const next = nextUp(show, w);
      if (next) {
        items.push({ show, next, remaining: progress(show, w).remaining, last: lastWatchedAt(w), binge: bingeSeason(show, w) });
      }
    }
    items.sort((a, b) => b.last - a.last || b.show.addedAt - a.show.addedAt);
    return {
      binge: items.filter((i) => i.binge),
      started: items.filter((i) => !i.binge && i.last > 0),
      notStarted: items.filter((i) => i.last === 0),
    };
  }, [shows, watched]);

  const total = binge.length + started.length + notStarted.length;

  return (
    <>
      <PageHeader title="Up Next">
        {view === 'next' && <RandomPickButton items={pickPool} what="shows & movies" genres={pickGenres} />}
        {view === 'next' && <RefreshButton />}
        {view !== 'next' && <CalendarExportButton />}
        <button className="icon-btn" onClick={() => go('/history')} aria-label="Watch history" title="Watch history">
          <Icon name="clock" size={21} />
        </button>
      </PageHeader>
      <Tabs
        value={view}
        onChange={setView}
        tabs={[
          { id: 'next', label: 'Next' },
          { id: 'upcoming', label: 'Upcoming' },
          { id: 'calendar', label: 'Calendar' },
        ]}
      />
      {view === 'next' && (
        <>
          <PullToRefresh onRefresh={checkForEpisodes} />
          <BackupBanner />
          <AiringThisWeek items={airingThisWeek} />
          <Forgotten items={forgotten} />
          {total === 0 ? (
            <Empty title={Object.keys(shows).length ? "You're all caught up" : 'Nothing here yet'}>
              <p>{Object.keys(shows).length ? 'New episodes of your shows will show up here.' : 'Search for a show to start tracking it.'}</p>
              <button className="btn primary" onClick={() => go('/search')}>
                <Icon name="search" size={18} /> Find a show
              </button>
            </Empty>
          ) : (
            <>
              <Section id="binge" title="Ready to binge" items={binge} />
              <Section id="started" title={binge.length ? 'Continue watching' : undefined} items={started} />
              <Section id="notStarted" title="Not started yet" items={notStarted} />
            </>
          )}
        </>
      )}
      {view === 'upcoming' && <UpcomingList />}
      {view === 'calendar' && <CalendarView />}
    </>
  );
}

/** Pull to refresh / refresh button: ask TMDB about every show you're watching right now. */
async function checkForEpisodes() {
  const before = countNextUp();
  try {
    await refreshLibrary({ force: true });
    const added = countNextUp() - before;
    toast(added > 0 ? `${plural(added, 'new episode')} found` : 'Up to date');
  } catch (e) {
    toast(`Couldn't check: ${errMsg(e)}`);
  }
}

function countNextUp() {
  const { shows, watched } = useStore.getState();
  let n = 0;
  for (const s of Object.values(shows)) if (s.status === 'watching') n += progress(s, watched[s.id]).remaining;
  return n;
}

/** On computers (no pull gesture): a refresh button in the header. */
function RefreshButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="icon-btn desktop-only"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await checkForEpisodes();
        setBusy(false);
      }}
      aria-label="Check for new episodes"
      title="Check for new episodes"
    >
      <Icon name="refresh" size={20} className={busy ? 'spin' : ''} />
    </button>
  );
}
