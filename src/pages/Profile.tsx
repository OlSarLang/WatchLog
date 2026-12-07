import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { canShareFiles, downloadBackup, importBackupFile, shareBackup } from '../lib/backup';
import { lastBackupText } from '../components/Backup';
import { ListManager } from '../components/Lists';
import { FolderSyncSetting } from '../components/FolderSync';
import { toast } from '../lib/toast';
import { go } from '../lib/router';
import { fmtDuration } from '../lib/util';
import { getRegion, getRegions, regionName, setRegion } from '../lib/watch';
import { DEFAULT_PIRATE_URL, getPirateTemplate, setPirateTemplate } from '../lib/pirate';
import { Icon, KeyForm, PageHeader, ThemeSwitcher } from '../components/ui';
import { getApiKey } from '../lib/tmdb';
import { useUnmatched } from '../lib/unmatched';
import { checkForUpdate } from '../lib/update';
import { getTileSize, setTileSize, type TileSize } from '../lib/tiles';

/** Current TMDB key: hidden by default, with Show and Copy. */
function ApiKeyView() {
  const key = getApiKey();
  const [shown, setShown] = useState(false);
  if (!key) return null;
  const masked = key.length > 8 ? `${'•'.repeat(Math.min(24, key.length - 4))}${key.slice(-4)}` : '•'.repeat(key.length);
  return (
    <div className="api-key">
      <code className={shown ? 'shown' : ''}>{shown ? key : masked}</code>
      <div className="row">
        <button className="btn small" onClick={() => setShown((x) => !x)}>
          {shown ? 'Hide' : 'Show'}
        </button>
        <button
          className="btn small"
          onClick={() =>
            navigator.clipboard.writeText(key).then(
              () => toast('API key copied'),
              () => toast("Couldn't copy. Use Show and copy it by hand."),
            )
          }
        >
          Copy
        </button>
      </div>
    </div>
  );
}

const DEFAULT_EPISODE_MIN = 40;
const DEFAULT_MOVIE_MIN = 110;

function RegionSetting() {
  const [region, setRegionState] = useState(getRegion);
  const [regions, setRegions] = useState<{ code: string; name: string }[]>([]);
  useEffect(() => {
    getRegions().then(setRegions, () => {});
  }, []);
  const options = regions.some((r) => r.code === region) ? regions : [{ code: region, name: regionName(region) }, ...regions];
  return (
    <label className="row between">
      <span>Streaming country</span>
      <span className="select-wrap compact-select">
        <select
          value={region}
          onChange={(e) => {
            setRegion(e.target.value);
            setRegionState(e.target.value);
            toast(`"Where to watch" now shows ${regionName(e.target.value)}`);
          }}
        >
          {options.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}

/** Small / Medium / Large posters on the grids. */
function TileSizeSetting() {
  const [size, setSize] = useState(getTileSize);
  const options: [TileSize, string][] = [
    ['small', 'Small'],
    ['medium', 'Medium'],
    ['large', 'Large'],
  ];
  return (
    <div className="row between">
      <span>Poster size</span>
      <div className="segmented" role="radiogroup" aria-label="Poster size">
        {options.map(([id, label]) => (
          <button
            key={id}
            role="radio"
            aria-checked={size === id}
            className={size === id ? 'active' : ''}
            onClick={() => {
              setTileSize(id);
              setSize(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** "Version 2026-12-07 18:30 · 35b3404" + Check for updates. */
function VersionInfo() {
  const [state, setState] = useState<'idle' | 'checking' | 'latest' | 'updating' | 'unavailable'>('idle');
  return (
    <div className="version-info">
      <span className="faint small">Version {__APP_VERSION__}</span>
      <button
        className="btn small"
        disabled={state === 'checking' || state === 'updating'}
        onClick={async () => {
          setState('checking');
          try {
            setState(await checkForUpdate());
          } catch {
            setState('unavailable');
          }
        }}
      >
        {state === 'checking' ? 'Checking…' : 'Check for updates'}
      </button>
      {state === 'latest' && <span className="muted small">You have the latest version.</span>}
      {state === 'updating' && <span className="muted small">Updating… the app reloads in a moment.</span>}
      {state === 'unavailable' && <span className="muted small">Can't check here. Updates install by themselves when the app opens.</span>}
    </div>
  );
}

function PirateSetting() {
  const [value, setValue] = useState(getPirateTemplate);
  const save = () => {
    setPirateTemplate(value);
    toast(value.trim() ? 'Pirate search saved' : 'Pirate buttons hidden');
  };
  return (
    <div className="stack tight-stack">
      <span>Pirate search address</span>
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => value.trim() !== getPirateTemplate() && save()}
        placeholder="Empty = hide Pirate buttons"
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
      />
      <p className="muted small">
        <b>{'{query}'}</b> is replaced with the search, e.g. <i>Its Always Sunny in Philadelphia S01E01</i>. Change it if the
        site moves to a new address. Leave it empty to hide the Pirate buttons.
      </p>
      {value.trim() !== DEFAULT_PIRATE_URL && (
        <button
          className="text-btn left"
          onClick={() => {
            setValue(DEFAULT_PIRATE_URL);
            setPirateTemplate(DEFAULT_PIRATE_URL);
            toast('Pirate search reset');
          }}
        >
          Reset to default
        </button>
      )}
    </div>
  );
}

export function ProfilePage() {
  const shows = useStore((s) => s.shows);
  const movies = useStore((s) => s.movies);
  const watched = useStore((s) => s.watched);
  const [changingKey, setChangingKey] = useState(false);
  const [, setBackupTick] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const canShare = useMemo(canShareFiles, []);
  const toFix = useUnmatched((s) => s.items.length);

  const stats = useMemo(() => {
    let episodes = 0;
    let tvMinutes = 0;
    for (const [id, eps] of Object.entries(watched)) {
      const n = Object.keys(eps).length;
      episodes += n;
      tvMinutes += n * (shows[+id]?.runtime || DEFAULT_EPISODE_MIN);
    }
    const seenMovies = Object.values(movies).filter((m) => m.status === 'watched');
    return {
      episodes,
      tvMinutes,
      shows: Object.keys(shows).length,
      movies: seenMovies.length,
      movieMinutes: seenMovies.reduce((sum, m) => sum + (m.runtime || DEFAULT_MOVIE_MIN), 0),
    };
  }, [shows, movies, watched]);

  const importBackup = async (file?: File) => {
    if (file) await importBackupFile(file);
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <>
      <PageHeader title="Profile">
        {/* On PC the theme button sits in the bottom-left corner instead */}
        <span className="theme-header">
          <ThemeSwitcher />
        </span>
      </PageHeader>

      <div className="stat-grid">
        <div className="stat">
          <div className="value">{fmtDuration(stats.tvMinutes)}</div>
          <div className="label">TV time</div>
        </div>
        <div className="stat">
          <div className="value">{stats.episodes.toLocaleString()}</div>
          <div className="label">Episodes watched</div>
        </div>
        <div className="stat">
          <div className="value">{fmtDuration(stats.movieMinutes)}</div>
          <div className="label">Movie time</div>
        </div>
        <div className="stat">
          <div className="value">{stats.movies.toLocaleString()}</div>
          <div className="label">Movies watched</div>
        </div>
      </div>

      <h2 className="section">Import & backup</h2>
      <div className="panel">
        <div className="row">
          <button className="btn primary grow" onClick={() => go('/import')}>
            Import from TV Time
          </button>
          <button className="btn primary grow" onClick={() => go('/import/trakt')}>
            Import from Trakt
          </button>
        </div>
        <button className="btn block" onClick={() => go('/import/letterboxd')}>
          Import movies from Letterboxd
        </button>
        {toFix > 0 && (
          <button className="btn block fix-btn" onClick={() => go('/fix')}>
            Fix unmatched imports <span className="tab-count">{toFix}</span>
          </button>
        )}
        <p className="muted small">
          Your data is stored only in this browser. Back it up now and then, and use the backup to copy your data between
          your phone and computer. Importing a backup <b>merges</b> it with what's already here.
        </p>
        <div className="backup-status">{lastBackupText()}</div>
        <div className="row wrap">
          {canShare && (
            <button
              className="btn grow"
              onClick={async () => {
                await shareBackup();
                setBackupTick((x) => x + 1);
              }}
            >
              <Icon name="share" size={18} /> Share backup
            </button>
          )}
          <button
            className="btn grow"
            onClick={() => {
              downloadBackup();
              setBackupTick((x) => x + 1);
            }}
          >
            Download backup
          </button>
          <button className="btn grow" onClick={() => fileRef.current?.click()}>
            Import backup
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => importBackup(e.target.files?.[0])} />
        </div>
        <p className="faint small drop-tip">Tip: on a computer you can also drag a backup file anywhere onto this window.</p>
      </div>

      <h2 className="section">Auto-backup folder</h2>
      <div className="panel">
        <FolderSyncSetting />
      </div>

      <h2 className="section">My lists</h2>
      <div className="panel">
        <ListManager />
      </div>

      <h2 className="section">Settings</h2>
      <div className="panel">
        <RegionSetting />
        <TileSizeSetting />
        <PirateSetting />
        <div className="row between">
          <span>TMDB API key</span>
          <button className="btn small" onClick={() => setChangingKey((x) => !x)}>
            {changingKey ? 'Cancel' : 'Change'}
          </button>
        </div>
        {!changingKey && <ApiKeyView />}
        {changingKey && (
          <KeyForm
            onSaved={() => {
              setChangingKey(false);
              toast('API key updated');
            }}
          />
        )}
        <button
          className="btn danger block"
          onClick={() => {
            if (confirm('Delete ALL your shows, movies and watch history from this device? This cannot be undone.')) {
              useStore.getState().clearAll();
              toast('All data deleted');
            }
          }}
        >
          Delete all data
        </button>
      </div>

      <p className="muted small center spaced">
        {stats.shows} shows tracked · Show and movie data from{' '}
        <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer" className="link">
          TMDB
        </a>
        .<br />
        This product uses the TMDB API but is not endorsed or certified by TMDB.
      </p>
      <VersionInfo />
    </>
  );
}
