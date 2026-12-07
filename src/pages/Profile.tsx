import { useEffect, useMemo, useRef, useState } from 'react';
import { exportBackup, parseBackup, useStore } from '../store';
import { toast } from '../lib/toast';
import { go } from '../lib/router';
import { downloadText, errMsg, fmtDuration, todayStr } from '../lib/util';
import { getRegion, getRegions, regionName, setRegion } from '../lib/watch';
import { DEFAULT_PIRATE_URL, getPirateTemplate, setPirateTemplate } from '../lib/pirate';
import { KeyForm, PageHeader } from '../components/ui';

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
  const fileRef = useRef<HTMLInputElement>(null);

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
    if (!file) return;
    try {
      const data = parseBackup(await file.text());
      useStore.getState().merge(data);
      toast(`Backup imported: ${Object.keys(data.shows).length} shows, ${Object.keys(data.movies).length} movies`);
    } catch (e) {
      toast(`Import failed: ${errMsg(e)}`, undefined, 6000);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <>
      <PageHeader title="Profile" />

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
        <p className="muted small">
          Your data is stored only on this device. Export a backup now and then, and use it to copy your data between your
          phone and computer. Importing a backup merges it with what's already here.
        </p>
        <div className="row">
          <button
            className="btn grow"
            onClick={() => {
              downloadText(`watchlog-backup-${todayStr()}.json`, exportBackup());
              toast('Backup downloaded');
            }}
          >
            Export backup
          </button>
          <button className="btn grow" onClick={() => fileRef.current?.click()}>
            Import backup
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => importBackup(e.target.files?.[0])} />
        </div>
      </div>

      <h2 className="section">Settings</h2>
      <div className="panel">
        <RegionSetting />
        <PirateSetting />
        <div className="row between">
          <span>TMDB API key</span>
          <button className="btn small" onClick={() => setChangingKey((x) => !x)}>
            {changingKey ? 'Cancel' : 'Change'}
          </button>
        </div>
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
    </>
  );
}
