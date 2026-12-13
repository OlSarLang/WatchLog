import type { TrackedShow } from '../types';
import { fmtEp } from './episodes';
import { img, type PersonCredit } from './tmdb';
import { go } from './router';

/**
 * Opt-in local notifications for new episodes. This is NOT real push: there's no server, so it
 * only fires while the app is open somewhere (a tab, or an installed PWA that's running) and the
 * background refresh happens to run and spot a new episode. It can't wake a fully closed app.
 */
const NOTIF_KEY = 'watchlog.notifyNewEpisodes';

export function getNotifPref(): boolean {
  return localStorage.getItem(NOTIF_KEY) === '1';
}
export function setNotifPref(on: boolean) {
  localStorage.setItem(NOTIF_KEY, on ? '1' : '0');
}

export function notificationsSupported() {
  return typeof Notification !== 'undefined';
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  return notificationsSupported() ? Notification.permission : 'unsupported';
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!notificationsSupported()) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

export function notifyNewEpisode(show: TrackedShow) {
  if (!getNotifPref() || !notificationsSupported() || Notification.permission !== 'granted' || !show.lastAired) return;
  try {
    const n = new Notification(`New episode: ${show.name}`, {
      body: `${fmtEp(show.lastAired.season, show.lastAired.episode)}${show.lastAired.name ? ` · ${show.lastAired.name}` : ''} is out`,
      icon: img(show.posterPath, 'w92'),
      tag: `watchlog-show-${show.id}`,
    });
    n.onclick = () => {
      window.focus();
      go(`/show/${show.id}`);
      n.close();
    };
  } catch {
    /* some browsers throw if permission was revoked mid-session; ignore */
  }
}

/** A show you marked Finished or Dropped got an unexpected new episode, or just had a next episode/season scheduled. */
export function notifyRenewed(show: TrackedShow) {
  if (!getNotifPref() || !notificationsSupported() || Notification.permission !== 'granted') return;
  const next = show.nextToAir;
  const last = show.lastAired;
  const body = next
    ? `${fmtEp(next.season, next.episode)}${next.name ? ` · ${next.name}` : ''} is coming`
    : last
      ? `${fmtEp(last.season, last.episode)}${last.name ? ` · ${last.name}` : ''} is out`
      : 'New episodes are coming';
  try {
    const n = new Notification(`${show.name} is back`, {
      body,
      icon: img(show.posterPath, 'w92'),
      tag: `watchlog-renewed-${show.id}`,
    });
    n.onclick = () => {
      window.focus();
      go(`/show/${show.id}`);
      n.close();
    };
  } catch {
    /* ignore */
  }
}

// Release-day notifications are one-shot (the date doesn't change, only "today" catches up to it),
// so a small persisted set tracks which movie+kind combos were already told about.
const RELEASED_KEY = 'watchlog.notifiedReleases';
function notifiedReleaseKeys(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(RELEASED_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}
function markReleaseNotified(key: string) {
  const s = notifiedReleaseKeys();
  s.add(key);
  localStorage.setItem(RELEASED_KEY, JSON.stringify([...s]));
}

/** A watchlist movie's cinema, digital or general release date is today. Fires once per movie+kind. */
export function notifyReleased(id: number, title: string, posterPath: string | null, kind: string, label: string) {
  if (!getNotifPref() || !notificationsSupported() || Notification.permission !== 'granted') return;
  const key = `movie-${id}-${kind}`;
  if (notifiedReleaseKeys().has(key)) return;
  try {
    const n = new Notification(`Out today: ${title}`, {
      body: label,
      icon: img(posterPath, 'w92'),
      tag: `watchlog-release-${key}`,
    });
    n.onclick = () => {
      window.focus();
      go(`/movie/${id}`);
      n.close();
    };
    markReleaseNotified(key);
  } catch {
    /* ignore */
  }
}

/** A followed person has a new credit that wasn't in their filmography when you started following them. */
export function notifyNewCredit(person: { id: number; name: string; profilePath: string | null }, credit: PersonCredit) {
  if (!getNotifPref() || !notificationsSupported() || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(`${person.name}: new project announced`, {
      body: credit.title,
      icon: img(person.profilePath, 'w92'),
      tag: `watchlog-person-${person.id}-${credit.kind}-${credit.id}`,
    });
    n.onclick = () => {
      window.focus();
      go(`/${credit.kind === 'tv' ? 'show' : 'movie'}/${credit.id}`);
      n.close();
    };
  } catch {
    /* ignore */
  }
}

/** A watchlist movie or plan-to-watch show just became streamable on one of "my services". */
export function notifyAvailable(kind: 'tv' | 'movie', id: number, title: string, posterPath: string | null) {
  if (!getNotifPref() || !notificationsSupported() || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(`Now streaming: ${title}`, {
      body: 'Just became available on one of your streaming services',
      icon: img(posterPath, 'w92'),
      tag: `watchlog-avail-${kind}-${id}`,
    });
    n.onclick = () => {
      window.focus();
      go(`/${kind}/${id}`);
      n.close();
    };
  } catch {
    /* ignore */
  }
}
