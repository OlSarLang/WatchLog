import { useMemo } from 'react';
import { useStore } from '../store';
import type { Ep, SeasonSummary, TrackedShow } from '../types';
import { bingeSeason, fmtEp, lastWatchedAt, minutesFor, nextUp, progress } from '../lib/episodes';
import { useSeason } from '../lib/seasonCache';
import { go } from '../lib/router';
import { toast } from '../lib/toast';
import { fmtDuration, haptic, plural, todayStr } from '../lib/util';
import { Empty, Icon, PageHeader, Poster } from '../components/ui';
import { PirateButton } from '../components/PirateButton';
import { pirateQuery } from '../lib/pirate';
import { BackupBanner } from '../components/Backup';
import { SwipeToCheck } from '../components/SwipeToCheck';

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

function UpNextCard({ show, next, remaining, binge }: Item) {
  const { episodes } = useSeason(show.id, next.season);
  const ep = episodes?.find((e) => e.episode_number === next.episode);
  const last = show.lastAired;
  const isNew = !!last && last.airDate === todayStr() && last.season === next.season && last.episode === next.episode;
  return (
    <SwipeToCheck onSwipe={() => markNext(show, next)}>
      <div className={`card${binge ? ' binge' : ''}`} role="link" onClick={() => go(`/show/${show.id}`)}>
        <Poster path={show.posterPath} title={show.name} size="w185" />
        <div className="card-body">
          <div className="card-title">{show.name}</div>
          {binge && (
            <div className="binge-tag">
              {binge.name && !/^Season \d+$/.test(binge.name) ? binge.name : `Season ${binge.season}`} · all{' '}
              {plural(binge.episodeCount, 'episode')} out
            </div>
          )}
          <div className="ep-code">
            {fmtEp(next.season, next.episode)}
            {isNew && <span className="new-tag">New today</span>}
          </div>
          <div className="ep-name">{ep?.name || ' '}</div>
          <div className="muted small">
            {plural(remaining, 'episode')} left · about {fmtDuration(minutesFor(show, remaining))}
          </div>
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

function Section({ title, items }: { title?: string; items: Item[] }) {
  if (!items.length) return null;
  return (
    <>
      {title && <h2 className="section">{title}</h2>}
      <div className="list">
        {items.map((i) => (
          <UpNextCard key={i.show.id} {...i} />
        ))}
      </div>
    </>
  );
}

export function UpNextPage() {
  const shows = useStore((s) => s.shows);
  const watched = useStore((s) => s.watched);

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
      <PageHeader title="Up Next" />
      <BackupBanner />
      {total === 0 ? (
        <Empty title={Object.keys(shows).length ? "You're all caught up" : 'Nothing here yet'}>
          <p>{Object.keys(shows).length ? 'New episodes of your shows will show up here.' : 'Search for a show to start tracking it.'}</p>
          <button className="btn primary" onClick={() => go('/search')}>
            <Icon name="search" size={18} /> Find a show
          </button>
        </Empty>
      ) : (
        <>
          <Section title="Ready to binge" items={binge} />
          <Section title={binge.length ? 'Continue watching' : undefined} items={started} />
          <Section title="Not started yet" items={notStarted} />
        </>
      )}
    </>
  );
}
