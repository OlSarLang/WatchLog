import { useEffect, useMemo, useState } from 'react';
import { ratingKey, useStore } from '../store';
import { getCollection, type TmdbCollection } from '../lib/tmdb';
import { todayStr } from '../lib/util';
import { RatingBadge } from './rating';
import { QuickWatchButton } from './QuickWatch';
import { Poster, ProgressBar } from './ui';

const cache = new Map<number, TmdbCollection>();

/**
 * "Harry Potter Collection · You've seen 3 of 8": every movie in the series, in release order,
 * with the quick ✓ so the missing ones can be ticked off or opened.
 */
export function CollectionRow({ collectionId, currentId }: { collectionId: number; currentId: number }) {
  const [col, setCol] = useState<TmdbCollection | null>(() => cache.get(collectionId) ?? null);
  const movies = useStore((s) => s.movies);
  const ratings = useStore((s) => s.ratings);

  useEffect(() => {
    if (cache.has(collectionId)) return;
    let alive = true;
    getCollection(collectionId).then(
      (c) => {
        cache.set(collectionId, c);
        if (alive) setCol(c);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [collectionId]);

  const today = todayStr();
  const parts = useMemo(
    () =>
      (col?.parts ?? [])
        .map((p) => ({ ...p, seen: movies[p.id]?.status === 'watched', released: !!p.release_date && p.release_date <= today }))
        // Release order; announced ones without a date last.
        .sort((a, b) => (a.release_date || '9999').localeCompare(b.release_date || '9999')),
    [col, movies, today],
  );
  if (parts.length < 2) return null;
  const released = parts.filter((p) => p.released);
  const seen = released.filter((p) => p.seen).length;

  return (
    <>
      <h2 className="section">{col!.name}</h2>
      <div className="collection-progress">
        <span>
          You've seen <b>{seen}</b> of {released.length}
        </span>
        <ProgressBar value={seen} max={released.length} tone={seen === released.length && seen > 0 ? 'done' : undefined} />
      </div>
      <div className="collection-row">
        {parts.map((p) => (
          <a key={p.id} className={`tile${p.id === currentId ? ' current' : ''}${p.seen ? ' seen' : ''}`} href={`#/movie/${p.id}`}>
            <Poster
              path={p.poster_path}
              title={p.title}
              size="w185"
              badge={
                <>
                  <RatingBadge rating={ratings[ratingKey('movie', p.id)]} />
                  {p.released && <QuickWatchButton kind="movie" id={p.id} title={p.title} />}
                </>
              }
            />
            <div className="tile-title">{p.title}</div>
            <div className="muted small">{p.release_date?.slice(0, 4) || 'TBA'}</div>
          </a>
        ))}
      </div>
    </>
  );
}
