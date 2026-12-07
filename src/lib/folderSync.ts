/**
 * Auto-backup to a folder you pick (e.g. inside OneDrive or Dropbox), which also keeps every copy
 * of the app on this computer in sync: the GitHub site, localhost, the installed app...
 *
 * How it works:
 *  - Every change is written to "watchlog-sync.json" in that folder (a normal backup file).
 *  - When the app opens or gets focus, it checks whether another copy changed the file since this
 *    copy last read or wrote it. If so, the file is loaded. If this copy also has unsaved changes,
 *    the two are merged instead, so nothing is lost.
 *  - Once a day a dated copy goes into a "Watchlog history" subfolder (the last 14 are kept), in
 *    case something goes wrong.
 *
 * Uses the File System Access API: Chrome and Edge on a computer. The folder handle is kept in
 * IndexedDB; browsers may ask for permission again after a restart (a one-tap "Allow").
 */
import { create } from 'zustand';
import { del, get, set } from 'idb-keyval';
import { exportBackup, mergeData, parseBackup, useStore } from '../store';
import type { AppData } from '../types';
import { markBackedUp } from './backup';
import { errMsg, todayStr } from './util';

const HANDLE_KEY = 'watchlog.syncDir';
const SEEN_KEY = 'watchlog.sync.seen'; // lastModified of the file when this copy last read/wrote it
const DIRTY_KEY = 'watchlog.sync.dirty'; // this copy has changes the file doesn't have yet
const FILE = 'watchlog-sync.json';
const HISTORY_DIR = 'Watchlog history';
const KEEP_HISTORY = 14;
const WRITE_DELAY = 1500;

// Minimal typings: these APIs aren't in every TypeScript DOM lib yet.
type PermState = 'granted' | 'denied' | 'prompt';
interface DirHandle extends FileSystemDirectoryHandle {
  queryPermission(o: { mode: 'readwrite' }): Promise<PermState>;
  requestPermission(o: { mode: 'readwrite' }): Promise<PermState>;
}
type Picker = (o?: { id?: string; mode?: 'readwrite'; startIn?: string }) => Promise<DirHandle>;

export type SyncStatus = 'unsupported' | 'off' | 'needs-permission' | 'on' | 'error';

interface SyncState {
  status: SyncStatus;
  folder: string;
  lastSaved: number;
  error: string;
}

export const useSync = create<SyncState>(() => ({
  status: supported() ? 'off' : 'unsupported',
  folder: '',
  lastSaved: 0,
  error: '',
}));

export function supported() {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

let dir: DirHandle | null = null;
let unsubscribe: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let applyingRemote = false;
let busy: Promise<void> = Promise.resolve();

const dataOf = (): AppData => {
  const s = useStore.getState();
  return { shows: s.shows, movies: s.movies, watched: s.watched, ratings: s.ratings, lists: s.lists };
};
const isDirty = () => localStorage.getItem(DIRTY_KEY) === '1';
const setDirty = (v: boolean) => (v ? localStorage.setItem(DIRTY_KEY, '1') : localStorage.removeItem(DIRTY_KEY));

/** Run sync steps one at a time so a write and a check never overlap. */
function serial(fn: () => Promise<void>) {
  busy = busy.then(fn, fn).catch((e) => {
    useSync.setState({ status: 'error', error: errMsg(e) });
  });
  return busy;
}

async function readFile(): Promise<{ modified: number; text: string } | null> {
  try {
    const fh = await dir!.getFileHandle(FILE);
    const f = await fh.getFile();
    return { modified: f.lastModified, text: await f.text() };
  } catch (e) {
    if ((e as DOMException)?.name === 'NotFoundError') return null;
    throw e;
  }
}

async function writeText(folder: FileSystemDirectoryHandle, name: string, text: string) {
  const fh = await folder.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
  return (await fh.getFile()).lastModified;
}

async function writeNow() {
  if (!dir) return;
  const text = exportBackup();
  const modified = await writeText(dir, FILE, text);
  localStorage.setItem(SEEN_KEY, String(modified));
  setDirty(false);
  markBackedUp();
  useSync.setState({ status: 'on', lastSaved: Date.now(), error: '' });
  await saveDailyCopy(text);
}

async function saveDailyCopy(text: string) {
  try {
    const hist = await dir!.getDirectoryHandle(HISTORY_DIR, { create: true });
    const name = `watchlog-${todayStr()}.json`;
    await writeText(hist, name, text);
    const names: string[] = [];
    for await (const h of hist.values()) if (h.kind === 'file' && /^watchlog-\d{4}-\d\d-\d\d\.json$/.test(h.name)) names.push(h.name);
    names.sort().reverse();
    for (const old of names.slice(KEEP_HISTORY)) await hist.removeEntry(old);
  } catch {
    /* the history copy is a bonus; never fail the real save over it */
  }
}

function replaceLocal(data: AppData) {
  applyingRemote = true;
  try {
    useStore.getState().replaceAll(data);
  } finally {
    applyingRemote = false;
  }
}

/** Bring this copy and the file together. */
async function reconcile() {
  if (!dir) return;
  const remote = await readFile();
  const seen = localStorage.getItem(SEEN_KEY);
  if (!remote) {
    await writeNow(); // new, empty folder: start the file from this copy
    return;
  }
  const changedElsewhere = String(remote.modified) !== seen;
  if (!changedElsewhere) {
    if (isDirty()) await writeNow();
    else useSync.setState({ status: 'on', error: '' });
    return;
  }
  const theirs = parseBackup(remote.text);
  if (isDirty() || !seen) {
    // Both sides changed (or this copy has never used this folder): merge so nothing is lost.
    replaceLocal(mergeData(dataOf(), theirs));
    await writeNow();
  } else {
    replaceLocal(theirs);
    localStorage.setItem(SEEN_KEY, String(remote.modified));
    useSync.setState({ status: 'on', error: '' });
  }
}

const onFocus = () => {
  if (document.visibilityState === 'visible' && useSync.getState().status === 'on') serial(reconcile);
};

function startWatching() {
  if (unsubscribe) return;
  // Any change to the library: remember it and save it shortly after.
  unsubscribe = useStore.subscribe((s, prev) => {
    if (applyingRemote) return;
    if (s.shows === prev.shows && s.movies === prev.movies && s.watched === prev.watched && s.ratings === prev.ratings && s.lists === prev.lists) return;
    setDirty(true);
    if (useSync.getState().status !== 'on') return;
    clearTimeout(timer);
    timer = setTimeout(() => serial(writeNow), WRITE_DELAY);
  });
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onFocus);
  // Save pending changes when the window closes.
  window.addEventListener('pagehide', () => {
    if (timer && isDirty() && useSync.getState().status === 'on') serial(writeNow);
  });
}

async function connect(handle: DirHandle) {
  dir = handle;
  useSync.setState({ folder: handle.name });
  await serial(reconcile);
  startWatching();
}

/** Call once after the library has loaded from storage. */
export async function initFolderSync() {
  if (!supported()) return;
  const handle = await get<DirHandle>(HANDLE_KEY).catch(() => undefined);
  if (!handle) {
    // Track changes anyway, so a folder picked later knows this copy has data of its own.
    startWatching();
    return;
  }
  useSync.setState({ folder: handle.name });
  if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') await connect(handle);
  else {
    dir = handle;
    useSync.setState({ status: 'needs-permission' });
    startWatching();
  }
}

/** "Choose folder" button. */
export async function chooseFolder() {
  const picker = (window as unknown as { showDirectoryPicker: Picker }).showDirectoryPicker;
  let handle: DirHandle;
  try {
    handle = await picker({ id: 'watchlog', mode: 'readwrite', startIn: 'documents' });
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return false;
    throw e;
  }
  await set(HANDLE_KEY, handle);
  localStorage.removeItem(SEEN_KEY); // a new folder: merge with whatever is in it
  await connect(handle);
  return true;
}

/** "Allow" button after a browser restart (needs a tap, browsers require it). */
export async function reconnect() {
  if (!dir) return;
  if ((await dir.requestPermission({ mode: 'readwrite' })) === 'granted') await connect(dir);
}

export async function stopFolderSync() {
  clearTimeout(timer);
  await del(HANDLE_KEY);
  localStorage.removeItem(SEEN_KEY);
  dir = null;
  useSync.setState({ status: 'off', folder: '', error: '' });
}

/** Save right away (e.g. the "Save now" button). */
export const saveNow = () => serial(writeNow);

/** "Try again" after an error (e.g. the folder was moved or a cloud app locked the file). */
export async function retryFolderSync() {
  if (dir) await connect(dir);
}
