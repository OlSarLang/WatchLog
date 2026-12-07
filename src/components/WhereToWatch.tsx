import { useEffect, useState } from 'react';
import { img } from '../lib/tmdb';
import {
  dedupe,
  getRegion,
  getWatchProviders,
  providerLink,
  regionName,
  streamingProviders,
  type CountryProviders,
  type Provider,
} from '../lib/watch';
import { errMsg } from '../lib/util';
import { PirateButton } from './PirateButton';

function ProviderList({ label, providers, title, fallback }: { label: string; providers: Provider[]; title: string; fallback?: string }) {
  if (!providers.length) return null;
  return (
    <div className="provider-group">
      <div className="filter-label">{label}</div>
      <div className="providers">
        {providers.map((p) => {
          const href = providerLink(p.provider_name, title) ?? fallback;
          const inner = (
            <>
              {p.logo_path ? <img src={img(p.logo_path, 'w92')} alt="" loading="lazy" /> : <span className="logo-fallback">{p.provider_name[0]}</span>}
              <span className="provider-name">{p.provider_name}</span>
            </>
          );
          return href ? (
            <a key={p.provider_id} className="provider" href={href} target="_blank" rel="noreferrer">
              {inner}
            </a>
          ) : (
            <span key={p.provider_id} className="provider">
              {inner}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function WhereToWatch({ kind, id, title, pirate }: { kind: 'tv' | 'movie'; id: number; title: string; pirate?: string }) {
  const region = getRegion();
  const [data, setData] = useState<CountryProviders | null | undefined>(undefined);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    getWatchProviders(kind, id, region).then(
      (d) => alive && setData(d),
      (e) => alive && setError(errMsg(e)),
    );
    return () => {
      alive = false;
    };
  }, [kind, id, region]);

  const stream = data ? streamingProviders(data) : [];
  const rent = data ? dedupe(data.rent ?? []) : [];
  const buy = data ? dedupe(data.buy ?? []) : [];
  const nothing = data !== undefined && !stream.length && !rent.length && !buy.length;

  return (
    <>
      <h2 className="section">
        Where to watch{' '}
        <a className="faint" href="#/profile">
          · {regionName(region)}
        </a>
      </h2>
      <div className="panel watch-panel">
        {error ? (
          <p className="muted small">Couldn't load streaming info: {error}</p>
        ) : data === undefined ? (
          <p className="muted small">Loading…</p>
        ) : nothing ? (
          <p className="muted small">Not available to stream, rent or buy in {regionName(region)} right now.</p>
        ) : (
          <>
            <ProviderList label="Stream" providers={stream} title={title} fallback={data?.link} />
            <ProviderList label="Rent" providers={rent} title={title} fallback={data?.link} />
            <ProviderList label="Buy" providers={buy} title={title} fallback={data?.link} />
          </>
        )}
        {data?.link && (
          <a className="text-btn" href={data.link} target="_blank" rel="noreferrer">
            More options ›
          </a>
        )}
        {pirate && <PirateButton query={pirate} label="Pirate" />}
        <span className="faint small">Streaming data from JustWatch</span>
      </div>
    </>
  );
}
