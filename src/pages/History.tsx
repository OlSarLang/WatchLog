import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { fmtEp } from '../lib/episodes';
import { DAY, plural, todayStr } from '../lib/util';
import { Empty, PageHeader, Poster, Tabs } from '../components/ui';

type Kind = 'all' | 'tv' | 'movie';
type Mode = 'watched' | 'added';

interface Entry {
  key: string;
  at: number;
  kind: 'tv' | 'movie';
  id: number;
  title: string;
  poster: string | null;
  /** Episodes watched in one sitting, in order */
  eps?: { season: number; episode: number }[];
}

const PAGE = 60; // days shown at a time

function dayLabel(day: string) {
  const today = todayStr();
  const yesterday = todayStr(new Date(Date.now() - DAY));
  if (day === today) return 'Today';
  if (day === yesterday) return 'Yesterday';
  const d = new Date(`${day}T12:00`);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** "S01E03" or "S01E03–E06", or "S01E09 – S02E02" across seasons. */
function epRange(eps: { season: number; episode: number }[]) {
  const a = eps[0];
  const b = eps[eps.length - 1];
  if (eps.length === 1) return fmtEp(a.season, a.episode);
  if (a.season === b.season) return `${fmtEp(a.season, a.episode)}–E${String(b.episode).padStart(2, '0')}`;
  return `${fmtEp(a.season, a.episode)} – ${fmtEp(b.season, b.episode)}`;
}

/** Everything you've watched or added, newest first, grouped by day. Episodes of one show on one day are shown together. */
export function HistoryPage() {
  const shows = useStore((s) => s.shows);
  const movies = useStore((s) => s.movies);
  const watched = useStore((s) => s.watched);
  const [mode, setMode] = useState<Mode>(() => (sessionStorage.getItem('historyMode') as Mode) || 'watched');
  const [kind, setKind] = useState<Kind>(() => (sessionStorage.getItem('historyKind') as Kind) || 'all');
  const [pages, setPages] = useState(1);

  const { days, undated } = useMemo(() => {
    // Imports without a watch date are stored as timestamp 1: listed separately at the end.
    const byDay = new Map<string, Entry[]>();
    let undated = 0;
    const add = (e: Entry) => {
      const day = todayStr(new Date(e.at));
      byDay.set(day, [...(byDay.get(day) ?? []), e]);
    };
    if (mode === 'watched') {
      if (kind !== 'movie') {
        for (const [sid, eps] of Object.entries(watched)) {
          const show = shows[+sid];
          if (!show) continue;
          // Group this show's episodes per day.
          const perDay = new Map<string, { at: number; season: number; episode: number }[]>();
          for (const [k, at] of Object.entries(eps)) {
            if (at <= 1) {
              undated++;
              continue;
            }
            const [season, episode] = k.split(':').map(Number);
            const day = todayStr(new Date(at));
            perDay.set(day, [...(perDay.get(day) ?? []), { at, season, episode }]);
          }
          for (const [day, list] of perDay) {
            list.sort((a, b) => a.season - b.season || a.episode - b.episode);
            add({
              key: `s${sid}-${day}`,
              at: Math.max(...list.map((x) => x.at)),
              kind: 'tv',
              id: show.id,
              title: show.name,
              poster: show.posterPath,
              eps: list,
            });
          }
        }
      }
      if (kind !== 'tv') {
        for (const m of Object.values(movies)) {
          if (m.status !== 'watched') continue;
          if (!m.watchedAt || m.watchedAt <= 1) {
            undated++;
            continue;
          }
          add({ key: `m${m.id}`, at: m.watchedAt, kind: 'movie', id: m.id, title: m.title, poster: m.posterPath });
        }
      }
    } else {
      // "Added": every tracked show/movie, regardless of status, by when it joined your library.
      if (kind !== 'movie') {
        for (const show of Object.values(shows)) {
          if (!show.addedAt || show.addedAt <= 1) {
            undated++;
            continue;
          }
          add({ key: `sa${show.id}`, at: show.addedAt, kind: 'tv', id: show.id, title: show.name, poster: show.posterPath });
        }
      }
      if (kind !== 'tv') {
        for (const m of Object.values(movies)) {
          if (!m.addedAt || m.addedAt <= 1) {
            undated++;
            continue;
          }
          add({ key: `ma${m.id}`, at: m.addedAt, kind: 'movie', id: m.id, title: m.title, poster: m.posterPath });
        }
      }
    }
    const days = [...byDay.entries()].sort((a, b) => b[0].localeCompare(a[0]));
    for (const [, list] of days) list.sort((a, b) => b.at - a.at);
    return { days, undated };
  }, [shows, movies, watched, kind, mode]);

  const shown = days.slice(0, pages * PAGE);

  return (
    <>
      <PageHeader title="History" showBack />
      <Tabs
        value={mode}
        onChange={(v) => {
          sessionStorage.setItem('historyMode', v);
          setMode(v);
          setPages(1);
        }}
        tabs={[
          { id: 'watched', label: 'Watched' },
          { id: 'added', label: 'Added' },
        ]}
      />
      <div className="chips">
        {(
          [
            ['all', 'All'],
            ['tv', 'Episodes'],
            ['movie', 'Movies'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            className={`chip${kind === k ? ' active' : ''}`}
            onClick={() => {
              sessionStorage.setItem('historyKind', k);
              setKind(k);
              setPages(1);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {!days.length ? (
        <Empty title="Nothing yet" icon="clock">
          <p>{mode === 'watched' ? 'Episodes and movies you mark as watched show up here, by day.' : 'Shows and movies you add show up here, by day.'}</p>
        </Empty>
      ) : (
        <>
          {shown.map(([day, entries]) => (
            <section key={day}>
              <h2 className="section">{dayLabel(day)}</h2>
              <div className="list">
                {entries.map((e) => (
                  <a key={e.key} className="card compact" href={`#/${e.kind === 'tv' ? 'show' : 'movie'}/${e.id}`}>
                    <Poster path={e.poster} title={e.title} size="w92" />
                    <div className="card-body">
                      <div className="card-title">{e.title}</div>
                      <div className="muted small">
                        {e.eps ? (
                          <>
                            <span className="ep-code inline">{epRange(e.eps)}</span>
                            {e.eps.length > 1 && ` · ${plural(e.eps.length, 'episode')}`}
                          </>
                        ) : mode === 'added' ? (
                          e.kind === 'tv' ? 'Show' : 'Movie'
                        ) : (
                          'Movie'
                        )}
                        {' · '}
                        {new Date(e.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </a>
                ))}
              </div>
            </section>
          ))}
          {days.length > shown.length && (
            <button className="btn block spaced" onClick={() => setPages((p) => p + 1)}>
              Show older
            </button>
          )}
          {undated > 0 && days.length <= shown.length && (
            <p className="faint small center spaced">
              Plus {plural(undated, 'item')} from imports with no watch date.
            </p>
          )}
        </>
      )}
    </>
  );
}
