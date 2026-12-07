import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { pickData, ratingKey, useStore } from '../store';
import { getCollection, getMovie, toTrackedMovie, type TmdbCollection } from '../lib/tmdb';
import { toast } from '../lib/toast';
import { errMsg, haptic, plural } from '../lib/util';
import { todayStr } from '../lib/util';
import { RatingBadge } from './rating';
import { QuickWatchButton } from './QuickWatch';
import { Icon, Poster, ProgressBar } from './ui';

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
      <AddAllToList name={col!.name} movieIds={parts.map((p) => p.id)} />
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

/**
 * "Add all to a list": put every movie of the series in one of your lists (or a new one, named
 * after the series). Movies not in your library yet go on your watchlist first. Undo puts it all back.
 */
function AddAllToList({ name, movieIds }: { name: string; movieIds: number[] }) {
  const lists = useStore((s) => s.lists);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState(() => name.replace(/s+Collection$/i, ''));
  const sorted = Object.values(lists).sort((a, b) => a.name.localeCompare(b.name));
  const keys = movieIds.map((id) => ratingKey('movie', id));

  const addTo = async (listId: string, listName: string) => {
    setBusy(true);
    const before = pickData(useStore.getState());
    try {
      const st = useStore.getState();
      const missing = movieIds.filter((id) => !st.movies[id]);
      const details = await Promise.all(missing.map((id) => getMovie(id)));
      st.saveMovies(details.map((d) => toTrackedMovie(d, 'watchlist')));
      for (const k of keys) useStore.getState().setInList(listId, k, true);
      haptic();
      toast(
        `Added ${plural(movieIds.length, 'movie')} to ${listName}${missing.length ? ` (${missing.length} new on your watchlist)` : ''}`,
        { label: 'Undo', run: () => useStore.getState().replaceAll(before) },
        6000,
      );
      setOpen(false);
    } catch (e) {
      useStore.getState().replaceAll(before);
      toast(`Couldn't add them: ${errMsg(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const create = (e: FormEvent) => {
    e.preventDefault();
    const n = newName.trim();
    if (!n) return;
    const existing = sorted.find((l) => l.name.toLowerCase() === n.toLowerCase());
    addTo(existing?.id ?? useStore.getState().createList(n), existing?.name ?? n);
  };

  return (
    <div className="add-all">
      <button className="btn small" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
        <Icon name="list" size={16} /> Add all to a list
      </button>
      {open && (
        <div className="panel list-panel">
          {sorted.map((l) => {
            const inIt = keys.filter((k) => l.items.includes(k)).length;
            const all = inIt === keys.length;
            return (
              <div key={l.id} className="list-row">
                <span className="grow">{l.name}</span>
                <span className="faint small">{all ? 'All in' : inIt ? `${inIt} of ${keys.length} in` : ''}</span>
                <button className="btn small" disabled={busy || all} onClick={() => addTo(l.id, l.name)}>
                  {all ? <Icon name="check" size={16} /> : 'Add'}
                </button>
              </div>
            );
          })}
          <form className="row" onSubmit={create}>
            <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New list" maxLength={40} />
            <button className="btn primary" disabled={busy || !newName.trim()}>
              {busy ? '…' : 'Create'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
