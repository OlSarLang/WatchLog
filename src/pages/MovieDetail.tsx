import { useEffect, useState } from 'react';
import { ratingKey, useStore } from '../store';
import { RatingBadge, RatingPanel } from '../components/rating';
import { WhereToWatch } from '../components/WhereToWatch';
import { ListPicker } from '../components/Lists';
import { CastRow } from '../components/CastRow';
import { DateEdit } from '../components/DateEdit';
import { NoteEditor } from '../components/NoteEditor';
import { PauseEditor } from '../components/PauseEditor';
import { CollectionRow } from '../components/CollectionRow';
import { movieReleaseEvents } from '../lib/releases';
import { pirateQuery } from '../lib/pirate';
import type { MovieStatus } from '../types';
import { getMovie, img, pickReleases, toTrackedMovie, type TmdbMovie } from '../lib/tmdb';
import { back } from '../lib/router';
import { toast } from '../lib/toast';
import { DAY, errMsg, fmtDate, haptic, todayStr } from '../lib/util';
import { Icon, Poster, Spinner } from '../components/ui';

export function MoviePage({ id }: { id: number }) {
  const tracked = useStore((s) => s.movies[id]);
  const rating = useStore((s) => s.ratings[ratingKey('movie', id)]);
  const [details, setDetails] = useState<TmdbMovie | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setDetails(null);
    setError('');
    getMovie(id).then(
      (d) => {
        if (!alive) return;
        setDetails(d);
        if (useStore.getState().movies[id]) useStore.getState().saveMovie(toTrackedMovie(d, 'watchlist'));
      },
      (e) => alive && setError(errMsg(e)),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  const title = tracked?.title ?? details?.title;
  if (!title) {
    return (
      <>
        <header className="page-header">
          <button className="icon-btn" onClick={back} aria-label="Back">
            <Icon name="back" />
          </button>
        </header>
        {error ? <p className="error center">{error}</p> : <Spinner />}
      </>
    );
  }

  const { saveMovie, setMovieStatus, removeMovie } = useStore.getState();
  const setStatus = (status: MovieStatus) => {
    if (!tracked) {
      if (!details) return;
      saveMovie(toTrackedMovie(details, status));
    } else {
      setMovieStatus(id, status);
    }
    haptic();
    toast(status === 'watched' ? `Marked ${title} as watched` : `${title} is on your watchlist`);
  };

  // Lists, notes and "stopped at" put an untracked movie on the watchlist first.
  const ensureListed = () => {
    if (!useStore.getState().movies[id] && details) saveMovie(toTrackedMovie(details, 'watchlist'));
  };

  const releaseDate = details?.release_date ?? tracked?.releaseDate;
  // Cinema / digital dates for your country, shown while they're upcoming or recent.
  const recent = todayStr(new Date(Date.now() - 60 * DAY));
  const releaseLine = movieReleaseEvents({
    releaseDate,
    releases: (details && pickReleases(details)) || tracked?.releases,
  } as Parameters<typeof movieReleaseEvents>[0])
    .filter((r) => r.kind !== 'release' || r.date > todayStr())
    .filter((r) => r.date >= recent)
    .map((r) => `${r.label} ${fmtDate(r.date)}`)
    .join(' · ');
  const meta = [
    releaseDate && (releaseDate > todayStr() ? `Releases ${fmtDate(releaseDate)}` : releaseDate.slice(0, 4)),
    (details?.runtime || tracked?.runtime) && `${details?.runtime || tracked?.runtime} min`,
  ].filter(Boolean);

  return (
    <>
      <div className="hero">
        {details?.backdrop_path && <img className="hero-bg" src={img(details.backdrop_path, 'w780')} alt="" />}
        <button className="icon-btn back-btn" onClick={back} aria-label="Back">
          <Icon name="back" />
        </button>
        <div className="hero-content">
          <Poster path={tracked?.posterPath ?? details?.poster_path} title={title} badge={<RatingBadge rating={rating} />} />
          <div className="grow">
            <h1>{title}</h1>
            <div className="muted small">{meta.join(' · ')}</div>
            {releaseLine && <div className="release-line small">{releaseLine}</div>}
            {details?.genres?.length ? <div className="muted small">{details.genres.map((g) => g.name).join(', ')}</div> : null}
          </div>
        </div>
      </div>

      <div className="stack">
        {tracked?.status === 'watched' ? (
          <>
            <div className="watched-banner">
              <Icon name="check" size={20} />
              <DateEdit at={tracked.watchedAt} onChange={(t) => useStore.getState().setMovieWatchedAt(id, t)} />
            </div>
            <RatingPanel ratingKey={ratingKey('movie', id)} />
            <button className="btn block" onClick={() => setStatus('watchlist')}>
              Move back to watchlist
            </button>
          </>
        ) : (
          <div className="row">
            <button className="btn primary grow" onClick={() => setStatus('watched')}>
              <Icon name="check" size={18} /> Mark watched
            </button>
            {!tracked && (
              <button className="btn grow" onClick={() => setStatus('watchlist')}>
                <Icon name="bookmark" size={18} /> Watchlist
              </button>
            )}
          </div>
        )}
        {tracked?.status !== 'watched' && (!releaseDate || releaseDate <= todayStr()) && (
          <PauseEditor pauseKey={ratingKey('movie', id)} onBeforeSave={ensureListed} />
        )}
      </div>

      <ListPicker item={ratingKey('movie', id)} ensureTracked={ensureListed} />
      <NoteEditor noteKey={ratingKey('movie', id)} ensureTracked={ensureListed} />

      {details?.overview && <p className="overview">{details.overview}</p>}

      <WhereToWatch kind="movie" id={id} title={title} pirate={pirateQuery(title, { year: releaseDate?.slice(0, 4) })} />

      {details?.belongs_to_collection && <CollectionRow collectionId={details.belongs_to_collection.id} currentId={id} />}

      <CastRow kind="movie" id={id} />

      {tracked && (
        <button
          className="btn danger block spaced"
          onClick={() => {
            removeMovie(id);
            toast(`Removed ${title}`);
          }}
        >
          <Icon name="trash" size={18} /> Remove movie
        </button>
      )}
    </>
  );
}
