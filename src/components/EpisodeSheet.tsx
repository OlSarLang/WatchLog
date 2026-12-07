import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { episodeRatingKey, pauseKey, useStore } from '../store';
import type { Ep, TrackedShow } from '../types';
import { earlierUnwatched, epKey, fmtEp, isAired } from '../lib/episodes';
import { getEpisodeGuests, img, type CastMember, type TmdbEpisode } from '../lib/tmdb';
import { pirateQuery } from '../lib/pirate';
import { fmtDate, todayStr } from '../lib/util';
import { DateEdit } from './DateEdit';
import { PauseEditor } from './PauseEditor';
import { PirateButton } from './PirateButton';
import { initials } from './CastRow';
import { Icon } from './ui';
import { RatingPanel } from './rating';

/** Which episode's details are open (one at a time). */
export const useEpisodeSheet = create<{ ep: TmdbEpisode | null }>(() => ({ ep: null }));
export const openEpisode = (ep: TmdbEpisode) => useEpisodeSheet.setState({ ep });
const close = () => useEpisodeSheet.setState({ ep: null });

const guestCache = new Map<string, CastMember[]>();

/**
 * Episode details: picture, description, guest stars, and the same actions as the list
 * (mark watched, change the date, "stopped at"). The checkmarks in the list stay the main way to mark.
 */
export function EpisodeSheet({ show, onToggle, ensureTracked }: { show: TrackedShow; onToggle: (ep: Ep, isWatched: boolean) => void; ensureTracked: () => void }) {
  const ep = useEpisodeSheet((s) => s.ep);
  const ref = ep ? { season: ep.season_number, episode: ep.episode_number } : null;
  const watchedAt = useStore((s) => (ref ? s.watched[show.id]?.[epKey(ref.season, ref.episode)] : undefined));
  const [guests, setGuests] = useState<CastMember[] | null>(null);

  useEffect(() => close, []); // closing the show page closes the sheet

  useEffect(() => {
    if (!ep) return;
    const key = `${show.id}:${ep.season_number}:${ep.episode_number}`;
    setGuests(guestCache.get(key) ?? null);
    if (guestCache.has(key)) return;
    let alive = true;
    getEpisodeGuests(show.id, ep.season_number, ep.episode_number).then(
      (g) => {
        guestCache.set(key, g);
        if (alive) setGuests(g);
      },
      () => alive && setGuests([]),
    );
    return () => {
      alive = false;
    };
  }, [ep, show.id]);

  useEffect(() => {
    if (!ep) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [ep]);

  if (!ep || !ref) return null;
  const isWatched = !!watchedAt;
  const aired = isAired(show, ref.season, ref.episode) || (!!ep.air_date && ep.air_date <= todayStr());

  return (
    <div className="sheet-backdrop bottom" onClick={close}>
      <div className="sheet episode-sheet" role="dialog" aria-label={`${fmtEp(ref.season, ref.episode)} details`} onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn sheet-close" onClick={close} aria-label="Close">
          <Icon name="close" size={20} />
        </button>
        {ep.still_path && <img className="ep-still" src={img(ep.still_path, 'w780')} alt="" />}
        <div className="ep-sheet-body">
          <div className="ep-code">
            {show.name} · {fmtEp(ref.season, ref.episode)}
          </div>
          <h2>{ep.name}</h2>
          <div className="muted small">
            {aired ? 'Aired' : 'Airs'} {fmtDate(ep.air_date)}
            {ep.runtime ? ` · ${ep.runtime} min` : ''}
          </div>
          {ep.overview && <p className="overview">{ep.overview}</p>}

          <div className="ep-actions">
            <button
              className={`btn ${isWatched ? 'watched-btn' : 'primary'}`}
              disabled={!aired && !isWatched}
              onClick={() => {
                // If earlier episodes are unwatched, close so the "mark earlier episodes too?" question in
                // the list is visible. Otherwise stay open, so the episode can be rated straight away.
                const askEarlier = !isWatched && earlierUnwatched(show, useStore.getState().watched[show.id] ?? {}, ref.season, ref.episode).length > 0;
                onToggle(ref, isWatched);
                if (askEarlier) close();
              }}
            >
              <Icon name="check" size={18} /> {isWatched ? 'Watched' : 'Mark watched'}
            </button>
            {aired && ref.season > 0 && <PirateButton query={pirateQuery(show.name, { ep: ref })} />}
          </div>
          {isWatched && (
            <DateEdit at={watchedAt} onChange={(t) => useStore.getState().setEpisodeWatchedAt(show.id, ref, t)} className="small" />
          )}
          {isWatched && <RatingPanel ratingKey={episodeRatingKey(show.id, ref.season, ref.episode)} title="Rate this episode" compact />}
          {!isWatched && aired && <PauseEditor pauseKey={pauseKey(show.id, ref.season, ref.episode)} onBeforeSave={ensureTracked} />}

          {guests && guests.length > 0 && (
            <>
              <h3 className="section">Guest stars</h3>
              <div className="cast-row">
                {guests.map((c) => (
                  <a key={c.id} className="cast" href={`#/person/${c.id}`} onClick={close}>
                    <div className="cast-photo">
                      {c.profilePath ? <img src={img(c.profilePath, 'w185')} alt="" loading="lazy" /> : <span>{initials(c.name)}</span>}
                    </div>
                    <div className="cast-name">{c.name}</div>
                    {c.role && <div className="cast-role">{c.role}</div>}
                  </a>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
