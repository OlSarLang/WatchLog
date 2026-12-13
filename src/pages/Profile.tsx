import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { canShareFiles, downloadBackup, emailBackup, importBackupFile, shareBackup } from '../lib/backup';
import { lastBackupText } from '../components/Backup';
import { FollowedPeople, ListManager } from '../components/Lists';
import { FolderSyncSetting } from '../components/FolderSync';
import { MyServicesPicker } from '../components/MyServices';
import { toast } from '../lib/toast';
import { go } from '../lib/router';
import { fmtDuration } from '../lib/util';
import { minutesFor, progress } from '../lib/episodes';
import { getRegion, getRegions, regionName, setRegion } from '../lib/watch';
import { DEFAULT_PIRATE_URL, getPirateTemplate, setPirateTemplate } from '../lib/pirate';
import { Icon, KeyForm, PageHeader, Tabs, ThemeSwitcher, type IconName } from '../components/ui';
import { useThemePref, type ThemePref } from '../lib/theme';
import { getApiKey, getLanguages } from '../lib/tmdb';
import { getLanguage, languageName, setLanguage } from '../lib/language';
import { refreshLibrary } from '../lib/refresh';
import { getNotifPref, notificationPermission, requestNotificationPermission, setNotifPref } from '../lib/notifications';
import { useUnmatched } from '../lib/unmatched';
import { checkForUpdate, versionLabel } from '../lib/update';
import { downloadHistoryCsv, downloadLetterboxdCsv, downloadLibraryCsv } from '../lib/exportData';
import { useStoredChoice } from '../lib/library';

type ProfileSection = 'backup' | 'lists' | 'streaming' | 'settings';
const SECTIONS: { id: ProfileSection; label: string; icon: IconName }[] = [
  { id: 'backup', label: 'Backup & sync', icon: 'qr' },
  { id: 'lists', label: 'Lists', icon: 'list' },
  { id: 'streaming', label: 'Streaming', icon: 'play' },
  { id: 'settings', label: 'Settings', icon: 'sliders' },
];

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

const RING_R = 42;
const RING_C = 2 * Math.PI * RING_R;

/** Red at 0%, green at 100%, straight through the hues between. */
const ringColor = (pct: number) => `hsl(${pct * 1.2}, 70%, 48%)`;

/** A watch-progress ring: "done of total" as a percentage, the border colored by how far along it is. */
function RingStat({ done, total, label, fmt = (n: number) => n.toLocaleString() }: { done: number; total: number; label: string; fmt?: (n: number) => string }) {
  const empty = total <= 0;
  const pct = empty ? 0 : Math.max(0, Math.min(100, Math.round((done / total) * 100)));
  const offset = RING_C * (1 - pct / 100);
  return (
    <div className="ring-stat">
      <div className="ring-wrap">
        <svg viewBox="0 0 100 100" className="ring-svg">
          <circle cx="50" cy="50" r={RING_R} className="ring-track" />
          {!empty && (
            <circle
              cx="50"
              cy="50"
              r={RING_R}
              className="ring-bar"
              style={{ stroke: ringColor(pct), strokeDasharray: RING_C, strokeDashoffset: offset }}
            />
          )}
        </svg>
        <div className="ring-value">{empty ? '–' : `${pct}%`}</div>
      </div>
      <div className="ring-label">{label}</div>
      <div className="muted small ring-caption">{empty ? 'Nothing tracked yet' : `${fmt(done)} of ${fmt(total)}`}</div>
    </div>
  );
}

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

const THEME_LABELS: Record<ThemePref, string> = { system: 'Match device', light: 'Light', dark: 'Dark' };

function ThemeSetting() {
  const [pref, setPref] = useThemePref();
  return (
    <label className="row between">
      <span>Appearance</span>
      <span className="select-wrap compact-select">
        <select value={pref} onChange={(e) => setPref(e.target.value as ThemePref)}>
          {(Object.keys(THEME_LABELS) as ThemePref[]).map((id) => (
            <option key={id} value={id}>
              {THEME_LABELS[id]}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}

function LanguageSetting() {
  const [lang, setLangState] = useState(getLanguage);
  const [langs, setLangs] = useState<{ code: string; name: string }[]>([]);
  useEffect(() => {
    getLanguages().then(setLangs, () => {});
  }, []);
  const options = langs.some((l) => l.code === lang) ? langs : [{ code: lang, name: languageName(lang) }, ...langs];
  return (
    <label className="row between">
      <span>Metadata language</span>
      <span className="select-wrap compact-select">
        <select
          value={lang}
          onChange={(e) => {
            setLanguage(e.target.value);
            setLangState(e.target.value);
            toast(`Titles and details will show in ${languageName(e.target.value)}`);
            refreshLibrary({ force: true });
          }}
        >
          {options.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}

function NotifySetting() {
  const [on, setOn] = useState(getNotifPref);
  const supported = notificationPermission() !== 'unsupported';
  return (
    <div className="stack tight-stack">
      <label className="row between">
        <span>Notify me about new episodes, releases & people I follow</span>
        <input
          type="checkbox"
          checked={on}
          disabled={!supported}
          onChange={async (e) => {
            const want = e.target.checked;
            if (want) {
              const granted = await requestNotificationPermission();
              if (!granted) {
                toast(
                  notificationPermission() === 'denied'
                    ? "Notifications are blocked for this site. Allow them in your browser's site settings."
                    : "Couldn't enable notifications",
                );
                return;
              }
            }
            setNotifPref(want);
            setOn(want);
          }}
        />
      </label>
      <p className="muted small">
        {supported
          ? "Only while Watchlog is open in a tab or running as an installed app — there's no server here to push a notification once it's fully closed."
          : "Your browser doesn't support notifications."}
      </p>
    </div>
  );
}

/** "Version 2026-12-07 18:30 · 35b3404" + Check for updates. */
function VersionInfo() {
  const [state, setState] = useState<'idle' | 'checking' | 'latest' | 'updating' | 'unavailable'>('idle');
  return (
    <div className="version-info">
      <span className="faint small">Version {versionLabel()}</span>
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
      {state === 'unavailable' && <span className="muted small">Couldn't reach the website to check. Try again when you're online.</span>}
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
  const [section, setSection] = useStoredChoice<ProfileSection>('watchlog.profileSection', SECTIONS.map((s) => s.id), 'backup');

  const stats = useMemo(() => {
    let episodesWatched = 0;
    let tvMinutesWatched = 0;
    for (const [id, eps] of Object.entries(watched)) {
      const n = Object.keys(eps).length;
      episodesWatched += n;
      tvMinutesWatched += n * (shows[+id]?.runtime || DEFAULT_EPISODE_MIN);
    }
    // "Left to watch" only counts shows you're actively watching, same scope the old queue stat used
    // (a huge plan-to-watch backlog shouldn't swamp the ring for a show you've barely started).
    let episodesRemaining = 0;
    let tvMinutesRemaining = 0;
    for (const s of Object.values(shows)) {
      if (s.status !== 'watching') continue;
      const remaining = progress(s, watched[s.id]).remaining;
      episodesRemaining += remaining;
      tvMinutesRemaining += minutesFor(s, remaining);
    }
    const seenMovies = Object.values(movies).filter((m) => m.status === 'watched');
    const watchlistMovies = Object.values(movies).filter((m) => m.status === 'watchlist');
    const movieMinutesWatched = seenMovies.reduce((sum, m) => sum + (m.runtime || DEFAULT_MOVIE_MIN), 0);
    const movieMinutesRemaining = watchlistMovies.reduce((sum, m) => sum + (m.runtime || DEFAULT_MOVIE_MIN), 0);
    return {
      shows: Object.keys(shows).length,
      episodes: { done: episodesWatched, total: episodesWatched + episodesRemaining },
      movies: { done: seenMovies.length, total: seenMovies.length + watchlistMovies.length },
      tvTime: { done: tvMinutesWatched, total: tvMinutesWatched + tvMinutesRemaining },
      movieTime: { done: movieMinutesWatched, total: movieMinutesWatched + movieMinutesRemaining },
    };
  }, [shows, movies, watched]);

  const importBackup = async (file?: File) => {
    if (file) await importBackupFile(file);
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <>
      <PageHeader title="Profile" hideTitle>
        {/* On PC the theme button sits in the bottom-left corner instead */}
        <span className="theme-header">
          <ThemeSwitcher />
        </span>
      </PageHeader>

      <div className="stat-grid">
        <RingStat done={stats.episodes.done} total={stats.episodes.total} label="Episodes" />
        <RingStat done={stats.movies.done} total={stats.movies.total} label="Movies" />
        <RingStat done={stats.tvTime.done} total={stats.tvTime.total} label="TV time" fmt={fmtDuration} />
        <RingStat done={stats.movieTime.done} total={stats.movieTime.total} label="Movie time" fmt={fmtDuration} />
      </div>

      <div className="profile-layout">
        <nav className="profile-tabs-mobile">
          <Tabs value={section} onChange={setSection} tabs={SECTIONS.map((s) => ({ id: s.id, label: s.label }))} />
        </nav>
        <nav className="profile-nav">
          {SECTIONS.map((s) => (
            <button key={s.id} className={section === s.id ? 'active' : ''} onClick={() => setSection(s.id)}>
              <Icon name={s.icon} size={18} />
              {s.label}
            </button>
          ))}
        </nav>

        <div className="profile-content">
          {section === 'backup' && (
            <>
              <h2 className="section">Sync & import</h2>
              <div className="panel">
                <button className="btn primary block sync-btn" onClick={() => go('/sync')}>
                  <Icon name="qr" size={18} /> Sync with another device
                </button>
                <p className="muted small">Scan a QR code to copy everything between your phone and computer.</p>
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
                <button className="btn block" onClick={() => go('/import/imdb')}>
                  Import ratings/watchlist from IMDb
                </button>
                {toFix > 0 && (
                  <button className="btn block fix-btn" onClick={() => go('/fix')}>
                    Fix unmatched imports <span className="tab-count">{toFix}</span>
                  </button>
                )}
                <p className="muted small">
                  Your data is stored only in this browser, so back it up now and then. Importing a backup{' '}
                  <b>merges</b> it with what's already here.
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
                  {!canShare && (
                    <button
                      className="btn grow"
                      onClick={() => {
                        emailBackup();
                        setBackupTick((x) => x + 1);
                      }}
                    >
                      <Icon name="mail" size={18} /> Email backup
                    </button>
                  )}
                  <button className="btn grow" onClick={() => fileRef.current?.click()}>
                    Import backup
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".json,application/json"
                    hidden
                    onChange={(e) => importBackup(e.target.files?.[0])}
                  />
                </div>
                <p className="faint small drop-tip">Tip: on a computer you can also drag a backup file anywhere onto this window.</p>
                <div className="export-block">
                  <p className="muted small">
                    <b>Export</b> as a spreadsheet (opens in Excel, Google Sheets, Numbers), or your watched movies for
                    Letterboxd's importer.
                  </p>
                  <div className="row wrap">
                    <button className="btn small grow" onClick={downloadLibraryCsv}>
                      Library (CSV)
                    </button>
                    <button className="btn small grow" onClick={downloadHistoryCsv}>
                      Watch history (CSV)
                    </button>
                    <button
                      className="btn small grow"
                      onClick={() => {
                        const n = downloadLetterboxdCsv();
                        toast(
                          n ? `Saved ${n} movies. Upload the file at letterboxd.com/import` : 'No watched movies to export yet',
                          undefined,
                          6000,
                        );
                      }}
                    >
                      For Letterboxd
                    </button>
                  </div>
                </div>
              </div>

              <h2 className="section">Auto-backup folder</h2>
              <div className="panel">
                <FolderSyncSetting />
              </div>
            </>
          )}

          {section === 'lists' && (
            <>
              <h2 className="section">Lists</h2>
              <div className="panel">
                <ListManager />
              </div>
              <h2 className="section">Following</h2>
              <div className="panel">
                <FollowedPeople />
              </div>
            </>
          )}

          {section === 'streaming' && (
            <div className="panel">
              <MyServicesPicker />
            </div>
          )}

          {section === 'settings' && (
            <div className="panel">
              <ThemeSetting />
              <RegionSetting />
              <LanguageSetting />
              <p className="muted small">
                Shows and movies you reopen pick up the new language right away; the rest of your library catches up as it
                refreshes in the background.
              </p>
              <NotifySetting />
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
            </div>
          )}
        </div>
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
