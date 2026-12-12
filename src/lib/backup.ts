import { exportBackup, parseBackup, pickData, useStore } from '../store';
import type { AppData } from '../types';
import { toast } from './toast';
import { DAY, downloadText, errMsg, plural, todayStr } from './util';

const LAST_KEY = 'watchlog.lastBackup';
const SINCE_KEY = 'watchlog.backupNagSince';
const SNOOZE_KEY = 'watchlog.backupSnooze';

/** Remind after this many days without a backup. */
export const BACKUP_REMIND_DAYS = 30;

const readNum = (k: string) => Number(localStorage.getItem(k)) || 0;

export function lastBackupAt() {
  return readNum(LAST_KEY);
}

export function markBackedUp() {
  localStorage.setItem(LAST_KEY, String(Date.now()));
  localStorage.removeItem(SNOOZE_KEY);
}

/** "Later" on the reminder: ask again in a week. */
export function snoozeBackupReminder() {
  localStorage.setItem(SNOOZE_KEY, String(Date.now()));
}

/**
 * True when there's data worth protecting and it hasn't been backed up for a month.
 * For a library that was never backed up, the month counts from when it was first seen with data.
 */
export function needsBackupReminder(hasData: boolean, now = Date.now()) {
  if (!hasData) return false;
  let since = lastBackupAt();
  if (!since) {
    since = readNum(SINCE_KEY);
    if (!since) {
      localStorage.setItem(SINCE_KEY, String(now));
      return false;
    }
  }
  if (now - since < BACKUP_REMIND_DAYS * DAY) return false;
  return now - readNum(SNOOZE_KEY) > 7 * DAY;
}

const fileName = () => `watchlog-backup-${todayStr()}.json`;

export function downloadBackup() {
  downloadText(fileName(), exportBackup());
  markBackedUp();
  toast('Backup downloaded');
}

/**
 * For browsers that can't share files (Firefox, desktop/Android: it only accepts text/links, not
 * files, via navigator.share). The backup downloads, then a pre-filled email draft opens — the
 * one step a web page genuinely can't do itself is attach the file for you.
 */
export function emailBackup() {
  const name = fileName();
  downloadBackup();
  const body = `Your Watchlog backup (${name}) just downloaded to this device. Attach it from your Downloads folder before sending.`;
  window.location.href = `mailto:?subject=${encodeURIComponent('Watchlog backup')}&body=${encodeURIComponent(body)}`;
}

/** The phone's share sheet can send files (AirDrop, email, Drive...). Desktop browsers mostly can't. */
export function canShareFiles() {
  try {
    const f = new File(['{}'], 'test.json', { type: 'application/json' });
    return !!navigator.canShare?.({ files: [f] });
  } catch {
    return false;
  }
}

export async function shareBackup() {
  const file = new File([exportBackup()], fileName(), { type: 'application/json' });
  try {
    await navigator.share({ files: [file], title: 'Watchlog backup' });
    markBackedUp();
    toast('Backup shared');
  } catch (e) {
    // Closing the share sheet isn't an error.
    if ((e as Error)?.name !== 'AbortError') toast(`Couldn't share: ${errMsg(e)}`);
  }
}

/** Merge a backup file into this device's data, with an Undo that puts everything back. */
export async function importBackupFile(file: File) {
  try {
    const data = parseBackup(await file.text());
    const s = useStore.getState();
    const before: AppData = pickData(s);
    s.merge(data);
    toast(
      `Backup merged: ${plural(Object.keys(data.shows).length, 'show')}, ${plural(Object.keys(data.movies).length, 'movie')}`,
      { label: 'Undo', run: () => useStore.getState().replaceAll(before) },
      8000,
    );
    return true;
  } catch (e) {
    toast(`Import failed: ${errMsg(e)}`, undefined, 6000);
    return false;
  }
}
