import { useEffect, useState } from 'react';
import { chooseFolder, reconnect, retryFolderSync, saveNow, stopFolderSync, useSync } from '../lib/folderSync';
import { toast } from '../lib/toast';
import { DAY, errMsg } from '../lib/util';
import { Icon } from './ui';

function ago(t: number) {
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < DAY / 1000) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}

/** Re-render every 30 s so "saved 2 min ago" stays right. */
function useTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((x) => x + 1), 30_000);
    return () => clearInterval(id);
  }, []);
}

const run = (fn: () => Promise<unknown>) => () => fn().catch((e) => toast(`Backup folder: ${errMsg(e)}`, undefined, 6000));

/** Profile → Auto-backup folder. */
export function FolderSyncSetting() {
  const { status, folder, lastSaved, error } = useSync();
  useTick();

  if (status === 'unsupported') {
    return (
      <p className="muted small">
        This browser can't save to a folder automatically. It works in <b>Chrome</b> or <b>Edge</b> on a computer (also when
        installed as an app). Use the backup buttons above instead.
      </p>
    );
  }

  if (status === 'off') {
    return (
      <>
        <p className="muted small">
          Pick a folder, for example in <b>OneDrive</b> or <b>Dropbox</b>, and Watchlog saves a backup there automatically
          after every change. Every copy of Watchlog on this computer that uses the same folder (the website, localhost, the
          installed app) stays in sync.
        </p>
        <button
          className="btn primary block"
          onClick={run(async () => {
            if (await chooseFolder()) toast('Auto-backup is on');
          })}
        >
          Choose folder
        </button>
      </>
    );
  }

  return (
    <>
      <div className="sync-status">
        <span className={`sync-dot ${status}`} />
        <span className="grow">
          <b>📁 {folder}</b>
          <span className="muted small">
            {status === 'on'
              ? lastSaved
                ? ` · saved ${ago(lastSaved)}`
                : ' · up to date'
              : status === 'needs-permission'
                ? ' · paused until you allow access again'
                : ` · ${error || 'something went wrong'}`}
          </span>
        </span>
      </div>
      <div className="row wrap">
        {status === 'needs-permission' && (
          <button className="btn primary grow" onClick={run(reconnect)}>
            Allow access
          </button>
        )}
        {status === 'error' && (
          <button className="btn primary grow" onClick={run(retryFolderSync)}>
            Try again
          </button>
        )}
        {status === 'on' && (
          <button
            className="btn grow"
            onClick={run(async () => {
              await saveNow();
              toast('Saved');
            })}
          >
            Save now
          </button>
        )}
        <button className="btn grow" onClick={run(chooseFolder)}>
          Change folder
        </button>
        <button
          className="btn grow"
          onClick={run(async () => {
            if (!confirm('Stop saving to this folder? The files already there are kept.')) return;
            await stopFolderSync();
            toast('Auto-backup turned off');
          })}
        >
          Stop
        </button>
      </div>
      <p className="faint small">
        Saves to <i>watchlog-sync.json</i>, plus a daily copy in <i>Watchlog history</i> (the last 14 days).
      </p>
    </>
  );
}

/** Slim bar on every page when the browser needs permission again (after a restart). */
export function FolderSyncBar() {
  const { status, folder } = useSync();
  if (status !== 'needs-permission') return null;
  return (
    <div className="sync-bar">
      <Icon name="share" size={18} />
      <span className="grow">
        Auto-backup to <b>{folder}</b> is paused
      </span>
      <button className="btn small primary" onClick={run(reconnect)}>
        Allow
      </button>
    </div>
  );
}
