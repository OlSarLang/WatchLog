import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { loadDiscover, type DiscoverItem } from '../lib/discover';
import { getMovie, getShow, toTrackedMovie, toTrackedShow } from '../lib/tmdb';
import { getMyServices } from '../lib/services';
import { getRegion } from '../lib/watch';
import { go } from '../lib/router';
import { toast } from '../lib/toast';
import { errMsg, haptic } from '../lib/util';
import { Empty, Icon, PageHeader, Poster, Spinner, Tabs } from '../components/ui';

type Kind = 'movie' | 'tv';

function useSession<T extends string>(key: string, initial: T, allowed: readonly T[]) {
  const [v, setV] = useState<T>(() => {
    const s = sessionStorage.getItem(key) as T | null;
    return s && allowed.includes(s) ? s : initial;
  });
  return [
    v,
    (nv: T) => {
      sessionStorage.setItem(key, nv);
      setV(nv);
    },
  ] as const;
}

/** `from` is the tab it was opened from ("tv" = Shows, "movie" = Movies); it sets the starting kind. */
export function DiscoverPage({ from }: { from?: 'tv' | 'movie' }) {
  const [kind, setKind] = useSession<Kind>('discoverKind', from ?? 'movie', ['movie', 'tv']);
  const [data, setData] = useState<{ items: DiscoverItem[]; at: number } | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState<Set<number>>(new Set());
  const shows = useStore((s) => s.shows);
  const movies = useStore((s) => s.movies);
  const mine = getMyServices();
  const region = getRegion();

  useEffect(() => {
    if (!mine.length) return;
    let alive = true;
    setData(null);
    setError('');
    loadDiscover(kind, region, mine).then(
      (d) => alive && setData(d),
      (e) => alive && setError(errMsg(e)),
    );
    return () => {
      alive = false;
    };
    // mine is re-read fresh each render; join() keeps the effect from refiring on an equal-but-new array
  }, [kind, region, mine.join(',')]);

  const isTracked = (i: DiscoverItem) => (i.kind === 'tv' ? !!shows[i.id] : !!movies[i.id]);

  const add = async (i: DiscoverItem) => {
    setAdding((s) => new Set(s).add(i.id));
    try {
      if (i.kind === 'tv') {
        const d = await getShow(i.id);
        useStore.getState().saveShows([toTrackedShow(d, 'plan')]);
        toast(`Added ${d.name} to Plan to watch`);
      } else {
        const d = await getMovie(i.id);
        useStore.getState().saveMovie(toTrackedMovie(d, 'watchlist'));
        toast(`Added ${d.title} to your watchlist`);
      }
      haptic();
    } catch (e) {
      toast(`Couldn't add: ${errMsg(e)}`);
    } finally {
      setAdding((s) => {
        const n = new Set(s);
        n.delete(i.id);
        return n;
      });
    }
  };

  return (
    <>
      <PageHeader title="What's new on your services" showBack />
      <Tabs
        value={kind}
        onChange={setKind}
        tabs={[
          { id: 'movie', label: 'Movies' },
          { id: 'tv', label: 'Shows' },
        ]}
      />
      {!mine.length ? (
        <Empty title="Pick your streaming services first">
          <p>Choose what you're subscribed to so this can show what's popular on them.</p>
          <button className="btn primary" onClick={() => go('/profile')}>
            Open Profile
          </button>
        </Empty>
      ) : error && !data ? (
        <Empty title="Couldn't load this">
          <p>{error}</p>
        </Empty>
      ) : !data ? (
        <Spinner />
      ) : data.items.length === 0 ? (
        <Empty title="Nothing found" />
      ) : (
        <div className="grid">
          {data.items.map((i) => {
            const tracked = isTracked(i);
            const busy = adding.has(i.id);
            return (
              <a key={`${i.kind}${i.id}`} className="tile" href={`#/${i.kind === 'tv' ? 'show' : 'movie'}/${i.id}`}>
                <Poster
                  path={i.poster}
                  title={i.title}
                  badge={
                    tracked ? (
                      <span className="quick-watch on" aria-label="Already added">
                        <Icon name="check" size={18} />
                      </span>
                    ) : (
                      <button
                        className="quick-watch"
                        disabled={busy}
                        aria-label={`Add ${i.title}`}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          add(i);
                        }}
                      >
                        <Icon name="plus" size={18} />
                      </button>
                    )
                  }
                />
                <div className="tile-title">{i.title}</div>
                <div className="muted small">{i.date?.slice(0, 4) || ''}</div>
              </a>
            );
          })}
        </div>
      )}
      <p className="faint small center spaced">Popular titles on TMDB, filtered to your chosen streaming services.</p>
    </>
  );
}
