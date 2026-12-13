/**
 * Sync two devices directly (phone <-> PC) with a short pairing code / QR code.
 *
 * One device "hosts" (shows the QR), the other "joins" (scans it). They find each other through
 * PeerJS's free matchmaking server, which only passes connection details. The library itself goes
 * straight between the devices over WebRTC.
 *
 * Protocol (both sides send `hello` first):
 *   guest -> host: its whole library (+ its TMDB key if the host has none)
 *   host:          merges it into its own library and saves
 *   host -> guest: the merged library (+ its TMDB key if the guest has none)
 *   guest:         saves it, says `bye`
 * Afterwards both devices have the same library.
 */
import type { DataConnection, Peer as PeerType } from 'peerjs';
import { emptyData, mergeData, pickData, useStore } from '../store';
import type { AppData } from '../types';
import { getApiKey, setApiKey } from './tmdb';

const PREFIX = 'watchlog-';
const RESYNC_PREFIX = 'watchlog-r-';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
const CODE_LEN = 6;
const CHUNK = 16000; // below PeerJS's own chunk size, so each piece goes as one message
const HOST_TIMEOUT = 10 * 60_000;
const EXCHANGE_TIMEOUT = 90_000;
const RESYNC_TIMEOUT = 2 * 60_000;

// ---------- remembered devices (for one-tap resync, no QR) ----------

const DEVICE_ID_KEY = 'watchlog.deviceId';
const DEVICE_NAME_KEY = 'watchlog.deviceName';
const PAIRED_KEY = 'watchlog.pairedDevices';

export interface RememberedDevice {
  id: string;
  name: string;
  lastSyncedAt: number;
}

/** A random id for this device, made once and kept forever (unlike the pairing code, which is one-use). */
export function getDeviceId(): string {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => ALPHABET[b % ALPHABET.length]).join('');
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

const guessDeviceName = () => (/iPhone|iPad|Android/.test(navigator.userAgent) ? 'My phone' : 'My computer');

export function getDeviceName(): string {
  return localStorage.getItem(DEVICE_NAME_KEY) || guessDeviceName();
}
export function setDeviceName(name: string) {
  localStorage.setItem(DEVICE_NAME_KEY, name.trim() || guessDeviceName());
}

export function listDevices(): RememberedDevice[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PAIRED_KEY) ?? '[]');
    return Array.isArray(raw) ? [...raw].sort((a, b) => b.lastSyncedAt - a.lastSyncedAt) : [];
  } catch {
    return [];
  }
}

function rememberDevice(id: string, name: string) {
  if (id === getDeviceId()) return;
  const list = listDevices().filter((d) => d.id !== id);
  list.push({ id, name, lastSyncedAt: Date.now() });
  localStorage.setItem(PAIRED_KEY, JSON.stringify(list));
}

export function forgetDevice(id: string) {
  localStorage.setItem(PAIRED_KEY, JSON.stringify(listDevices().filter((d) => d.id !== id)));
}

export function renameDevice(id: string, name: string) {
  const list = listDevices();
  const d = list.find((x) => x.id === id);
  if (!d || !name.trim()) return;
  d.name = name.trim();
  localStorage.setItem(PAIRED_KEY, JSON.stringify(list));
}

export type SyncPhase = 'starting' | 'waiting' | 'connecting' | 'syncing' | 'done' | 'error';

export interface SyncSummary {
  shows: number;
  movies: number;
  episodes: number;
  other: number; // ratings, lists, notes, pause points
  gotKey: boolean;
  before: AppData; // for Undo
}

export interface SyncState {
  phase: SyncPhase;
  code?: string;
  error?: string;
  /** Technical details for a failed connection (app version, network addresses tried). */
  details?: string;
  /** The devices found each other but couldn't connect directly: show how to stop the computer hiding its address. */
  addressTip?: boolean;
  summary?: SyncSummary;
}

type Msg =
  | { t: 'hello'; app: 'watchlog'; v: 1; hasKey: boolean; id: string; name: string }
  | { t: 'chunk'; i: number; n: number; z: boolean; b: ArrayBuffer }
  | { t: 'bye' };

interface Payload {
  data: AppData;
  key?: string;
}

export function makeCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LEN));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** Pull a pairing code out of whatever was scanned or typed (a full sync link or just the code). */
export function parseCode(text: string): string | null {
  const t = text.trim().toUpperCase();
  const m = t.match(/#\/SYNC\/([A-Z0-9]+)/) ?? t.replace(/[\s-]/g, '').match(/^([A-Z0-9]+)$/);
  const code = m?.[1];
  return code && code.length === CODE_LEN && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

export function syncLink(code: string) {
  return `${location.origin}${location.pathname}#/sync/${code}`;
}

// ---------- encoding ----------

async function pipe(bytes: Uint8Array, stream: GenericTransformStream) {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream as TransformStream<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function encode(p: Payload): Promise<{ z: boolean; bytes: Uint8Array }> {
  const raw = new TextEncoder().encode(JSON.stringify(p));
  if (typeof CompressionStream === 'undefined') return { z: false, bytes: raw };
  return { z: true, bytes: await pipe(raw, new CompressionStream('gzip')) };
}

export async function decode(bytes: Uint8Array, z: boolean): Promise<Payload> {
  const raw = z ? await pipe(bytes, new DecompressionStream('gzip')) : bytes;
  const p = JSON.parse(new TextDecoder().decode(raw)) as Payload;
  if (!p || typeof p !== 'object' || !p.data || typeof p.data.shows !== 'object') throw new Error('Got something that isn’t a Watchlog library');
  return p;
}

export function toChunks(bytes: Uint8Array, z: boolean): Msg[] {
  const n = Math.max(1, Math.ceil(bytes.length / CHUNK));
  return Array.from({ length: n }, (_, i) => ({
    t: 'chunk' as const,
    i,
    n,
    z,
    b: bytes.slice(i * CHUNK, (i + 1) * CHUNK).buffer,
  }));
}

/** Collects chunks; returns the whole message once the last one arrives. */
export function chunkCollector() {
  let parts: Uint8Array[] = [];
  return (m: Extract<Msg, { t: 'chunk' }>): { bytes: Uint8Array; z: boolean } | null => {
    if (m.i === 0) parts = [];
    parts[m.i] = new Uint8Array(m.b);
    if (parts.filter(Boolean).length < m.n) return null;
    const total = parts.reduce((a, p) => a + p.length, 0);
    const bytes = new Uint8Array(total);
    let off = 0;
    for (const p of parts) {
      bytes.set(p, off);
      off += p.length;
    }
    parts = [];
    return { bytes, z: m.z };
  };
}

// ---------- applying ----------

const count = (r: Record<string, unknown> | undefined) => Object.keys(r ?? {}).length;
const countEps = (w: AppData['watched']) => Object.values(w).reduce((a, eps) => a + count(eps), 0);

/** What `after` has that `before` didn't. */
export function diffSummary(before: AppData, after: AppData) {
  return {
    shows: Math.max(0, count(after.shows) - count(before.shows)),
    movies: Math.max(0, count(after.movies) - count(before.movies)),
    episodes: Math.max(0, countEps(after.watched) - countEps(before.watched)),
    other: ['ratings', 'lists', 'notes', 'paused', 'people'].reduce(
      (a, k) => a + Math.max(0, count(after[k as keyof AppData]) - count(before[k as keyof AppData])),
      0,
    ),
  };
}

function apply(next: AppData, key: string | undefined): SyncSummary {
  const s = useStore.getState();
  const before = pickData(s);
  s.replaceAll(next);
  let gotKey = false;
  if (key && !getApiKey()) {
    setApiKey(key);
    gotKey = true;
  }
  return { ...diffSummary(before, next), gotKey, before };
}

// ---------- the exchange ----------

function runExchange(conn: DataConnection, role: 'host' | 'guest', set: (s: SyncState) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    let theirHello: Extract<Msg, { t: 'hello' }> | null = null;
    let finished = false;
    const collect = chunkCollector();
    const timer = setTimeout(() => fail(new Error('The other device stopped answering. Try again.')), EXCHANGE_TIMEOUT);

    const fail = (e: unknown) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      reject(e);
    };
    const finish = (summary: SyncSummary) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (theirHello) rememberDevice(theirHello.id, theirHello.name);
      set({ phase: 'done', summary });
      resolve();
    };
    const send = async (p: Payload) => {
      const { z, bytes } = await encode(p);
      for (const m of toChunks(bytes, z)) await conn.send(m);
    };
    const myKey = () => getApiKey() || undefined;

    conn.on('data', async (raw) => {
      try {
        const m = raw as Msg;
        if (m.t === 'hello') {
          if (m.app !== 'watchlog') throw new Error('That code belongs to something else');
          theirHello = m;
          set({ phase: 'syncing' });
          // The guest goes first.
          if (role === 'guest') await send({ data: pickData(useStore.getState()), key: m.hasKey ? undefined : myKey() });
        } else if (m.t === 'chunk') {
          const whole = collect(m);
          if (!whole) return;
          const p = await decode(whole.bytes, whole.z);
          if (role === 'host') {
            // Host keeps its own status for things both have (same as importing a backup).
            const merged = mergeData(pickData(useStore.getState()), pickData({ ...emptyData(), ...p.data }));
            const summary = apply(merged, p.key);
            await send({ data: merged, key: theirHello?.hasKey ? undefined : myKey() });
            finish(summary);
          } else {
            // Anything changed here meanwhile is folded back in; normally this is just the host's result.
            const merged = mergeData(pickData({ ...emptyData(), ...p.data }), pickData(useStore.getState()));
            const summary = apply(merged, p.key);
            await conn.send({ t: 'bye' } satisfies Msg);
            finish(summary);
            setTimeout(() => conn.close(), 500);
          }
        } else if (m.t === 'bye') {
          conn.close();
        }
      } catch (e) {
        fail(e);
      }
    });
    conn.on('close', () => fail(new Error('The other device disconnected before the sync finished')));
    conn.on('error', fail);

    const hello = () =>
      conn.send({ t: 'hello', app: 'watchlog', v: 1, hasKey: !!getApiKey(), id: getDeviceId(), name: getDeviceName() } satisfies Msg);
    if (conn.open) hello();
    else conn.on('open', hello);
  });
}

/** Pass state on, but ignore anything after the sync has finished, failed or been cancelled. */
function guarded(onState: (s: SyncState) => void) {
  let over = false;
  return {
    set: (s: SyncState) => {
      if (over) return;
      if (s.phase === 'done' || s.phase === 'error') over = true;
      onState(s);
    },
    end: () => {
      over = true;
    },
  };
}

// PeerJS's built-in relay (TURN) servers are gone, so only list working STUN servers.
const PEER_OPTS = {
  config: {
    iceServers: [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ],
  },
};

/** Hide most of an address: private ones keep their network part, public ones are just "public". */
function describeAddress(addr: string | undefined) {
  if (!addr || addr.endsWith('.local')) return 'hidden';
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(addr)) return addr.replace(/\.\d+$/, '.x');
  if (/^(fe80|fc|fd)/i.test(addr)) return 'private IPv6';
  return addr.includes(':') ? 'public IPv6' : 'public';
}

/** Keeps a snapshot of the network addresses both sides offered, to explain a failed connection. */
function watchConnection(conn: DataConnection) {
  let last = 'no connection info yet';
  const snap = async () => {
    const pc = conn.peerConnection;
    if (!pc || pc.signalingState === 'closed') return;
    try {
      const mine: string[] = [];
      const theirs: string[] = [];
      const pairs: Record<string, number> = {};
      (await pc.getStats()).forEach((r) => {
        if (r.type === 'local-candidate' || r.type === 'remote-candidate') {
          const c = `${r.candidateType} ${describeAddress(r.address ?? r.ip)} ${r.protocol}`;
          const list = r.type === 'local-candidate' ? mine : theirs;
          if (!list.includes(c)) list.push(c);
        } else if (r.type === 'candidate-pair') pairs[r.state] = (pairs[r.state] ?? 0) + 1;
      });
      last = [
        `ICE: ${pc.iceConnectionState}`,
        `This device: ${mine.join(', ') || 'none'}`,
        `Other device: ${theirs.join(', ') || 'none'}`,
        `Pairs: ${Object.entries(pairs).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}`,
      ].join('\n');
    } catch {
      // The connection was closed meanwhile; keep the last snapshot.
    }
  };
  const timer = setInterval(snap, 700);
  snap();
  return {
    details: () => `Version: ${__APP_VERSION__}\n${last}`,
    stop: () => clearInterval(timer),
  };
}

const loadPeer = () => import('peerjs').then((m) => m.Peer);

const CONNECT_FAILED = 'The devices found each other but couldn’t connect directly.';
const isConnectFailure = (e: unknown) => (e as { type?: string })?.type === 'negotiation-failed';

function errorText(e: unknown): string {
  const type = (e as { type?: string })?.type;
  if (type === 'peer-unavailable') return 'No device is showing that code. Check it, and that the other screen is still open.';
  if (type === 'negotiation-failed') return CONNECT_FAILED;
  if (type === 'webrtc') return `${CONNECT_FAILED} Check that both are on the same home network (not a guest Wi-Fi, no VPN).`;
  if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed')
    return 'Couldn’t reach the pairing server. Check your internet connection.';
  if (type === 'browser-incompatible') return 'This browser can’t do direct device sync.';
  return e instanceof Error ? e.message : String(e);
}

/** Show a code and wait for the other device. Returns a function that cancels. */
export function hostSync(onState: (s: SyncState) => void): () => void {
  const { set, end } = guarded(onState);
  let peer: PeerType | null = null;
  let cancelled = false;
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const start = async (tries: number) => {
    set({ phase: 'starting' });
    const Peer = await loadPeer();
    if (cancelled) return;
    const code = makeCode();
    const p = new Peer(PREFIX + code, PEER_OPTS);
    peer = p;
    p.on('open', () => {
      set({ phase: 'waiting', code });
      timer = setTimeout(() => {
        if (busy) return;
        set({ phase: 'error', error: 'The code expired. Make a new one.' });
        p.destroy();
      }, HOST_TIMEOUT);
    });
    p.on('connection', (conn) => {
      // One sync at a time; turn away anyone else.
      if (busy) {
        conn.on('open', () => conn.close());
        return;
      }
      busy = true;
      clearTimeout(timer);
      set({ phase: 'syncing', code });
      const watch = watchConnection(conn);
      runExchange(conn, 'host', set)
        .catch((e) => set({ phase: 'error', error: errorText(e), details: watch.details(), addressTip: isConnectFailure(e) }))
        .finally(() => {
          watch.stop();
          // Give the reply time to arrive; the guest hangs up once it has it.
          conn.on('close', () => p.destroy());
          setTimeout(() => p.destroy(), 60_000);
        });
    });
    p.on('error', (e) => {
      if (busy) return;
      // Someone else already has this code (very unlikely): pick another.
      if (e.type === 'unavailable-id' && tries < 3) {
        p.destroy();
        start(tries + 1);
        return;
      }
      set({ phase: 'error', error: errorText(e) });
    });
  };
  start(0).catch((e) => set({ phase: 'error', error: errorText(e) }));
  return () => {
    cancelled = true;
    end();
    clearTimeout(timer);
    peer?.destroy();
  };
}

/** Connect to a device showing `code`. Returns a function that cancels. */
export function joinSync(code: string, onState: (s: SyncState) => void): () => void {
  const { set, end } = guarded(onState);
  let peer: PeerType | null = null;
  let cancelled = false;
  (async () => {
    set({ phase: 'connecting', code });
    const Peer = await loadPeer();
    if (cancelled) return;
    const p = new Peer(PEER_OPTS);
    peer = p;
    let started = false;
    p.on('open', () => {
      const conn = p.connect(PREFIX + code, { reliable: true });
      const watch = watchConnection(conn);
      const timer = setTimeout(() => {
        if (started) return;
        set({ phase: 'error', error: CONNECT_FAILED, details: watch.details(), addressTip: true });
        p.destroy();
      }, 25_000);
      conn.on('open', () => {
        started = true;
        clearTimeout(timer);
      });
      runExchange(conn, 'guest', set)
        .catch((e) => set({ phase: 'error', error: errorText(e), details: watch.details(), addressTip: isConnectFailure(e) }))
        .finally(() => {
          watch.stop();
          clearTimeout(timer);
          setTimeout(() => p.destroy(), 1500);
        });
    });
    p.on('error', (e) => set({ phase: 'error', error: errorText(e) }));
  })().catch((e) => set({ phase: 'error', error: errorText(e) }));
  return () => {
    cancelled = true;
    end();
    peer?.destroy();
  };
}

/**
 * Reconnect directly to a remembered device: no QR code, no typing anything. Only works while
 * both devices have Watchlog open around the same time (neither listens in the background), which
 * matches how the one-off QR sync already behaves.
 *
 * Both sides run this exact function for each other, with no prior handshake about who does what,
 * so roles are decided the same way on both ends purely by comparing the two fixed device ids —
 * whichever is alphabetically first hosts. Each side also tries connecting to the other directly
 * (in case it's already listening), so it doesn't matter which device the user taps "Resync" on
 * first.
 */
export function quickResync(device: RememberedDevice, onState: (s: SyncState) => void): () => void {
  const { set, end } = guarded(onState);
  const myId = getDeviceId();
  const role: 'host' | 'guest' = myId < device.id ? 'host' : 'guest';
  let peer: PeerType | null = null;
  let cancelled = false;
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  (async () => {
    set({ phase: 'starting' });
    const Peer = await loadPeer();
    if (cancelled) return;
    const p = new Peer(RESYNC_PREFIX + myId, PEER_OPTS);
    peer = p;

    const run = (conn: DataConnection) => {
      if (settled) {
        conn.on('open', () => conn.close());
        return;
      }
      settled = true;
      clearTimeout(timer);
      set({ phase: 'syncing' });
      const watch = watchConnection(conn);
      runExchange(conn, role, set)
        .catch((e) => set({ phase: 'error', error: errorText(e), details: watch.details(), addressTip: isConnectFailure(e) }))
        .finally(() => {
          watch.stop();
          setTimeout(() => p.destroy(), 1500);
        });
    };

    p.on('connection', run);
    p.on('open', () => {
      set({ phase: 'waiting' });
      timer = setTimeout(() => {
        if (settled) return;
        set({ phase: 'error', error: `${device.name} isn't open right now. Open Watchlog there too, then try again.` });
        p.destroy();
      }, RESYNC_TIMEOUT);
      const conn = p.connect(RESYNC_PREFIX + device.id, { reliable: true });
      conn.on('open', () => run(conn));
      // Just means they're not listening yet; the incoming-connection path above may still land.
      conn.on('error', () => {});
    });
    p.on('error', (e) => {
      if (settled) return;
      clearTimeout(timer);
      set({ phase: 'error', error: errorText(e) });
    });
  })().catch((e) => set({ phase: 'error', error: errorText(e) }));

  return () => {
    cancelled = true;
    end();
    clearTimeout(timer);
    peer?.destroy();
  };
}

export function describeSummary(s: SyncSummary) {
  const parts: string[] = [];
  const add = (n: number, one: string, many = one + 's') => {
    if (n) parts.push(`${n} ${n === 1 ? one : many}`);
  };
  add(s.shows, 'show');
  add(s.movies, 'movie');
  add(s.episodes, 'episode');
  add(s.other, 'other change');
  return parts.length ? `Got ${parts.join(', ')} from the other device.` : 'Nothing new here. This device was already up to date.';
}

export const _test = { runExchange };
