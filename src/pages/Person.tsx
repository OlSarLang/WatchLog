import { useEffect, useMemo, useState } from 'react';
import { ratingKey, useStore } from '../store';
import { getPerson, img, type Person } from '../lib/tmdb';
import { progress } from '../lib/episodes';
import { errMsg, fmtDate, todayStr } from '../lib/util';
import { Empty, Icon, PageHeader, Poster, ProgressBar, Spinner } from '../components/ui';
import { RatingBadge } from '../components/rating';
import { QuickWatchButton } from '../components/QuickWatch';
import { initials } from '../components/CastRow';
import { useStableList } from '../lib/stableList';
import { TileSizeButton } from '../components/TileSizeButton';
import { toast } from '../lib/toast';

type Kind = 'all' | 'movie' | 'tv';
type Order = 'popular' | 'newest';

const cache = new Map<number, Person>();

export function PersonPage({ id }: { id: number }) {
  const [person, setPerson] = useState<Person | null>(() => cache.get(id) ?? null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [order, setOrder] = useState<Order>('popular');
  const [bioOpen, setBioOpen] = useState(false);
  const shows = useStore((s) => s.shows);
  const movies = useStore((s) => s.movies);
  const watched = useStore((s) => s.watched);
  const ratings = useStore((s) => s.ratings);
  const followed = useStore((s) => s.people[id]);

  useEffect(() => {
    if (cache.has(id)) return;
    let alive = true;
    getPerson(id).then(
      (p) => {
        cache.set(id, p);
        if (alive) setPerson(p);
      },
      (e) => alive && setError(errMsg(e)),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  const today = todayStr();
  const view = useMemo(() => {
    if (!person) return null;
    const items = person.credits.map((c) => {
      let seen = false;
      let prog: { seen: number; aired: number } | null = null;
      if (c.kind === 'movie') seen = movies[c.id]?.status === 'watched';
      else {
        const s = shows[c.id];
        if (s) {
          const p = progress(s, watched[s.id]);
          prog = p;
          seen = s.status === 'finished' || (p.aired > 0 && p.remaining === 0);
        }
      }
      // Shows you've watched some of count as seen for the "You've seen" total.
      const started = seen || (!!prog && prog.seen > 0);
      return { ...c, seen, started, prog, released: !!c.date && c.date <= today };
    });
    const shown = items
      .filter((i) => kind === 'all' || i.kind === kind)
      .sort((a, b) =>
        order === 'newest'
          ? (b.date ?? '9999').localeCompare(a.date ?? '9999')
          : // Popular, but put the ones you've seen first so "what do I know them from" is answered at a glance.
            Number(b.started) - Number(a.started) || b.votes - a.votes,
      );
    return { shown, seenCount: items.filter((i) => i.started).length, total: items.filter((i) => i.released).length };
  }, [person, kind, order, shows, movies, watched, today]);

  // Marking titles doesn't reorder the list while you're here ("seen first" applies next visit).
  const shown = useStableList(view?.shown ?? [], (c) => `${c.kind}${c.id}`, `${kind}|${order}`);

  if (!person) {
    return (
      <>
        <PageHeader title="" showBack search={false} />
        {error ? <p className="error center">{error}</p> : <Spinner />}
      </>
    );
  }

  const life = [
    person.knownFor,
    person.birthday && `Born ${fmtDate(person.birthday)}`,
    person.deathday && `Died ${fmtDate(person.deathday)}`,
  ].filter(Boolean);

  return (
    <>
      <PageHeader title="" showBack />
      <div className="person-head">
        <div className="person-photo">
          {person.profilePath ? <img src={img(person.profilePath, 'w342')} alt="" /> : <span>{initials(person.name)}</span>}
        </div>
        <div className="grow">
          <h1>{person.name}</h1>
          <div className="muted small">{life.join(' · ')}</div>
          {view && view.seenCount > 0 && (
            <div className="person-seen">
              You've seen <b>{view.seenCount}</b> of their titles
            </div>
          )}
          <button
            className={`btn small follow-btn${followed ? ' active' : ''}`}
            onClick={() => {
              if (followed) {
                useStore.getState().unfollowPerson(id);
                toast(`Unfollowed ${person!.name}`);
              } else {
                useStore.getState().followPerson(
                  { id: person!.id, name: person!.name, profilePath: person!.profilePath },
                  person!.credits.map((c) => `${c.kind}:${c.id}`),
                );
                toast(`Following ${person!.name} — you'll be notified about new projects`);
              }
            }}
          >
            <Icon name="user" size={16} /> {followed ? 'Following' : 'Follow'}
          </button>
        </div>
      </div>
      {person.biography && (
        <p className={`overview${bioOpen ? '' : ' clamp'}`} onClick={() => setBioOpen((x) => !x)}>
          {person.biography}
        </p>
      )}

      <div className="row between spaced-top">
        <div className="chips no-margin">
          {(
            [
              ['all', 'All'],
              ['movie', 'Movies'],
              ['tv', 'Shows'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} className={`chip${kind === k ? ' active' : ''}`} onClick={() => setKind(k)}>
              {label}
            </button>
          ))}
        </div>
        <span className="row tight-row">
          <span className="select-wrap lib-sort">
            <select value={order} onChange={(e) => setOrder(e.target.value as Order)} aria-label="Sort">
              <option value="popular">Best known</option>
              <option value="newest">Newest</option>
            </select>
          </span>
          <TileSizeButton />
        </span>
      </div>

      {!shown.length ? (
        <Empty title="Nothing here" />
      ) : (
        <div className="grid">
          {shown.map((c) => (
            <a className={`tile${c.seen ? ' seen' : ''}`} key={`${c.kind}${c.id}`} href={`#/${c.kind === 'tv' ? 'show' : 'movie'}/${c.id}`}>
              <Poster
                path={c.poster}
                title={c.title}
                badge={
                  <>
                    <RatingBadge rating={ratings[ratingKey(c.kind === 'tv' ? 'show' : 'movie', c.id)]} />
                    {c.released && <QuickWatchButton kind={c.kind} id={c.id} title={c.title} />}
                  </>
                }
              />
              {c.prog && !c.seen && <ProgressBar value={c.prog.seen} max={c.prog.aired} />}
              <div className="tile-title">{c.title}</div>
              <div className="muted small ellipsis">
                <span className={`badge ${c.kind}`}>{c.kind === 'tv' ? 'TV' : 'Movie'}</span> {c.date?.slice(0, 4) ?? 'TBA'}
                {c.role ? ` · ${c.role}` : ''}
              </div>
            </a>
          ))}
        </div>
      )}
    </>
  );
}
