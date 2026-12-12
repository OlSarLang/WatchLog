import { useState } from 'react';
import { parseTvTime, readFiles, runImport, type ImportOutcome, type ParseResult } from '../lib/tvtime';
import { parseTrakt } from '../lib/trakt';
import { parseLetterboxd } from '../lib/letterboxd';
import { parseImdb } from '../lib/imdb';
import { back, go } from '../lib/router';
import { errMsg, plural } from '../lib/util';
import { Icon, ProgressBar, Spinner } from '../components/ui';

type Stage = 'pick' | 'reading' | 'parsed' | 'importing' | 'done';

const SOURCES = {
  tvtime: {
    name: 'TV Time',
    accept: '.zip,.csv,.json',
    parse: parseTvTime,
    help: (
      <p>
        Choose your TV Time data export: the <b>.zip</b> file, or the <b>.csv</b> files inside it (you can pick several at
        once).
      </p>
    ),
  },
  trakt: {
    name: 'Trakt',
    accept: '.zip,.json',
    parse: parseTrakt,
    help: (
      <>
        <p>
          Choose your Trakt data export: the <b>.zip</b> file, or the <b>.json</b> files inside it (you can pick several at
          once).
        </p>
        <p className="muted small">
          You can download the export from your account settings on{' '}
          <a className="link" href="https://trakt.tv/settings" target="_blank" rel="noreferrer">
            trakt.tv
          </a>{' '}
          (look for the data export option).
        </p>
      </>
    ),
  },
  letterboxd: {
    name: 'Letterboxd',
    accept: '.zip,.csv',
    parse: parseLetterboxd,
    help: (
      <>
        <p>
          Choose your Letterboxd data export: the <b>.zip</b> file, or the <b>.csv</b> files inside it (you can pick several
          at once). Your watched films, watch dates, star ratings and watchlist are imported.
        </p>
        <p className="muted small">
          Download it on{' '}
          <a className="link" href="https://letterboxd.com/settings/data/" target="_blank" rel="noreferrer">
            letterboxd.com → Settings → Data
          </a>{' '}
          (Export your data).
        </p>
      </>
    ),
  },
  imdb: {
    name: 'IMDb',
    accept: '.csv',
    parse: parseImdb,
    help: (
      <>
        <p>
          Choose your <b>ratings.csv</b> and/or <b>WATCHLIST.csv</b> (you can pick both at once). Rated movies and TV
          series are matched exactly by their IMDb id and imported with your star rating; watchlist titles are added as
          "Plan to watch".
        </p>
        <p className="muted small">
          Individually rated episodes aren't imported one by one — IMDb's export doesn't include season/episode numbers,
          so rate the show itself instead.
        </p>
        <p className="muted small">
          Download your ratings from{' '}
          <a className="link" href="https://www.imdb.com/list/ratings/" target="_blank" rel="noreferrer">
            imdb.com/list/ratings
          </a>{' '}
          and your watchlist from{' '}
          <a className="link" href="https://www.imdb.com/list/watchlist" target="_blank" rel="noreferrer">
            imdb.com/list/watchlist
          </a>{' '}
          (the ⋯ menu → Export).
        </p>
      </>
    ),
  },
};

export function ImportPage({ source }: { source: keyof typeof SOURCES }) {
  const src = SOURCES[source];
  const [stage, setStage] = useState<Stage>('pick');
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [prog, setProg] = useState({ done: 0, total: 0 });
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [error, setError] = useState('');

  const [dragging, setDragging] = useState(false);

  const onFiles = async (files: FileList | File[] | null) => {
    if (!files?.length) return;
    setError('');
    setStage('reading');
    try {
      setParsed(src.parse(await readFiles([...files])));
      setStage('parsed');
    } catch (e) {
      setError(errMsg(e));
      setStage('pick');
    }
  };

  const start = async () => {
    if (!parsed) return;
    setStage('importing');
    try {
      setOutcome(await runImport(parsed, setProg, src.name));
      setStage('done');
    } catch (e) {
      setError(errMsg(e));
      setStage('parsed');
    }
  };

  const episodeCount = parsed?.shows.reduce((n, s) => n + s.episodes.size, 0) ?? 0;
  const watchedMovies = parsed?.movies.filter((m) => m.watched).length ?? 0;
  const found = parsed ? parsed.shows.length + parsed.movies.length : 0;

  return (
    <>
      <header className="page-header">
        <button className="icon-btn" onClick={back} aria-label="Back">
          <Icon name="back" />
        </button>
        <h1>Import from {src.name}</h1>
      </header>

      {error && <p className="error">{error}</p>}

      {stage === 'pick' && (
        <div
          className={`panel drop-zone${dragging ? ' dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            onFiles([...e.dataTransfer.files]);
          }}
        >
          {src.help}
          <div className="drop-hint">Drag the files here, or</div>
          <label className="btn primary block">
            Choose files
            <input type="file" multiple accept={src.accept} hidden onChange={(e) => onFiles(e.target.files)} />
          </label>
          <p className="muted small">The files are read on this device. Nothing is uploaded anywhere.</p>
        </div>
      )}

      {stage === 'reading' && <Spinner />}

      {stage === 'parsed' && parsed && (
        <div className="stack">
          <div className="panel">
            {found ? (
              <>
                <p>Found in your export:</p>
                <ul className="tight">
                  <li>
                    {plural(parsed.shows.length, 'show')} ({plural(episodeCount, 'watched episode')})
                  </li>
                  <li>
                    {plural(parsed.movies.length, 'movie')} ({watchedMovies} watched, {parsed.movies.length - watchedMovies} on
                    watchlist)
                  </li>
                </ul>
                <p className="muted small">
                  Each title will be fetched from TMDB. For a big library this can take a few minutes, so keep the app open
                  until it's done. Anything already in Watchlog is kept and merged.
                </p>
                <button className="btn primary block" onClick={start}>
                  Start import
                </button>
              </>
            ) : (
              <p>
                I couldn't find any shows or movies in these files. The export format may be different from what this importer
                expects. The column names of each file are listed below.
              </p>
            )}
            <button className="btn block" onClick={() => setStage('pick')}>
              Choose different files
            </button>
          </div>
          <details className="panel">
            <summary>Files read ({parsed.files.length})</summary>
            {parsed.files.map((f) => (
              <div key={f.name} className="file-report">
                <b>{f.name}</b>
                <div className="muted small">
                  {f.rows} rows → {f.episodes} episodes, {f.movies} movies, {f.follows} follows
                </div>
                <div className="faint small mono">{f.headers.join(', ') || '(no columns)'}</div>
              </div>
            ))}
          </details>
        </div>
      )}

      {stage === 'importing' && (
        <div className="panel">
          <p>
            Matching titles on TMDB… {prog.done} / {prog.total}
          </p>
          <ProgressBar value={prog.done} max={prog.total} />
          <p className="muted small">Keep the app open until the import finishes.</p>
        </div>
      )}

      {stage === 'done' && outcome && (
        <div className="stack">
          <div className="panel">
            <h2 className="no-margin">Import complete 🎉</h2>
            <ul className="tight">
              <li>{plural(outcome.shows, 'show')}</li>
              <li>{plural(outcome.episodes, 'watched episode')}</li>
              <li>{plural(outcome.movies, 'movie')}</li>
            </ul>
            {outcome.unmatched.length + outcome.fuzzy.length > 0 && (
              <button className="btn primary block" onClick={() => go('/fix')}>
                Fix {plural(outcome.unmatched.length + outcome.fuzzy.length, 'title')} that need a look
              </button>
            )}
            <button className="btn block" onClick={() => go('/')}>
              Go to Up Next
            </button>
          </div>
          {outcome.unmatched.length > 0 && (
            <details className="panel" open>
              <summary>Couldn't find on TMDB ({outcome.unmatched.length})</summary>
              <p className="muted small">Use "Fix" above to find the right match: their watch history is kept and applied.</p>
              <ul className="tight small">
                {outcome.unmatched.map((u) => (
                  <li key={u}>{u}</li>
                ))}
              </ul>
            </details>
          )}
          {outcome.fuzzy.length > 0 && (
            <details className="panel">
              <summary>Matched by a different name ({outcome.fuzzy.length})</summary>
              <p className="muted small">These were matched to a title with a different name. Most are fine, but check for mistakes.</p>
              <ul className="tight small">
                {outcome.fuzzy.map((u) => (
                  <li key={u}>{u}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </>
  );
}
