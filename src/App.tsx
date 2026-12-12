import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from './store';
import { getApiKey } from './lib/tmdb';
import { refreshLibrary } from './lib/refresh';
import { go, useRoute, type RouteName } from './lib/router';
import { BottomNav, KeyForm, Spinner, Toaster } from './components/ui';
import { ErrorBoundary } from './components/ErrorBoundary';
import { UpNextPage } from './pages/UpNext';
import { UpcomingPage } from './pages/Upcoming';
import { MoviesPage, ShowsPage } from './pages/Library';
import { SearchPage } from './pages/Search';
import { ShowPage } from './pages/ShowDetail';
import { MoviePage } from './pages/MovieDetail';
import { ProfilePage } from './pages/Profile';
import { ImportPage } from './pages/Import';
import { McuPage } from './pages/Mcu';
import { DiscoverPage } from './pages/Discover';
import { PersonPage } from './pages/Person';
import { FixImportsPage } from './pages/FixImports';
import { HistoryPage } from './pages/History';
import { SyncPage } from './pages/Sync';
import { DropImport } from './components/Backup';
import { FolderSyncBar } from './components/FolderSync';
import { initFolderSync } from './lib/folderSync';

const TAB_ROUTES: RouteName[] = ['upnext', 'upcoming', 'shows', 'movies', 'mcu', 'discover', 'profile'];

/** Remember scroll position per tab, so going back to a list lands where you were. */
function useScrollMemory(hash: string, isTab: boolean) {
  const positions = useRef(new Map<string, number>());
  const current = useRef(hash);
  useEffect(() => {
    history.scrollRestoration = 'manual';
    const onScroll = () => positions.current.set(current.current, window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => {
    current.current = hash;
    window.scrollTo(0, isTab ? (positions.current.get(hash) ?? 0) : 0);
  }, [hash, isTab]);
}

function Onboarding({ onDone }: { onDone: () => void }) {
  return (
    <main className="onboarding">
      <img src="icon-192.png" alt="" width={88} height={88} className="logo" />
      <h1>Watchlog</h1>
      <p className="muted">Track your TV shows and movies. No account needed, and your data stays on your device.</p>
      <div className="panel">
        <p>
          Show and movie info comes from TMDB. You'll need a free <b>TMDB API key</b>:
        </p>
        <ol className="tight">
          <li>
            Create a free account on{' '}
            <a className="link" href="https://www.themoviedb.org/signup" target="_blank" rel="noreferrer">
              themoviedb.org
            </a>
          </li>
          <li>
            Open{' '}
            <a className="link" href="https://www.themoviedb.org/settings/api" target="_blank" rel="noreferrer">
              Settings → API
            </a>{' '}
            and request a key (choose "Developer" and say it's for personal use)
          </li>
          <li>Copy the "API Key" or "API Read Access Token" and paste it below</li>
        </ol>
        <KeyForm onSaved={onDone} />
      </div>
      <div className="panel onboarding-sync">
        <p>
          <b>Already use Watchlog on another device?</b> Copy everything over from it, TMDB key included.
        </p>
        <button className="btn block" onClick={() => go('/sync')}>
          Sync from another device
        </button>
      </div>
    </main>
  );
}

export default function App() {
  const hydrated = useStore((s) => s.hydrated);
  const route = useRoute();
  const [hasKey, setHasKey] = useState(() => !!getApiKey());
  const isTab = TAB_ROUTES.includes(route.name);
  // The MCU and Discover pages live under Shows/Movies, so keep that bottom tab highlighted while open.
  const mcuFrom = route.param === 'tv' || route.param === 'movie' ? route.param : undefined;
  const activeTab =
    route.name === 'mcu' || route.name === 'discover' ? (mcuFrom === 'tv' ? 'shows' : 'movies') : route.name;
  useScrollMemory(route.hash, isTab);

  useEffect(() => {
    // Ask the browser not to evict our data under storage pressure.
    navigator.storage?.persist?.().catch(() => {});
  }, []);

  useEffect(() => {
    // Load from / start saving to the auto-backup folder, if one is set up.
    if (hydrated) initFolderSync().catch(() => {});
  }, [hydrated]);

  useEffect(() => {
    if (!hydrated || !hasKey) return;
    refreshLibrary();
    const onVisible = () => document.visibilityState === 'visible' && refreshLibrary();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [hydrated, hasKey]);

  if (!hydrated) {
    return (
      <div className="boot">
        <Spinner />
      </div>
    );
  }
  if (!hasKey) {
    if (route.name !== 'sync') return <Onboarding onDone={() => setHasKey(true)} />;
    return (
      <>
        <main>
          <SyncPage key={route.param} code={route.param} onboarding onKey={() => setHasKey(true)} />
        </main>
        <Toaster />
      </>
    );
  }

  let page;
  switch (route.name) {
    case 'upcoming':
      page = <UpcomingPage />;
      break;
    case 'shows':
      page = <ShowsPage />;
      break;
    case 'movies':
      page = <MoviesPage />;
      break;
    case 'profile':
      page = <ProfilePage />;
      break;
    case 'mcu':
      page = <McuPage key={route.param} from={mcuFrom} />;
      break;
    case 'discover':
      page = <DiscoverPage key={route.param} from={mcuFrom} />;
      break;
    case 'search':
      page = <SearchPage />;
      break;
    case 'import':
      page = (
        <ImportPage
          key={route.param}
          source={route.param === 'trakt' || route.param === 'letterboxd' || route.param === 'imdb' ? route.param : 'tvtime'}
        />
      );
      break;
    case 'show':
      page = <ShowPage key={route.id} id={route.id!} />;
      break;
    case 'movie':
      page = <MoviePage key={route.id} id={route.id!} />;
      break;
    case 'fix':
      page = <FixImportsPage />;
      break;
    case 'sync':
      page = <SyncPage key={route.param} code={route.param} />;
      break;
    case 'history':
      page = <HistoryPage />;
      break;
    case 'person':
      page = <PersonPage key={route.id} id={route.id!} />;
      break;
    default:
      page = <UpNextPage />;
  }

  return (
    <>
      <main>
        <FolderSyncBar />
        <ErrorBoundary resetKey={route.hash}>{page}</ErrorBoundary>
      </main>
      <BottomNav active={activeTab} />
      <Toaster />
      <DropImport />
    </>
  );
}
