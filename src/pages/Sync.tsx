import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useStore } from '../store';
import {
  describeSummary,
  forgetDevice,
  hostSync,
  joinSync,
  listDevices,
  parseCode,
  quickResync,
  renameDevice,
  syncLink,
  type RememberedDevice,
  type SyncState,
} from '../lib/p2pSync';
import { hostLanSync, joinLanSync, lanQrText, parseLanCode, type LanSyncState } from '../lib/lanSync';
import { go } from '../lib/router';
import { toast } from '../lib/toast';
import { DAY, haptic } from '../lib/util';
import { Icon, PageHeader, Spinner } from '../components/ui';

type Mode =
  | { kind: 'choose' }
  | { kind: 'host' }
  | { kind: 'lanHost' }
  | { kind: 'scan' }
  | { kind: 'join'; code: string }
  | { kind: 'lanJoin'; code: string; host: string }
  | { kind: 'resync'; device: RememberedDevice };

/**
 * Sync this device with another one: one shows a QR code, the other scans it (or types the code).
 * `onboarding`: opened before a TMDB key is set up; the key comes over from the other device.
 */
export function SyncPage({ code, onboarding, onKey }: { code?: string; onboarding?: boolean; onKey?: () => void }) {
  const initial = code ? parseCode(code) : null;
  const [mode, setMode] = useState<Mode>(initial ? { kind: 'join', code: initial } : { kind: 'choose' });
  const [state, setState] = useState<LanSyncState | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (mode.kind !== 'host' && mode.kind !== 'join' && mode.kind !== 'resync' && mode.kind !== 'lanHost' && mode.kind !== 'lanJoin') return;
    setState(null);
    const onState = (s: LanSyncState) => {
      setState(s);
      if (s.phase === 'done') {
        haptic();
        // Opened from a sync link: don't sync again if the page is reloaded.
        if (location.hash.startsWith('#/sync/')) history.replaceState(null, '', '#/sync');
      }
    };
    if (mode.kind === 'host') return hostSync(onState);
    if (mode.kind === 'join') return joinSync(mode.code, onState);
    if (mode.kind === 'lanHost') return hostLanSync(onState);
    if (mode.kind === 'lanJoin') return joinLanSync(mode.code, mode.host, onState);
    return quickResync(mode.device, onState);
  }, [mode, attempt]);

  const reset = () => {
    setState(null);
    setMode({ kind: 'choose' });
  };

  let body;
  if (state?.phase === 'done' && state.summary) {
    const s = state.summary;
    body = (
      <div className="panel sync-result">
        <div className="sync-ok">
          <Icon name="check" size={30} />
        </div>
        <h2>Synced</h2>
        <p>{describeSummary(s)}</p>
        {s.gotKey && <p className="muted small">Your TMDB key came along too, so there's nothing to set up.</p>}
        <p className="muted small">Both devices now have the same library.</p>
        <div className="row">
          {onboarding ? (
            <button
              className="btn primary grow"
              onClick={() => {
                go('/');
                if (s.gotKey) onKey?.();
              }}
            >
              {s.gotKey ? 'Start using Watchlog' : 'Back'}
            </button>
          ) : (
            <>
              <button
                className="btn grow"
                onClick={() => {
                  useStore.getState().replaceAll(s.before);
                  toast('Sync undone on this device');
                  reset();
                }}
              >
                Undo here
              </button>
              <button className="btn primary grow" onClick={() => go('/')}>
                Done
              </button>
            </>
          )}
        </div>
      </div>
    );
  } else if (state?.phase === 'error') {
    body = (
      <div className="panel sync-result">
        <p className="error">{state.error}</p>
        {state.certUrl && (
          <>
            <button className="btn block" onClick={() => window.open(state.certUrl, '_blank')}>
              Open {state.certUrl}
            </button>
            <p className="muted small">
              If the browser warns the connection isn't private, that's the server's own certificate — click through
              (Advanced → Continue, or similar) once, then come back and try again.
            </p>
          </>
        )}
        {state.addressTip && <AddressTip />}
        {state.details && (
          <details className="sync-details">
            <summary>Technical details</summary>
            <pre>{state.details}</pre>
            <button
              className="btn small"
              onClick={() =>
                navigator.clipboard.writeText(state.details!).then(
                  () => toast('Copied'),
                  () => toast('Couldn’t copy'),
                )
              }
            >
              Copy
            </button>
          </details>
        )}
        <div className="row">
          <button className="btn grow" onClick={reset}>
            Back
          </button>
          <button className="btn primary grow" onClick={() => setAttempt((x) => x + 1)}>
            Try again
          </button>
        </div>
      </div>
    );
  } else if (mode.kind === 'host') {
    body =
      state?.phase === 'waiting' && state.code ? (
        <HostCode code={state.code} onCancel={reset} />
      ) : (
        <Working text={state?.phase === 'syncing' ? 'Syncing…' : 'Getting a code…'} onCancel={reset} />
      );
  } else if (mode.kind === 'lanHost') {
    body =
      state?.phase === 'waiting' && state.code && state.host ? (
        <LanHostCode code={state.code} host={state.host} onCancel={reset} />
      ) : (
        <Working text={state?.phase === 'syncing' ? 'Syncing…' : 'Reaching the local server…'} onCancel={reset} />
      );
  } else if (mode.kind === 'join') {
    body = <Working text={state?.phase === 'syncing' ? 'Syncing…' : 'Connecting to the other device…'} onCancel={reset} />;
  } else if (mode.kind === 'lanJoin') {
    body = <Working text={state?.phase === 'syncing' ? 'Syncing…' : 'Reaching the PC…'} onCancel={reset} />;
  } else if (mode.kind === 'resync') {
    body = (
      <Working
        text={
          state?.phase === 'syncing' ? 'Syncing…' : `Waiting for ${mode.device.name}… open Watchlog there too`
        }
        onCancel={reset}
      />
    );
  } else if (mode.kind === 'scan') {
    body = (
      <Scanner
        onCode={(text) => {
          const lan = parseLanCode(text);
          if (lan) {
            setMode({ kind: 'lanJoin', ...lan });
            return true;
          }
          const c = parseCode(text);
          if (c) {
            setMode({ kind: 'join', code: c });
            return true;
          }
          return false;
        }}
        onCancel={reset}
      />
    );
  } else {
    body = (
      <Choose
        onHost={() => setMode({ kind: 'host' })}
        onLanHost={() => setMode({ kind: 'lanHost' })}
        onScan={() => setMode({ kind: 'scan' })}
        onCode={(c) => setMode({ kind: 'join', code: c })}
        onResync={(device) => setMode({ kind: 'resync', device })}
      />
    );
  }

  return (
    <>
      <PageHeader title="Sync devices" showBack={!onboarding} search={false} />
      {onboarding && mode.kind === 'choose' && (
        <button className="text-btn left" onClick={() => go('/')}>
          ← Set up with a TMDB key instead
        </button>
      )}
      {body}
      <p className="faint small sync-fineprint">
        The devices talk to each other directly. A free pairing service (PeerJS) introduces them, but your library never
        goes through it. Works best when both are on the same Wi-Fi. Nothing is removed: whatever either device has ends up
        on both.
      </p>
    </>
  );
}

function Choose({
  onHost,
  onLanHost,
  onScan,
  onCode,
  onResync,
}: {
  onHost: () => void;
  onLanHost: () => void;
  onScan: () => void;
  onCode: (code: string) => void;
  onResync: (device: RememberedDevice) => void;
}) {
  const [text, setText] = useState('');
  const code = parseCode(text);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code) onCode(code);
  };
  return (
    <>
      <p className="muted">
        Copy everything between this device and another one, like your phone and your computer: shows, movies, watched
        episodes, ratings, lists and notes.
      </p>
      <DeviceList onResync={onResync} />
      <div className="sync-choices">
        <button className="panel sync-choice" onClick={onHost}>
          <Icon name="qr" size={30} />
          <b>Show a QR code</b>
          <span className="muted small">Do this on the computer (or the device with the bigger screen)</span>
        </button>
        <button className="panel sync-choice" onClick={onScan}>
          <Icon name="camera" size={30} />
          <b>Scan a QR code</b>
          <span className="muted small">Do this on the phone</span>
        </button>
      </div>
      <button className="panel sync-choice lan-choice" onClick={onLanHost}>
        <Icon name="monitor" size={26} />
        <span className="grow left">
          <b>Use this PC's sync server</b>
          <span className="muted small">
            More reliable on the same Wi-Fi. Start it first (see <code>server/start.bat</code>), then do this on the PC
            and scan with the phone as usual.
          </span>
        </span>
      </button>
      <form className="panel sync-code-form" onSubmit={submit}>
        <label htmlFor="sync-code">No camera? Type the code from the other screen:</label>
        <div className="row">
          <input
            id="sync-code"
            className="grow sync-code-input"
            value={text}
            onChange={(e) => setText(e.target.value.toUpperCase())}
            placeholder="ABC123"
            maxLength={12}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
          />
          <button className="btn primary" disabled={!code}>
            Connect
          </button>
        </div>
      </form>
    </>
  );
}

const agoText = (t: number) => {
  const days = Math.floor((Date.now() - t) / DAY);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
};

/** Devices paired before (via QR): resync them directly, no code needed, as long as both are open. */
function DeviceList({ onResync }: { onResync: (device: RememberedDevice) => void }) {
  const [devices, setDevices] = useState(listDevices);
  const [editing, setEditing] = useState<string | null>(null);
  if (!devices.length) return null;
  return (
    <div className="panel device-list">
      <div className="muted small">Synced with before</div>
      {devices.map((d) =>
        editing === d.id ? (
          <form
            key={d.id}
            className="row device-rename"
            onSubmit={(e) => {
              e.preventDefault();
              const name = new FormData(e.currentTarget).get('name');
              if (typeof name === 'string') renameDevice(d.id, name);
              setDevices(listDevices());
              setEditing(null);
            }}
          >
            <input className="grow" name="name" defaultValue={d.name} autoFocus maxLength={30} />
            <button className="btn small primary">Save</button>
          </form>
        ) : (
          <div key={d.id} className="row device-row">
            <button className="grow device-info" onClick={() => onResync(d)}>
              <b>{d.name}</b>
              <span className="muted small">Last synced {agoText(d.lastSyncedAt)}</span>
            </button>
            <button className="icon-btn" aria-label={`Rename ${d.name}`} onClick={() => setEditing(d.id)}>
              <Icon name="edit" size={18} />
            </button>
            <button
              className="icon-btn"
              aria-label={`Forget ${d.name}`}
              onClick={() => {
                if (!confirm(`Forget ${d.name}? You can pair again with a QR code any time.`)) return;
                forgetDevice(d.id);
                setDevices(listDevices());
              }}
            >
              <Icon name="trash" size={18} />
            </button>
          </div>
        ),
      )}
    </div>
  );
}

function HostCode({ code, onCancel }: { code: string; onCancel: () => void }) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    import('qrcode')
      .then((QR) => QR.toDataURL(syncLink(code), { margin: 2, width: 520, errorCorrectionLevel: 'M' }))
      .then((url) => alive && setQr(url))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [code]);
  return (
    <div className="panel sync-host">
      <div className="sync-qr">{qr ? <img src={qr} alt="QR code for syncing" /> : <Spinner />}</div>
      <div className="sync-code" aria-label={`Code ${code.split('').join(' ')}`}>
        {code}
      </div>
      <p className="muted small">
        On your phone: open Watchlog → Profile → <b>Sync with another device</b> → <b>Scan a QR code</b>. The phone's own
        camera works too, if you use Watchlog in the browser there rather than as an installed app.
      </p>
      <p className="faint small">Waiting for the other device… The code works for 10 minutes.</p>
      <button className="btn block" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

function LanHostCode({ code, host, onCancel }: { code: string; host: string; onCancel: () => void }) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    import('qrcode')
      .then((QR) => QR.toDataURL(lanQrText(code, host), { margin: 2, width: 520, errorCorrectionLevel: 'M' }))
      .then((url) => alive && setQr(url))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [code, host]);
  return (
    <div className="panel sync-host">
      <div className="sync-qr">{qr ? <img src={qr} alt="QR code for syncing" /> : <Spinner />}</div>
      <p className="muted small">
        On your phone, on the same Wi-Fi: open Watchlog → Profile → <b>Sync with another device</b> →{' '}
        <b>Scan a QR code</b>.
      </p>
      <p className="faint small">Waiting for the phone… The code works for 10 minutes.</p>
      <button className="btn block" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

/** The fix when the devices can't reach each other (e.g. a wired computer and a phone on Wi-Fi). */
function AddressTip() {
  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast('Copied'),
      () => toast('Couldn’t copy'),
    );
  return (
    <div className="sync-tip">
      <p>
        Browsers hide each device's local network address. On some home networks, like a computer on a cable and a phone
        on Wi-Fi, the devices then can't find each other. Letting the <b>computer</b> show its address fixes it:
      </p>
      <p className="sync-tip-head">Firefox on the computer</p>
      <ol>
        <li>
          Type <code>about:config</code> in the address bar and accept the warning
        </li>
        <li>
          Search for{' '}
          <button className="code-btn" onClick={() => copy('media.peerconnection.ice.obfuscate_host_addresses')}>
            media.peerconnection.ice.obfuscate_host_addresses
          </button>{' '}
          (tap to copy) and switch it to <b>false</b>
        </li>
        <li>Restart Firefox</li>
      </ol>
      <p className="sync-tip-head">Chrome or Edge on the computer</p>
      <ol>
        <li>
          Open{' '}
          <button className="code-btn" onClick={() => copy('chrome://flags/#enable-webrtc-hide-local-ips-with-mdns')}>
            chrome://flags/#enable-webrtc-hide-local-ips-with-mdns
          </button>{' '}
          (in Edge: <code>edge://flags</code>, same name)
        </li>
        <li>
          Set it to <b>Disabled</b> and restart the browser
        </li>
      </ol>
      <p className="muted">
        Then show the QR code on the computer and scan it with the phone. The only effect is that websites using video
        calls can see the computer's local address (like 192.168.1.20), which is the same in millions of homes.
      </p>
    </div>
  );
}

function Working({ text, onCancel }: { text: string; onCancel: () => void }) {
  return (
    <div className="panel sync-result">
      <Spinner />
      <p>{text}</p>
      <button className="btn block" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

// Not in TypeScript's DOM types yet.
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
interface BarcodeDetectorClass {
  new (opts: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats(): Promise<string[]>;
}

const getBarcodeDetector = async (): Promise<BarcodeDetectorLike | null> => {
  const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorClass }).BarcodeDetector;
  if (!BD || !(await BD.getSupportedFormats().catch((): string[] => [])).includes('qr_code')) return null;
  return new BD({ formats: ['qr_code'] });
};

/** Returns a function that reads a QR code from a video frame or picture, using the browser's own reader if it has one. */
async function qrReader(): Promise<(src: HTMLVideoElement | ImageBitmap, maxSide?: number) => Promise<string | null>> {
  const d = await getBarcodeDetector();
  if (d) return async (src) => (await d.detect(src))[0]?.rawValue ?? null;
  const jsQR = (await import('jsqr')).default;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return async (src, maxSide = 960) => {
    const sw = src instanceof HTMLVideoElement ? src.videoWidth : src.width;
    const sh = src instanceof HTMLVideoElement ? src.videoHeight : src.height;
    if (!sw) return null;
    const scale = Math.min(1, maxSide / Math.max(sw, sh));
    const w = (canvas.width = Math.round(sw * scale));
    const h = (canvas.height = Math.round(sh * scale));
    ctx.drawImage(src, 0, 0, w, h);
    return jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' })?.data ?? null;
  };
}

/** Ask for the back camera; if the browser balks at that, take any camera. A higher resolution
 * gives small/distant QR codes more actual pixels to be read from, instead of forcing you to
 * fill the frame with the code before it resolves. */
async function openCamera() {
  const hd = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  try {
    return await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', ...hd }, audio: false });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    try {
      return await navigator.mediaDevices.getUserMedia({ video: hd, audio: false });
    } catch {
      return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }
  }
}

/** `onCode` gets the raw scanned text and decides what it means (a PeerJS code/link, a local-server
 * code, or neither); it returns whether it recognized it, so the scanner knows what to tell the user. */
function Scanner({ onCode, onCancel }: { onCode: (text: string) => boolean; onCancel: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [wrong, setWrong] = useState(false);
  const [reading, setReading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  const found = (text: string | null) => {
    if (!text) return false;
    if (!onCodeRef.current(text)) {
      setWrong(true);
      return false;
    }
    haptic();
    return true;
  };

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser can’t use the camera live here.');
        return;
      }
      try {
        stream = await openCamera();
      } catch (e) {
        const name = (e as Error)?.name;
        setError(
          name === 'NotAllowedError'
            ? 'The browser blocked the camera for this site.'
            : name === 'NotReadableError'
              ? 'The camera is busy in another app.'
              : `Couldn’t start the camera (${name || 'unknown error'}).`,
        );
        return;
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play().catch(() => {});
      const read = await qrReader();

      const tick = async () => {
        if (stopped) return;
        try {
          if (found(await read(video))) return;
        } catch {
          // A bad frame; try the next one.
        }
        timer = setTimeout(tick, 200);
      };
      tick();
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [attempt]);

  // Fallback that needs no camera permission: take a photo with the phone's camera app and read the code from it.
  const readPhoto = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setWrong(false);
    try {
      const bmp = await createImageBitmap(file);
      const read = await qrReader();
      for (const size of [1000, 1600, 600]) {
        const text = await read(bmp, size).catch(() => null);
        if (text) {
          if (!found(text)) setReading(false);
          return;
        }
      }
      toast('Couldn’t find a QR code in that photo. Try again a little closer, or type the code.', undefined, 6000);
    } catch {
      toast('Couldn’t read that photo', undefined, 5000);
    }
    setReading(false);
    if (photoRef.current) photoRef.current.value = '';
  };

  return (
    <div className="panel sync-scan">
      {error ? (
        <>
          <p className="error">{error}</p>
          <p className="muted small">
            In Firefox: tap the lock icon left of the address → clear or allow the <b>Camera</b> permission, then tap Try
            again. In Chrome: lock icon → Permissions → Camera. Or take a photo of the code below instead.
          </p>
          <button
            className="btn block"
            onClick={() => {
              setError('');
              setAttempt((x) => x + 1);
            }}
          >
            Try again
          </button>
        </>
      ) : (
        <div className="sync-video">
          <video ref={videoRef} playsInline muted />
          <div className="sync-frame" />
        </div>
      )}
      <p className="muted small">
        {wrong ? 'That QR code isn’t from Watchlog. ' : ''}
        {error ? '' : 'Point the camera at the QR code on the other device.'}
      </p>
      <button className={`btn block${error ? ' primary' : ''}`} disabled={reading} onClick={() => photoRef.current?.click()}>
        <Icon name="camera" size={18} /> {reading ? 'Reading photo…' : 'Take a photo of the code instead'}
      </button>
      <input ref={photoRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => readPhoto(e.target.files?.[0])} />
      <button className="btn block" onClick={onCancel}>
        {error ? 'Back' : 'Cancel'}
      </button>
    </div>
  );
}
