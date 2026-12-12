import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { describeItem, linkItem, useUnmatched, type UnmatchedItem } from '../lib/unmatched';
import { img, searchMovie, searchTv, type TmdbSearchItem } from '../lib/tmdb';
import { toast } from '../lib/toast';
import { errMsg, haptic } from '../lib/util';
import { Empty, PageHeader, Spinner } from '../components/ui';

/** Titles from imports that need a hand: no match found, or matched under another name. */
export function FixImportsPage() {
  const items = useUnmatched((s) => s.items);
  const unmatched = items.filter((i) => !i.matched).sort((a, b) => a.name.localeCompare(b.name));
  const check = items.filter((i) => i.matched).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <PageHeader title="Fix imports" showBack search={false} />
      {!items.length ? (
        <Empty title="Nothing to fix" icon="check">
          <p>Everything from your imports was matched. 🎉</p>
        </Empty>
      ) : (
        <>
          {unmatched.length > 0 && (
            <>
              <h2 className="section">Couldn't find ({unmatched.length})</h2>
              <p className="muted small">
                Pick the right title for each one. Everything the export had, watched episodes and dates or the movie's date
                and rating, is added in one go.
              </p>
              <div className="stack">
                {unmatched.map((i) => (
                  <FixCard key={i.id} item={i} />
                ))}
              </div>
            </>
          )}
          {check.length > 0 && (
            <>
              <h2 className="section">Check these matches ({check.length})</h2>
              <p className="muted small">These were matched to a title with a different name. Most are right.</p>
              <div className="stack">
                {check.map((i) => (
                  <CheckCard key={i.id} item={i} />
                ))}
              </div>
            </>
          )}
          <button
            className="btn block spaced"
            onClick={() => confirm('Clear this whole list? Nothing in your library changes.') && useUnmatched.getState().clear()}
          >
            Clear the list
          </button>
        </>
      )}
    </>
  );
}

function ItemHead({ item }: { item: UnmatchedItem }) {
  return (
    <div>
      <div className="card-title">
        {item.name}
        {item.year ? <span className="muted"> ({item.year})</span> : null}
      </div>
      <div className="muted small">
        <span className={`badge ${item.kind}`}>{item.kind === 'tv' ? 'TV' : 'Movie'}</span> {item.source} · {describeItem(item)}
      </div>
    </div>
  );
}

function FixCard({ item }: { item: UnmatchedItem }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="panel fix-card">
      <ItemHead item={item} />
      {open ? (
        <Finder item={item} onClose={() => setOpen(false)} />
      ) : (
        <div className="row">
          <button className="btn primary grow" onClick={() => setOpen(true)}>
            Find match
          </button>
          <button className="btn" onClick={() => useUnmatched.getState().remove(item.id)}>
            Skip
          </button>
        </div>
      )}
    </div>
  );
}

/** Search TMDB (pre-filled with the imported name) and link a result. */
function Finder({ item, onClose }: { item: UnmatchedItem; onClose: () => void }) {
  const [q, setQ] = useState(item.name);
  const [results, setResults] = useState<TmdbSearchItem[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    const query = q.trim();
    if (!query) return;
    let alive = true;
    const t = setTimeout(async () => {
      setError('');
      try {
        const search = item.kind === 'tv' ? searchTv : searchMovie;
        // With the year first (more precise), then without.
        let r = query === item.name && item.year ? await search(query, item.year) : [];
        if (!r.length) r = await search(query);
        if (alive) setResults(r.slice(0, 8));
      } catch (e) {
        if (alive) setError(errMsg(e));
      }
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, item]);

  const link = async (r: TmdbSearchItem) => {
    setBusy(r.id);
    try {
      const { title, undo } = await linkItem(item, r.id);
      haptic();
      toast(`Linked to ${title}`, { label: 'Undo', run: undo }, 6000);
    } catch (e) {
      toast(`Couldn't link: ${errMsg(e)}`);
      setBusy(null);
    }
  };

  return (
    <div className="stack tight-stack">
      <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search TMDB" autoFocus />
      {error && <p className="error small">{error}</p>}
      {!results ? (
        <Spinner />
      ) : !results.length ? (
        <p className="muted small">No results. Try a shorter name, or the original title.</p>
      ) : (
        <div className="fix-results">
          {results.map((r) => (
            <div key={r.id} className="fix-result">
              <div className="fix-poster">{r.poster_path ? <img src={img(r.poster_path, 'w92')} alt="" loading="lazy" /> : null}</div>
              <div className="grow">
                <div className="fix-title">
                  {r.name ?? r.title} <span className="muted">{(r.first_air_date ?? r.release_date)?.slice(0, 4)}</span>
                </div>
                {r.overview && <div className="muted small clamp2">{r.overview}</div>}
              </div>
              <button className="btn small primary" disabled={busy !== null} onClick={() => link(r)}>
                {busy === r.id ? '…' : 'Link'}
              </button>
            </div>
          ))}
        </div>
      )}
      <button className="text-btn left" onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}

function CheckCard({ item }: { item: UnmatchedItem }) {
  const m = item.matched!;
  const inLibrary = useStore((s) => (item.kind === 'tv' ? !!s.shows[m.id] : !!s.movies[m.id]));
  return (
    <div className="panel fix-card">
      <ItemHead item={item} />
      <div className="small">
        Matched to{' '}
        <a className="link" href={`#/${item.kind === 'tv' ? 'show' : 'movie'}/${m.id}`}>
          {m.title}
          {m.year ? ` (${m.year})` : ''}
        </a>
      </div>
      <div className="row">
        <button className="btn grow" onClick={() => useUnmatched.getState().remove(item.id)}>
          Looks right
        </button>
        <button
          className="btn grow"
          onClick={() => {
            const what = item.kind === 'tv' ? 'show and its watch history' : 'movie';
            if (inLibrary && !confirm(`Remove "${m.title}" (the wrong match) from your library? This removes the ${what}.`)) return;
            const st = useStore.getState();
            if (inLibrary) (item.kind === 'tv' ? st.removeShow : st.removeMovie)(m.id);
            // Back to "couldn't find", where the right one can be picked.
            useUnmatched.getState().update([{ ...item, matched: undefined }], []);
          }}
        >
          Wrong, fix it
        </button>
      </div>
    </div>
  );
}
