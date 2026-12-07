import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { downloadBackup, canShareFiles, importBackupFile, lastBackupAt, needsBackupReminder, shareBackup, snoozeBackupReminder } from '../lib/backup';
import { useRoute } from '../lib/router';
import { toast } from '../lib/toast';
import { DAY } from '../lib/util';
import { Icon } from './ui';

/** "Last backup: 12 days ago" */
export function lastBackupText(t = lastBackupAt()) {
  if (!t) return 'Never backed up on this device';
  const days = Math.floor((Date.now() - t) / DAY);
  return `Last backup: ${days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}`;
}

/** Back up: the share sheet on phones (AirDrop, email, Drive...), a download elsewhere. */
export function backupNow() {
  if (canShareFiles()) return shareBackup();
  downloadBackup();
}

/** Gentle reminder on Up Next when there's been no backup for a month. */
export function BackupBanner() {
  const hasData = useStore((s) => Object.keys(s.shows).length + Object.keys(s.movies).length > 0);
  const [, rerender] = useState(0);
  if (!needsBackupReminder(hasData)) return null;
  return (
    <div className="backup-banner">
      <div className="grow">
        <b>Time for a backup</b>
        <div className="muted small">{lastBackupText()}. Your data only lives in this browser.</div>
      </div>
      <button
        className="btn small"
        onClick={() => {
          snoozeBackupReminder();
          rerender((x) => x + 1);
        }}
      >
        Later
      </button>
      <button
        className="btn small primary"
        onClick={async () => {
          await backupNow();
          rerender((x) => x + 1);
        }}
      >
        Back up
      </button>
    </div>
  );
}

/**
 * Drag a backup file anywhere onto the window (PC) to merge it in.
 * The import pages handle TV Time / Trakt files themselves, so this stays out of their way.
 */
export function DropImport() {
  const route = useRoute();
  const [over, setOver] = useState(false);
  const active = route.name !== 'import';

  useEffect(() => {
    if (!active) return;
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setOver(true);
    };
    const overFn = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const drop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      const files = [...(e.dataTransfer?.files ?? [])];
      const backup = files.find((f) => /\.json$/i.test(f.name));
      if (!backup) {
        toast('Drop a Watchlog backup (.json) here. For TV Time or Trakt files, open Profile → Import.', undefined, 6000);
        return;
      }
      await importBackupFile(backup);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', overFn);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', overFn);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [active]);

  if (!over) return null;
  return (
    <div className="drop-overlay">
      <div className="drop-box">
        <Icon name="share" size={40} />
        <b>Drop your backup to import it</b>
        <span className="muted small">It's merged with what's already here, and you can undo it.</span>
      </div>
    </div>
  );
}
