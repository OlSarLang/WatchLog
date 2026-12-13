import { useMemo, useState, type FormEvent } from 'react';
import { useStore } from '../store';
import { toast } from '../lib/toast';
import { haptic } from '../lib/util';
import { img } from '../lib/tmdb';
import { Icon } from './ui';

/**
 * "Lists" button + panel on a show/movie page: tick the lists it belongs to, or make a new one.
 * `ensureTracked` adds the title to your library first (a list can only hold titles you track).
 */
export function ListPicker({ item, ensureTracked }: { item: string; ensureTracked: () => void }) {
  const lists = useStore((s) => s.lists);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const sorted = useMemo(() => Object.values(lists).sort((a, b) => a.name.localeCompare(b.name)), [lists]);
  const inLists = sorted.filter((l) => l.items.includes(item));

  const toggle = (listId: string, on: boolean) => {
    if (on) ensureTracked();
    useStore.getState().setInList(listId, item, on);
    haptic();
  };

  const create = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    const existing = sorted.find((l) => l.name.toLowerCase() === n.toLowerCase());
    const id = existing?.id ?? useStore.getState().createList(n);
    toggle(id, true);
    setName('');
    toast(`Added to ${existing?.name ?? n}`);
  };

  return (
    <div className="list-picker">
      <button className={`btn block list-toggle${inLists.length ? ' has' : ''}`} onClick={() => setOpen((x) => !x)} aria-expanded={open}>
        <Icon name="list" size={18} />
        <span className="grow left">
          {inLists.length ? (
            <>
              In <b>{inLists.map((l) => l.name).join(', ')}</b>
            </>
          ) : (
            'Add to a list'
          )}
        </span>
        <Icon name="chevron" size={18} className={open ? 'flip' : ''} />
      </button>
      {open && (
        <div className="panel list-panel">
          {sorted.map((l) => {
            const on = l.items.includes(item);
            return (
              <label key={l.id} className="list-row">
                <input type="checkbox" checked={on} onChange={() => toggle(l.id, !on)} />
                <span className="grow">{l.name}</span>
                <span className="faint small">{l.items.length}</span>
              </label>
            );
          })}
          <form className="row" onSubmit={create}>
            <input
              type="text"
              placeholder={sorted.length ? 'New list…' : 'Name your first list, e.g. Halloween'}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
            />
            <button className="btn primary" disabled={!name.trim()}>
              <Icon name="plus" size={18} />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/** Chip id for "in none of my lists". */
export const UNLISTED = '__unlisted';

/**
 * Chips above the Shows / Movies grid, one per list that has something of this kind in it.
 * Picking one narrows the grid to that list. Hidden when you have no lists.
 */
export function ListChips({
  kind,
  value,
  onChange,
}: {
  kind: 'show' | 'movie';
  value: string;
  onChange: (id: string) => void;
}) {
  const lists = useStore((s) => s.lists);
  const library = useStore((s) => (kind === 'show' ? s.shows : s.movies));
  // How many of your shows/movies aren't in any list.
  const unlistedCount = useMemo(() => {
    const listed = new Set(Object.values(lists).flatMap((l) => l.items));
    return Object.keys(library).filter((id) => !listed.has(`${kind}:${id}`)).length;
  }, [lists, library, kind]);
  const relevant = useMemo(
    () =>
      Object.values(lists)
        .map((l) => ({ ...l, count: l.items.filter((i) => i.startsWith(`${kind}:`)).length }))
        .filter((l) => l.count > 0 || l.id === value)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [lists, kind, value],
  );
  if (!relevant.length) return null;
  return (
    <div className="chips list-chips">
      <button className={`chip${!value ? ' active' : ''}`} onClick={() => onChange('')}>
        All
      </button>
      <button className={`chip${value === UNLISTED ? ' active' : ''}`} onClick={() => onChange(value === UNLISTED ? '' : UNLISTED)}>
        Unlisted
        <span className="count">{unlistedCount}</span>
      </button>
      {relevant.map((l) => (
        <button key={l.id} className={`chip${value === l.id ? ' active' : ''}`} onClick={() => onChange(value === l.id ? '' : l.id)}>
          {l.name}
          <span className="count">{l.count}</span>
        </button>
      ))}
    </div>
  );
}

/** Profile: rename / delete lists. */
export function ListManager() {
  const lists = useStore((s) => s.lists);
  const sorted = Object.values(lists).sort((a, b) => a.name.localeCompare(b.name));
  if (!sorted.length) {
    return <p className="muted small">No lists yet. Open any show or movie and use "Add to a list" to make one.</p>;
  }
  return (
    <div className="stack tight-stack">
      {sorted.map((l) => (
        <div key={l.id} className="row list-manage-row">
          <span className="grow">
            {l.name} <span className="faint small">· {l.items.length}</span>
          </span>
          <button
            className="btn small"
            onClick={() => {
              const n = prompt('Rename list', l.name)?.trim();
              if (n && n !== l.name) useStore.getState().renameList(l.id, n);
            }}
          >
            Rename
          </button>
          <button
            className="icon-btn danger-text"
            aria-label={`Delete ${l.name}`}
            onClick={() => {
              if (!confirm(`Delete the list "${l.name}"? The shows and movies in it stay in your library.`)) return;
              const st = useStore.getState();
              st.deleteList(l.id);
              toast(`Deleted ${l.name}`, {
                label: 'Undo',
                run: () => useStore.setState((s) => ({ lists: { ...s.lists, [l.id]: l } })),
              });
            }}
          >
            <Icon name="trash" size={18} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Profile: people you're following for new-release notifications, with an unfollow button. */
export function FollowedPeople() {
  const people = useStore((s) => s.people);
  const sorted = Object.values(people).sort((a, b) => a.name.localeCompare(b.name));
  if (!sorted.length) {
    return <p className="muted small">Not following anyone yet. Open an actor or director's page and tap Follow.</p>;
  }
  return (
    <div className="stack tight-stack">
      {sorted.map((p) => (
        <div key={p.id} className="row list-manage-row">
          <a href={`#/person/${p.id}`} className="row grow follow-row">
            {p.profilePath ? <img src={img(p.profilePath, 'w92')} alt="" className="follow-avatar" /> : <Icon name="user" size={28} />}
            <span className="grow">{p.name}</span>
          </a>
          <button
            className="icon-btn danger-text"
            aria-label={`Unfollow ${p.name}`}
            onClick={() => {
              useStore.getState().unfollowPerson(p.id);
              toast(`Unfollowed ${p.name}`, { label: 'Undo', run: () => useStore.setState((s) => ({ people: { ...s.people, [p.id]: p } })) });
            }}
          >
            <Icon name="trash" size={18} />
          </button>
        </div>
      ))}
    </div>
  );
}
