import { registerSW } from 'virtual:pwa-register';
import { toast } from './toast';
import { todayStr } from './util';

/**
 * App updates. The service worker fetches a new version in the background whenever the app loads.
 * But a page that stays open (phones keep browser tabs for days) keeps running the old code even
 * after the new version is downloaded. So we also compare the running version with version.json on
 * the website: when they differ, get the new service worker in place and reload into it.
 */
let registration: ServiceWorkerRegistration | undefined;
let lastCheck = 0;
const AUTO_CHECK_EVERY = 60 * 60_000;

export function initUpdates() {
  registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      registration = reg;
    },
  });
  if (import.meta.env.DEV) return;
  lastCheck = Date.now();
  setTimeout(autoCheck, 15_000);
  // Coming back to a tab that's been open a while: look for a newer version.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastCheck > AUTO_CHECK_EVERY) autoCheck();
  });
}

/** The version live on the website, or null when it can't be checked (offline, dev server). */
async function liveVersion(): Promise<string | null> {
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const j = (await res.json()) as { version?: unknown };
    return typeof j.version === 'string' ? j.version : null;
  } catch {
    return null;
  }
}

/** Make sure the newest service worker (with the new files) is active, then reload into it. */
async function installAndReload() {
  const reg = registration;
  if (reg) {
    await reg.update().catch(() => {});
    const worker = reg.installing ?? reg.waiting;
    if (worker && worker.state !== 'activated') {
      await new Promise<void>((resolve) => {
        worker.addEventListener('statechange', () => {
          if (worker.state === 'activated' || worker.state === 'redundant') resolve();
        });
        setTimeout(resolve, 20_000);
      });
    }
  }
  location.reload();
}

async function autoCheck() {
  lastCheck = Date.now();
  const live = await liveVersion();
  if (live && live !== __APP_VERSION__) {
    toast('A new version of Watchlog is ready', { label: 'Update', run: () => void installAndReload() }, 15_000);
  }
}

export type UpdateResult = 'updating' | 'latest' | 'unavailable';

export async function checkForUpdate(): Promise<UpdateResult> {
  lastCheck = Date.now();
  const live = await liveVersion();
  if (!live) return 'unavailable';
  if (live === __APP_VERSION__) return 'latest';
  void installAndReload();
  return 'updating';
}

/** "2026-12-07T22:06Z · afa0aa9" -> "2026-12-07 23:06 · afa0aa9" in your own time zone. */
export function versionLabel(v: string = __APP_VERSION__) {
  const [when, sha] = v.split(' · ');
  const d = new Date(when);
  if (!when.endsWith('Z') || isNaN(d.getTime())) return v;
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${todayStr(d)} ${time}${sha ? ` · ${sha}` : ''}`;
}
