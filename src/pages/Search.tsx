import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { findByImdb, getMovie, getShow, img, searchMulti, toTrackedMovie, toTrackedShow, type TmdbSearchItem } from '../lib/tmdb';
import { back, go } from '../lib/router';
import { toast } from '../lib/toast';
import { errMsg, haptic } from '../lib/util';
import { Icon, Poster, Spinner } from '../components/ui';
import { initials } from '../components/CastRow';

const cache = new Map<string, TmdbSearchItem[]>();

const TMDB_URL_RE = /themoviedb\.org\/(movie|tv)\/(\d+)/i;
const IMDB_URL_RE = /imdb\.com\/title\/(tt\d+)/i;

/** Pasting a TMDB or IMDb title URL jumps straight to that one title instead of a fuzzy search. */
async function resolveQuery(query: string): Promise<TmdbSearchItem[]> {
  const tmdbMatch = query.match(TMDB_URL_RE);
  if (tmdbMatch) {
    const [, kind, idStr] = tmdbMatch;
    const id = Number(idStr);
    if (kind === 'tv') {
      const d = await getShow(id);
      return [{ id: d.id, media_type: 'tv', name: d.name, poster_path: d.poster_path, first_air_date: d.first_air_date, overview: d.overview }];
    }
    const d = await getMovie(id);
    return [{ id: d.id, media_type: 'movie', title: d.title, poster_path: d.poster_path, release_date: d.release_date, overview: d.overview }];
  }
  const imdbMatch = query.match(IMDB_URL_RE);
  if (imdbMatch) {
    const { movie_results, tv_results } = await findByImdb(imdbMatch[1]);
    const hit = tv_results[0] ?? movie_results[0];
    return hit ? [{ ...hit, media_type: tv_results[0] ? 'tv' : 'movie' }] : [];
  }
  return searchMulti(query);
}

export function SearchPage() {
  const [q, setQ] = useState(() => sessionStorage.getItem('searchQuery') ?? '');
  const [results, setResults] = useState<TmdbSearchItem[] | null>(() => cache.get(q.trim()) ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState<Set<string>>(new Set());
  const shows = useStore((s) => s.shows);
  const movies = useStore((s) => s.movies);

  useEffect(() => {
    sessionStorage.setItem('searchQuery', q);
    const query = q.trim();
    setError('');
    if (!query) {
      setResults(null);
      return;
    }
    if (cache.has(query)) {
      setResults(cache.get(query)!);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await resolveQuery(query);
        cache.set(query, r);
        if (!cancelled) setResults(r);
      } catch (e) {
        if (!cancelled) setError(errMsg(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  const add = async (r: TmdbSearchItem) => {
    const key = `${r.media_type}${r.id}`;
    setAdding((s) => new Set(s).add(key));
    try {
      if (r.media_type === 'tv') {
        const d = await getShow(r.id);
        useStore.getState().saveShows([toTrackedShow(d, 'watching')]);
        toast(`Added ${d.name} to your shows`);
      } else {
        const d = await getMovie(r.id);
        useStore.getState().saveMovie(toTrackedMovie(d, 'watchlist'));
        toast(`Added ${d.title} to your watchlist`);
      }
      haptic();
    } catch (e) {
      toast(`Couldn't add: ${errMsg(e)}`);
    } finally {
      setAdding((s) => {
        const n = new Set(s);
        n.delete(key);
        return n;
      });
    }
  };

  return (
    <>
      <header className="page-header">
        <button className="icon-btn" onClick={back} aria-label="Back">
          <Icon name="back" />
        </button>
        <label className="search-bar">
          <Icon name="search" size={18} />
          <input
            autoFocus={!q}
            type="search"
            placeholder="Search shows, movies & people"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            enterKeyHint="search"
          />
        </label>
      </header>
      {error && <p className="error">{error}</p>}
      {loading && !results && <Spinner />}
      {results?.length === 0 && !loading && <p className="muted center">No results for “{q}”.</p>}
      <div>
        {results?.map((r) => {
          if (r.media_type === 'person') return <PersonResult key={`person${r.id}`} p={r} />;
          const isTv = r.media_type === 'tv';
          const title = (isTv ? r.name : r.title) ?? '';
          const year = (isTv ? r.first_air_date : r.release_date)?.slice(0, 4);
          const tracked = isTv ? shows[r.id] : movies[r.id];
          const busy = adding.has(`${r.media_type}${r.id}`);
          return (
            <div className="result" key={`${r.media_type}${r.id}`} role="link" onClick={() => go(`/${isTv ? 'show' : 'movie'}/${r.id}`)}>
              <Poster path={r.poster_path} title={title} size="w92" />
              <div className="grow">
                <div className="card-title">{title}</div>
                <div className="muted small">
                  <span className={`badge ${isTv ? 'tv' : 'movie'}`}>{isTv ? 'TV' : 'Movie'}</span> {year}
                </div>
                {r.overview && <div className="muted small clamp2">{r.overview}</div>}
              </div>
              {tracked ? (
                <span className="added" aria-label="Added">
                  <Icon name="check" size={20} />
                </span>
              ) : (
                <button
                  className="add-btn"
                  disabled={busy}
                  aria-label={isTv ? 'Add show' : 'Add to watchlist'}
                  onClick={(e) => {
                    e.stopPropagation();
                    add(r);
                  }}
                >
                  <Icon name="plus" size={20} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function PersonResult({ p }: { p: TmdbSearchItem }) {
  const name = p.name ?? '';
  const known = (p.known_for ?? [])
    .map((k) => k.title ?? k.name)
    .filter(Boolean)
    .slice(0, 3)
    .join(', ');
  return (
    <div className="result" role="link" onClick={() => go(`/person/${p.id}`)}>
      <div className="result-person">
        {p.profile_path ? <img src={img(p.profile_path, 'w185')} alt="" loading="lazy" /> : <span>{initials(name)}</span>}
      </div>
      <div className="grow">
        <div className="card-title">{name}</div>
        <div className="muted small">
          <span className="badge person">Person</span> {p.known_for_department === 'Acting' ? 'Actor' : p.known_for_department}
        </div>
        {known && <div className="muted small clamp2">Known for {known}</div>}
      </div>
    </div>
  );
}
