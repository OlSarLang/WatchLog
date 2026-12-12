import { useEffect, useMemo, useState } from 'react';
import { ratingKey, useStore } from '../store';
import { loadMcu, type McuItem } from '../lib/mcu';
import { progress, showTone } from '../lib/episodes';
import type { ShowStatus } from '../types';
import { errMsg, fmtDate, todayStr } from '../lib/util';
import { Empty, Icon, PageHeader, Poster, ProgressBar, Spinner, Tabs } from '../components/ui';
import { RatingBadge } from '../components/rating';
import { QuickWatchButton } from '../components/QuickWatch';
import { useStableList } from '../lib/stableList';
import { TileSizeButton } from '../components/TileSizeButton';

type Tab = 'released' | 'upcoming';
type Kind = 'all' | 'movie' | 'tv';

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

/** `from` is the tab it was opened from ("tv" = Shows, "movie" = Movies); it sets the starting filter. */
export function McuPage({ from }: { from?: 'tv' | 'movie' }) {
  const [data, setData] = useState<{ items: McuItem[]; at: number } | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useSession<Tab>('mcuTab', 'released', ['released', 'upcoming']);
  const [kind, setKind] = useSession<Kind>(`mcuKind:${from ?? 'all'}`, from ?? 'all', ['all', 'movie', 'tv']);
  const shows = useStore((s) => s.shows);
  const movies = useStore((s) => s.movies);
  const watched = useStore((s) => s.watched);
  const ratings = useStore((s) => s.ratings);

  useEffect(() => {
    let alive = true;
    loadMcu().then(
      (d) => alive && setData(d),
      (e) => alive && setError(errMsg(e)),
    );
    return () => {
      alive = false;
    };
  }, []);

  const today = todayStr();

  const view = useMemo(() => {
    if (!data) return null;
    const items = data.items
      .filter((i) => kind === 'all' || i.kind === kind)
      .map((i) => {
        let seen = false;
        let inList = false;
        let prog: { seen: number; aired: number; remaining: number } | null = null;
        let status: ShowStatus | undefined;
        if (i.kind === 'movie') {
          const m = movies[i.id];
          inList = !!m;
          seen = m?.status === 'watched';
        } else {
          const s = shows[i.id];
          inList = !!s;
          if (s) {
            const p = progress(s, watched[s.id]);
            prog = p;
            status = s.status;
            seen = s.status === 'finished' || (p.aired > 0 && p.remaining === 0);
          }
        }
        return { ...i, seen, inList, prog, status, released: !!i.date && i.date <= today };
      });
    const released = items.filter((i) => i.released).sort((a, b) => a.date!.localeCompare(b.date!));
    const upcoming = items
      .filter((i) => !i.released)
      .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.title.localeCompare(b.title));
    return { released, upcoming, seenCount: released.filter((i) => i.seen).length };
  }, [data, kind, movies, shows, watched, today]);

  const list = useStableList(view ? (tab === 'released' ? view.released : view.upcoming) : [], (i) => `${i.kind}${i.id}`, `${tab}|${kind}`);

  return (
    <div className="mcu-theme">
      <PageHeader title="Marvel (MCU)" showBack />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'released', label: 'Released', count: view?.released.length },
          { id: 'upcoming', label: 'Upcoming', count: view?.upcoming.length },
        ]}
      />
      <div className="chips">
        {(
          [
            ['all', 'All'],
            ['movie', 'Movies'],
            ['tv', 'Shows'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} className={`chip${kind === id ? ' active' : ''}`} onClick={() => setKind(id)}>
            {label}
          </button>
        ))}
        <span className="chips-end">
          <TileSizeButton />
        </span>
      </div>

      {error && !data ? (
        <Empty title="Couldn't load the MCU list" icon="shield">
          <p>{error}</p>
        </Empty>
      ) : !view ? (
        <Spinner />
      ) : (
        <>
          {tab === 'released' && view.released.length > 0 && (
            <div className="mcu-progress">
              <div className="row between">
                <span>
                  You've seen <b>{view.seenCount}</b> of {view.released.length}
                </span>
                <span className="muted small">{Math.round((view.seenCount / view.released.length) * 100)}%</span>
              </div>
              <ProgressBar value={view.seenCount} max={view.released.length} />
            </div>
          )}
          {list.length === 0 ? (
            <Empty title={tab === 'released' ? 'Nothing here' : 'Nothing announced'} />
          ) : (
            <div className="grid">
              {list.map((i) => (
                <a className={`tile${i.seen ? ' seen' : ''}`} key={`${i.kind}${i.id}`} href={`#/${i.kind === 'tv' ? 'show' : 'movie'}/${i.id}`}>
                  <Poster
                    path={i.poster}
                    title={i.title}
                    badge={
                      <>
                        <RatingBadge rating={ratings[ratingKey(i.kind === 'tv' ? 'show' : 'movie', i.id)]} />
                        {i.inList && !i.seen && (
                          <span className="seen-badge list" aria-label="In your list">
                            <Icon name="bookmark" size={14} />
                          </span>
                        )}
                        {i.released && <QuickWatchButton kind={i.kind} id={i.id} title={i.title} />}
                      </>
                    }
                  />
                  {i.prog && <ProgressBar value={i.prog.seen} max={i.prog.aired} tone={i.status && showTone(i.status, i.prog)} />}
                  <div className="tile-title">{i.title}</div>
                  <div className="muted small">
                    <span className={`badge ${i.kind === 'tv' ? 'tv' : 'movie'}`}>{i.kind === 'tv' ? 'TV' : 'Movie'}</span>{' '}
                    {i.prog ? `${i.prog.seen}/${i.prog.aired} episodes` : tab === 'released' ? i.date!.slice(0, 4) : i.date ? fmtDate(i.date) : 'TBA'}
                  </div>
                </a>
              ))}
            </div>
          )}
          <p className="faint small center spaced">MCU list based on TMDB's "Marvel Cinematic Universe" keyword.</p>
        </>
      )}
    </div>
  );
}
