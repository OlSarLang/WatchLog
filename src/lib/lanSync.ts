/**
 * Sync over a local Flask server you run on your own PC (see /server), instead of the direct
 * WebRTC/PeerJS path in lib/p2pSync.ts. The server is a dumb relay: it just holds whatever each
 * side hands it, in memory, until the other side collects it. All the actual merging still
 * happens here, in the browser, with the exact same lib/store.ts logic a backup import uses.
 */
import { emptyData, mergeData, pickData, useStore } from '../store';
import type { AppData } from '../types';
import { getApiKey, setApiKey } from './tmdb';
import { diffSummary, type SyncState } from './p2pSync';

// Must match PORT in server/app.py.
export const LAN_PORT = 5858;
const LAN_PREFIX = 'WLSYNC1';
const POLL_MS = 1500;
const MAX_WAIT_MS = 10 * 60 * 1000; // matches the server's own drop TTL

export type LanSyncState = SyncState & { host?: string; certUrl?: string };

export function lanQrText(code: string, host: string) {
  return `${LAN_PREFIX}|${code}|${host}`;
}

/** Pulls {code, host} out of a scanned QR, or null if it's not one of these (e.g. a PeerJS code/link). */
export function parseLanCode(text: string): { code: string; host: string } | null {
  const parts = text.trim().split('|');
  if (parts.length !== 3 || parts[0] !== LAN_PREFIX) return null;
  const [, code, host] = parts;
  return code && host ? { code, host } : null;
}

function makeLanCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

interface Payload {
  app: 'watchlog';
  version: 1;
  data: AppData;
  key?: string;
}

function serialize(key: string | undefined, data: AppData): string {
  return JSON.stringify({ app: 'watchlog', version: 1, data, key } satisfies Payload);
}

function parsePayload(text: string): Payload {
  const j = JSON.parse(text);
  if (j?.app !== 'watchlog' || !j.data) throw new Error("Got something that isn't a Watchlog library");
  // Older/foreign payloads might be missing a field or two; default them like a backup import does.
  return { app: 'watchlog', version: 1, data: { ...emptyData(), ...pickData({ ...emptyData(), ...j.data }) }, key: j.key };
}

/** Apply a merged result locally (like importing a backup), and pick up the other side's TMDB key if this device has none. */
function applyMerged(merged: AppData, theirKey: string | undefined) {
  const before = pickData(useStore.getState());
  useStore.getState().replaceAll(merged);
  let gotKey = false;
  if (theirKey && !getApiKey()) {
    setApiKey(theirKey);
    gotKey = true;
  }
  return { ...diffSummary(before, merged), gotKey, before };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Figures out which address to talk to the local server on. If this page is itself being served by
 * that server (the local app mirror, reached via its LAN address), we're already on the right,
 * already-trusted origin - use it directly rather than asking /ping and hopping to a different
 * origin the browser never cleared the certificate or CORS for. Otherwise (loaded from GitHub
 * Pages, or opened via literal localhost) fall back to asking the server what its LAN address is.
 */
async function discoverHost(): Promise<string> {
  const here = typeof location !== 'undefined' ? location : null;
  if (here && here.port === String(LAN_PORT) && here.hostname !== 'localhost' && here.hostname !== '127.0.0.1') {
    return here.host;
  }
  const r = await fetch(`https://localhost:${LAN_PORT}/ping`);
  if (!r.ok) throw new Error();
  return (await r.json()).host as string;
}

/**
 * PC side: upload this device's library to its own local server, show a QR for the phone to scan,
 * then wait for the phone to hand back the merged result (the phone does the actual merging).
 */
export function hostLanSync(onState: (s: LanSyncState) => void): () => void {
  let cancelled = false;
  let drop: { host: string; code: string } | null = null;
  const set = (s: LanSyncState) => {
    if (!cancelled) onState(s);
  };

  (async () => {
    set({ phase: 'connecting' });
    let host: string;
    try {
      host = await discoverHost();
    } catch {
      set({
        phase: 'error',
        error: "Couldn't reach the local sync server. Make sure you started it, and that this browser trusts its certificate.",
        certUrl: `https://localhost:${LAN_PORT}/ping`,
      });
      return;
    }
    if (cancelled) return;

    const code = makeLanCode();
    try {
      await fetch(`https://${host}/drop/${code}/pc`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: serialize(getApiKey() || undefined, pickData(useStore.getState())),
      });
    } catch {
      set({ phase: 'error', error: "Couldn't reach the local sync server to upload your library.", certUrl: `https://localhost:${LAN_PORT}/ping` });
      return;
    }
    if (cancelled) return;
    drop = { host, code };
    set({ phase: 'waiting', code, host });

    const startedAt = Date.now();
    while (!cancelled) {
      if (Date.now() - startedAt > MAX_WAIT_MS) {
        set({ phase: 'error', error: 'Nobody scanned the code in time. Try again.' });
        return;
      }
      await sleep(POLL_MS);
      if (cancelled) return;
      let res: Response;
      try {
        res = await fetch(`https://${host}/drop/${code}/phone`);
      } catch {
        continue; // transient network hiccup; keep polling
      }
      if (res.status === 204) continue;
      if (!res.ok) continue;
      try {
        const incoming = parsePayload(await res.text());
        // The phone already did the authoritative merge; fold in anything changed here meanwhile
        // without it (incoming stays the base, like runExchange's second merge in p2pSync.ts).
        const merged = mergeData(incoming.data, pickData(useStore.getState()));
        const summary = applyMerged(merged, incoming.key);
        set({ phase: 'done', summary });
      } catch (e) {
        set({ phase: 'error', error: e instanceof Error ? e.message : String(e) });
      }
      fetch(`https://${host}/drop/${code}`, { method: 'DELETE' }).catch(() => {});
      return;
    }
  })();

  return () => {
    cancelled = true;
    if (drop) fetch(`https://${drop.host}/drop/${drop.code}`, { method: 'DELETE' }).catch(() => {});
  };
}

/** Phone side: fetch the PC's library, merge it with this device's own, and hand the result back. */
export function joinLanSync(code: string, host: string, onState: (s: LanSyncState) => void): () => void {
  let cancelled = false;
  const set = (s: LanSyncState) => {
    if (!cancelled) onState(s);
  };

  (async () => {
    set({ phase: 'connecting', host });
    let incoming: Payload;
    try {
      const r = await fetch(`https://${host}/drop/${code}/pc`);
      if (!r.ok) throw new Error(r.status === 404 ? 'That code has expired or was already used. Go back to the PC for a new one.' : undefined);
      incoming = parsePayload(await r.text());
    } catch (e) {
      set({
        phase: 'error',
        error: e instanceof Error && e.message
          ? e.message
          : "Couldn't reach the PC's sync server. Make sure it's running, both devices are on the same Wi-Fi, and this phone trusts its certificate.",
        certUrl: `https://${host}/ping`,
      });
      return;
    }
    if (cancelled) return;
    set({ phase: 'syncing', host });

    // This device is the authority on conflicts here (mirrors the "host" role in p2pSync.ts).
    const merged = mergeData(pickData(useStore.getState()), incoming.data);
    const summary = applyMerged(merged, incoming.key);
    const finalKey = getApiKey() || undefined; // whichever key either side ended up with

    try {
      await fetch(`https://${host}/drop/${code}/phone`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: serialize(finalKey, merged),
      });
    } catch {
      // The merge already happened on this device; the PC will just time out and the user can retry.
    }
    set({ phase: 'done', summary });
  })();

  return () => {
    cancelled = true;
  };
}
