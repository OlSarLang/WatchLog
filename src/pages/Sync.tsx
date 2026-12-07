import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useStore } from '../store';
import { describeSummary, hostSync, joinSync, parseCode, syncLink, type SyncState } from '../lib/p2pSync';
import { go } from '../lib/router';
import { toast } from '../lib/toast';
import { haptic } from '../lib/util';
import { Icon, PageHeader, Spinner } from '../components/ui';

type Mode = { kind: 'choose' } | { kind: 'host' } | { kind: 'scan' } | { kind: 'join'; code: string };

/**
 * Sync this device with another one: one shows a QR code, the other scans it (or types the code).
 * `onboarding`: opened before a TMDB key is set up; the key comes over from the other device.
 */
export function SyncPage({ code, onboarding, onKey }: { code?: string; onboarding?: boolean; onKey?: () => void }) {
  const initial = code ? parseCode(code) : null;
  const [mode, setMode] = useState<Mode>(initial ? { kind: 'join', code: initial } : { kind: 'choose' });
  const [state, setState] = useState<SyncState | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (mode.kind !== 'host' && mode.kind !== 'join') return;
    setState(null);
    const onState = (s: SyncState) => {
      setState(s);
      if (s.phase === 'done') {
        haptic();
        // Opened from a sync link: don't sync again if the page is reloaded.
        if (location.hash.startsWith('#/sync/')) history.replaceState(null, '', '#/sync');
      }
    };
    return mode.kind === 'host' ? hostSync(onState) : joinSync(mode.code, onState);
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
  } else if (mode.kind === 'join') {
    body = <Working text={state?.phase === 'syncing' ? 'Syncing…' : 'Connecting to the other device…'} onCancel={reset} />;
  } else if (mode.kind === 'scan') {
    body = <Scanner onCode={(c) => setMode({ kind: 'join', code: c })} onCancel={reset} />;
  } else {
    body = <Choose onHost={() => setMode({ kind: 'host' })} onScan={() => setMode({ kind: 'scan' })} onCode={(c) => setMode({ kind: 'join', code: c })} />;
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

function Choose({ onHost, onScan, onCode }: { onHost: () => void; onScan: () => void; onCode: (code: string) => void }) {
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

function Scanner({ onCode, onCancel }: { onCode: (code: string) => void; onCancel: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  const [wrong, setWrong] = useState(false);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('There’s no camera available here. Type the code instead.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      } catch (e) {
        const name = (e as Error)?.name;
        setError(
          name === 'NotAllowedError'
            ? 'Camera access was blocked. Allow it in the browser’s site settings, or type the code instead.'
            : 'Couldn’t start the camera. Type the code instead.',
        );
        return;
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play().catch(() => {});

      let detect: (v: HTMLVideoElement) => Promise<string | null>;
      const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorClass }).BarcodeDetector;
      if (BD && (await BD.getSupportedFormats().catch((): string[] => [])).includes('qr_code')) {
        const d = new BD({ formats: ['qr_code'] });
        detect = async (v) => (await d.detect(v))[0]?.rawValue ?? null;
      } else {
        const jsQR = (await import('jsqr')).default;
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        detect = async (v) => {
          if (!v.videoWidth) return null;
          const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
          const w = (canvas.width = Math.round(v.videoWidth * scale));
          const h = (canvas.height = Math.round(v.videoHeight * scale));
          ctx.drawImage(v, 0, 0, w, h);
          return jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })?.data ?? null;
        };
      }

      const tick = async () => {
        if (stopped) return;
        try {
          const text = await detect(video);
          if (text) {
            const code = parseCode(text);
            if (code) {
              haptic();
              onCodeRef.current(code);
              return;
            }
            setWrong(true);
          }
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
  }, []);

  return (
    <div className="panel sync-scan">
      {error ? (
        <p className="error">{error}</p>
      ) : (
        <>
          <div className="sync-video">
            <video ref={videoRef} playsInline muted />
            <div className="sync-frame" />
          </div>
          <p className="muted small">
            {wrong ? 'That QR code isn’t from Watchlog. ' : ''}Point the camera at the QR code on the other device.
          </p>
        </>
      )}
      <button className="btn block" onClick={onCancel}>
        {error ? 'Back' : 'Cancel'}
      </button>
    </div>
  );
}
