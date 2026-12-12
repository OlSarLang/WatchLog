import { useMemo, useState } from 'react';
import { img } from '../lib/tmdb';
import { getRegion } from '../lib/watch';
import { getMyServices, setMyServices, useAllProviders } from '../lib/services';
import { toast } from '../lib/toast';

/** Settings picker: which services you're subscribed to, used to badge and filter the library. */
export function MyServicesPicker() {
  const region = getRegion();
  const { list, error } = useAllProviders(region);
  const [mine, setMine] = useState(getMyServices);
  const [query, setQuery] = useState('');

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? list.filter((p) => p.provider_name.toLowerCase().includes(q)) : list;
  }, [list, query]);

  const toggle = (id: number) => {
    const next = mine.includes(id) ? mine.filter((x) => x !== id) : [...mine, id];
    setMine(next);
    setMyServices(next);
  };

  return (
    <div className="stack">
      <p className="muted small">
        Pick what you're subscribed to: your watchlist badges where a title streams, and you can filter down to what
        you can actually watch.
      </p>
      {error ? (
        <p className="muted small">Couldn't load services: {error}</p>
      ) : !list.length ? (
        <p className="muted small">Loading…</p>
      ) : (
        <>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search services"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
          />
          {shown.length ? (
            <div className="service-grid">
              {shown.map((p) => {
                const on = mine.includes(p.provider_id);
                return (
                  <button
                    key={p.provider_id}
                    className={`service-tile${on ? ' on' : ''}`}
                    aria-pressed={on}
                    onClick={() => toggle(p.provider_id)}
                  >
                    {p.logo_path ? (
                      <img src={img(p.logo_path, 'w92')} alt="" loading="lazy" />
                    ) : (
                      <span className="logo-fallback">{p.provider_name[0]}</span>
                    )}
                    {on && <span className="check">✓</span>}
                    <span className="name">{p.provider_name}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="muted small">No services match "{query}".</p>
          )}
        </>
      )}
      {mine.length > 0 && (
        <button
          className="text-btn left"
          onClick={() => {
            setMine([]);
            setMyServices([]);
            toast('Cleared your streaming services');
          }}
        >
          Clear all
        </button>
      )}
    </div>
  );
}
