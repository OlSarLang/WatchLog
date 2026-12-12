import type { TrackedShow } from '../types';
import { fmtEp } from './episodes';
import { img } from './tmdb';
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
