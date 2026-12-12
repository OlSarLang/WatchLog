import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { episodeRatingKey, pauseKey, ratingKey, seasonRatingKey, useStore } from '../store';
import { RatingBadge, RatingPanel } from '../components/rating';
import { WhereToWatch } from '../components/WhereToWatch';
import { PirateButton } from '../components/PirateButton';
import { ListPicker } from '../components/Lists';
import { CastRow } from '../components/CastRow';
import { DateEdit } from '../components/DateEdit';
import { NoteEditor } from '../components/NoteEditor';
import { EpisodeSheet, openEpisode } from '../components/EpisodeSheet';
import { fmtTime } from '../components/PauseEditor';
import { pirateQuery } from '../lib/pirate';
import type { Ep, SeasonSummary, ShowStatus, TrackedShow } from '../types';
import { airedInSeason, bingeSeason, earlierUnwatched, epKey, fmtEp, isAired, minutesFor, nextUp, progress, showTone } from '../lib/episodes';
import { getShow, img, toTrackedShow, type TmdbEpisode, type TmdbShow } from '../lib/tmdb';
import { useSeason } from '../lib/seasonCache';
import { back } from '../lib/router';
import { toast } from '../lib/toast';
import { errMsg, fmtDate, fmtDuration, haptic, plural, todayStr } from '../lib/util';
import { CheckCircle, Icon, Poster, ProgressBar, Spinner } from '../components/ui';
import { SHOW_STATUS_LABELS } from './Library';
import { markNext } from './UpNext';

const EMPTY: Record<string, number> = {};

export function ShowPage({ id }: { id: number }) {
  const tracked = useStore((s) => s.shows[id]);
  const w = useStore((s) => s.watched[id]) ?? EMPTY;
  const rating = useStore((s) => s.ratings[ratingKey('show', id)]);
  const [details, setDetails] = useState<TmdbShow | null>(null);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);
  // "Mark earlier episodes too?" prompt, shown right under the episode/season that was just ticked.
  const [prompt, setPrompt] = useState<EarlierPromptState | null>(null);

  useEffect(() => {
    let alive = true;
    setDetails(null);
    setError('');
    getShow(id).then(
      (d) => {
        if (!alive) return;
        setDetails(d);
        if (useStore.getState().shows[id]) useStore.getState().saveShows([toTrackedShow(d, 'watching')]);
      },
      (e) => alive && setError(errMsg(e)),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  const preview = useMemo(() => (details ? toTrackedShow(details, 'watching') : null), [details]);
  const show: TrackedShow | null = tracked ?? preview;

  if (!show) {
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

  const { setWatched, saveShows, setShowStatus, removeShow } = useStore.getState();
  const ensureTracked = () => {
    if (!useStore.getState().shows[id]) saveShows([{ ...show, status: 'watching', addedAt: Date.now() }]);
  };

  // Lists and notes add an untracked show as "Plan to watch".
  const ensurePlanned = () => {
    if (!useStore.getState().shows[id]) saveShows([{ ...show, status: 'plan', addedAt: Date.now() }]);
  };

  const offerEarlier = (anchor: string, season: number, episode: number) => {
    const earlier = earlierUnwatched(show, useStore.getState().watched[id] ?? {}, season, episode);
    setPrompt(season > 0 && earlier.length ? { anchor, eps: earlier } : null);
  };

  const toggleEpisode = (ep: Ep, isWatched: boolean) => {
    ensureTracked();
    setWatched(id, [ep], !isWatched);
    if (!isWatched) {
      haptic();
      offerEarlier(`ep:${ep.season}:${ep.episode}`, ep.season, ep.episode);
    } else {
      setPrompt(null);
    }
  };

  const toggleSeason = (s: SeasonSummary) => {
    const eps = airedInSeason(show, s);
    if (!eps.length) return;
    const allSeen = eps.every((e) => w[epKey(e.season, e.episode)]);
    ensureTracked();
    setWatched(id, eps, !allSeen);
    if (!allSeen) {
      haptic();
      offerEarlier(`season:${s.season}`, s.season, 1);
    } else {
      setPrompt(null);
    }
  };

  const promptProps: PromptProps = {
    prompt,
    onYes: () => {
      if (!prompt) return;
      setWatched(id, prompt.eps, true);
      haptic();
      toast(`Marked ${plural(prompt.eps.length, 'earlier episode')} as watched`);
      setPrompt(null);
    },
    onNo: () => setPrompt(null),
  };

  const p = progress(show, w);
  const next = tracked ? nextUp(show, w) : null;
  const seasons = [...show.seasons.filter((s) => s.season > 0), ...show.seasons.filter((s) => s.season === 0)];
  const meta = [show.year, details?.networks?.[0]?.name, show.tmdbStatus, show.runtime && `${show.runtime} min`].filter(Boolean);

  return (
    <>
      <div className="hero">
        {show.backdropPath && <img className="hero-bg" src={img(show.backdropPath, 'w780')} alt="" />}
        <button className="icon-btn back-btn" onClick={back} aria-label="Back">
          <Icon name="back" />
        </button>
        <div className="hero-content">
          <Poster path={show.posterPath} title={show.name} badge={<RatingBadge rating={rating} />} />
          <div className="grow">
            <h1>{show.name}</h1>
            <div className="muted small">{meta.join(' · ')}</div>
            {details?.genres?.length ? <div className="muted small">{details.genres.map((g) => g.name).join(', ')}</div> : null}
          </div>
        </div>
      </div>

      {tracked ? (
        <>
          <div className="chips">
            {(Object.keys(SHOW_STATUS_LABELS) as ShowStatus[]).map((s) => (
              <button key={s} className={`chip${tracked.status === s ? ' active' : ''}`} onClick={() => setShowStatus(id, s)}>
                {SHOW_STATUS_LABELS[s]}
              </button>
            ))}
          </div>
          <div className="progress-row">
            <ProgressBar value={p.seen} max={p.aired} tone={showTone(tracked.status, p)} />
            <span className="muted small">
              {p.seen}/{p.aired} watched
              {p.seen > 0 && <> · {fmtDuration(minutesFor(show, p.seen))} spent so far</>}
              {p.remaining > 0 && <> · about {fmtDuration(minutesFor(show, p.remaining))} left</>}
            </span>
          </div>
          {next && <NextUpBox show={show} next={next} binge={!!bingeSeason(show, w)} />}
        </>
      ) : (
        <button
          className="btn primary block"
          onClick={() => {
            ensureTracked();
            toast(`Added ${show.name} to your shows`);
          }}
        >
          <Icon name="plus" size={18} /> Add to my shows
        </button>
      )}

      {tracked && <RatingPanel ratingKey={ratingKey('show', id)} />}

      <ListPicker item={ratingKey('show', id)} ensureTracked={ensurePlanned} />
      <NoteEditor noteKey={ratingKey('show', id)} ensureTracked={ensurePlanned} />

      {details?.overview && (
        <p className={`overview${expanded ? '' : ' clamp'}`} onClick={() => setExpanded((x) => !x)}>
          {details.overview}
        </p>
      )}

      <WhereToWatch kind="tv" id={id} title={show.name} pirate={pirateQuery(show.name)} />

      <CastRow kind="tv" id={id} />

      <h2 className="section">Episodes</h2>
      {seasons.map((s) => (
        <SeasonRow
          key={s.season}
          show={show}
          season={s}
          w={w}
          onToggleEpisode={toggleEpisode}
          onToggleSeason={toggleSeason}
          canRate={!!tracked}
          promptProps={promptProps}
          autoOpen={tracked ? s.season === next?.season : false}
        />
      ))}

      <EpisodeSheet show={show} onToggle={toggleEpisode} ensureTracked={ensureTracked} />

      {tracked && (
        <button
          className="btn danger block spaced"
          onClick={() => {
            if (confirm(`Remove ${show.name} and its watch history?`)) {
              removeShow(id);
              toast(`Removed ${show.name}`);
            }
          }}
        >
          <Icon name="trash" size={18} /> Remove show
        </button>
      )}
    </>
  );
}

function NextUpBox({ show, next, binge }: { show: TrackedShow; next: Ep; binge: boolean }) {
  const { episodes } = useSeason(show.id, next.season);
  const ep = episodes?.find((e) => e.episode_number === next.episode);
  return (
    <div className="card next-box">
      <div className="card-body">
        {binge ? (
          <div className="binge-tag">Ready to binge · whole season is out</div>
        ) : (
          <div className="muted small">Next up</div>
        )}
        <div className="ep-code">{fmtEp(next.season, next.episode)}</div>
        <div className="ep-name">{ep?.name || ' '}</div>
      </div>
      <PirateButton query={binge ? pirateQuery(show.name, { season: next.season }) : pirateQuery(show.name, { ep: next })} />
      <button className="check-btn" aria-label="Mark watched" onClick={() => markNext(show, next)}>
        <Icon name="check" size={26} />
      </button>
    </div>
  );
}

function SeasonRow({
  show,
  season,
  w,
  onToggleEpisode,
  onToggleSeason,
  canRate,
  promptProps,
  autoOpen,
}: {
  show: TrackedShow;
  season: SeasonSummary;
  w: Record<string, number>;
  onToggleEpisode: (ep: Ep, isWatched: boolean) => void;
  onToggleSeason: (s: SeasonSummary) => void;
  canRate: boolean;
  promptProps: PromptProps;
  autoOpen?: boolean;
}) {
  const [open, setOpen] = useState(!!autoOpen);
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Jump straight to the season you're mid-way through, instead of always Season 1.
    if (autoOpen) rowRef.current?.scrollIntoView({ block: 'start' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { episodes, error } = useSeason(show.id, season.season, open);
  const sKey = seasonRatingKey(show.id, season.season);
  const rating = useStore((s) => s.ratings[sKey]);
  const aired = airedInSeason(show, season);
  const seen = aired.filter((e) => w[epKey(e.season, e.episode)]).length;
  const label = season.name || (season.season === 0 ? 'Specials' : `Season ${season.season}`);

  return (
    <div className="season" ref={rowRef}>
      <div className="season-head" onClick={() => setOpen((o) => !o)}>
        <Icon name="chevron" size={18} className={`chev${open ? ' rot' : ''}`} />
        <div className="grow col">
          <div className="season-title">
            {label} <RatingBadge rating={rating} inline />
          </div>
          <ProgressBar value={seen} max={aired.length} />
        </div>
        <span className="muted small">
          {seen}/{aired.length}
          {seen > 0 && ` · ${fmtDuration(minutesFor(show, seen))}`}
        </span>
        <CheckCircle
          checked={aired.length > 0 && seen === aired.length}
          disabled={!aired.length}
          label={`Mark ${label} watched`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSeason(season);
          }}
        />
      </div>
      <EarlierPrompt anchor={`season:${season.season}`} {...promptProps} />
      {open && (
        <div className="episodes">
          {canRate && season.season === 0 && (
            <label className="row between specials-setting">
              <span className="muted small">Count specials toward progress and Up Next</span>
              <input
                type="checkbox"
                checked={!!show.includeSpecials}
                onChange={(e) => useStore.getState().setIncludeSpecials(show.id, e.target.checked)}
              />
            </label>
          )}
          {canRate && (
            <div className="season-rating">
              <RatingPanel ratingKey={sKey} title={`Rate ${label}`} compact />
            </div>
          )}
          {season.season > 0 && aired.length > 0 && (
            <div className="season-pirate">
              <PirateButton query={pirateQuery(show.name, { season: season.season })} label={`Search whole season (S${String(season.season).padStart(2, '0')})`} />
            </div>
          )}
          {episodes ? (
            episodes.map((ep) => (
              <Fragment key={ep.episode_number}>
                <EpisodeRow show={show} ep={ep} w={w} onToggle={onToggleEpisode} />
                <EarlierPrompt anchor={`ep:${ep.season_number}:${ep.episode_number}`} {...promptProps} />
              </Fragment>
            ))
          ) : error ? (
            <p className="error pad">{error}</p>
          ) : (
            <Spinner />
          )}
        </div>
      )}
    </div>
  );
}

interface EarlierPromptState {
  anchor: string; // "ep:<season>:<episode>" or "season:<season>": where the prompt appears
  eps: Ep[];
}
interface PromptProps {
  prompt: EarlierPromptState | null;
  onYes: () => void;
  onNo: () => void;
}

/** Speech-bubble prompt that appears directly under the checkmark that was just tapped. */
function EarlierPrompt({ anchor, prompt, onYes, onNo }: PromptProps & { anchor: string }) {
  if (prompt?.anchor !== anchor) return null;
  return (
    <div className="earlier-prompt" role="alertdialog" aria-label="Mark earlier episodes">
      <span className="grow">
        Also mark the <b>{plural(prompt.eps.length, 'earlier episode')}</b> as watched?
      </span>
      <button className="btn small" onClick={onNo}>
        No
      </button>
      <button className="btn small primary" onClick={onYes}>
        Yes
      </button>
    </div>
  );
}

function EpisodeRow({
  show,
  ep,
  w,
  onToggle,
}: {
  show: TrackedShow;
  ep: TmdbEpisode;
  w: Record<string, number>;
  onToggle: (ep: Ep, isWatched: boolean) => void;
}) {
  const ref = { season: ep.season_number, episode: ep.episode_number };
  const watchedAt = w[epKey(ref.season, ref.episode)];
  const isWatched = !!watchedAt;
  const aired = isAired(show, ref.season, ref.episode) || (!!ep.air_date && ep.air_date <= todayStr());
  const paused = useStore((s) => s.paused[pauseKey(show.id, ref.season, ref.episode)]);
  const rating = useStore((s) => s.ratings[episodeRatingKey(show.id, ref.season, ref.episode)]);
  return (
    <div className={`episode${aired ? '' : ' unaired'}`}>
      <div className="ep-num">{ep.episode_number}</div>
      {/* Tap the title for the episode's details; the checkmark stays the quick way to mark it. */}
      <div className="grow ep-open" role="button" tabIndex={0} onClick={() => openEpisode(ep)} onKeyDown={(e) => e.key === 'Enter' && openEpisode(ep)}>
        <div className="ep-title">
          {ep.name} <RatingBadge rating={rating} inline />
        </div>
        <div className="muted small">
          {fmtDate(ep.air_date)}
          {ep.runtime ? ` · ${ep.runtime} min` : ''}
          {paused && !isWatched && <span className="pause-inline"> · ⏸ {fmtTime(paused.seconds)}</span>}
        </div>
        {isWatched && (
          <DateEdit at={watchedAt} onChange={(t) => useStore.getState().setEpisodeWatchedAt(show.id, ref, t)} className="small" />
        )}
      </div>
      {aired && ref.season > 0 && <PirateButton query={pirateQuery(show.name, { ep: ref })} small />}
      <CheckCircle
        checked={isWatched}
        disabled={!aired && !isWatched}
        label={`Mark episode ${ep.episode_number} watched`}
        onClick={() => onToggle(ref, isWatched)}
      />
    </div>
  );
}
