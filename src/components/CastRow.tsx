import { useEffect, useState } from 'react';
import { getCast, img, type CastMember } from '../lib/tmdb';

const cache = new Map<string, CastMember[]>();

/** Horizontal row of the main cast. Tap a person to see everything else they've been in. */
export function CastRow({ kind, id }: { kind: 'tv' | 'movie'; id: number }) {
  const key = `${kind}:${id}`;
  const [cast, setCast] = useState<CastMember[] | null>(() => cache.get(key) ?? null);

  useEffect(() => {
    if (cache.has(key)) return;
    let alive = true;
    getCast(kind, id).then(
      (c) => {
        cache.set(key, c);
        if (alive) setCast(c);
      },
      () => alive && setCast([]),
    );
    return () => {
      alive = false;
    };
  }, [key, kind, id]);

  if (!cast?.length) return null;
  return (
    <>
      <h2 className="section">Cast</h2>
      <div className="cast-row">
        {cast.map((c) => (
          <a key={c.id} className="cast" href={`#/person/${c.id}`}>
            <div className="cast-photo">
              {c.profilePath ? <img src={img(c.profilePath, 'w185')} alt="" loading="lazy" /> : <span>{initials(c.name)}</span>}
            </div>
            <div className="cast-name">{c.name}</div>
            {c.role && <div className="cast-role">{c.role}</div>}
          </a>
        ))}
      </div>
    </>
  );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
