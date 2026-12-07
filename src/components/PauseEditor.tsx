import { useState, type FormEvent } from 'react';
import { useStore } from '../store';
import { haptic } from '../lib/util';

/** "32" = 32 min, "32:15" = 32 min 15 s, "1:05:10" = 1 h 5 min 10 s. Returns seconds, or null. */
export function parseTime(input: string): number | null {
  const parts = input.trim().replace(/[.,]/g, ':').split(':').map((p) => p.trim());
  if (!parts.length || parts.length > 3 || parts.some((p) => !/^\d{1,3}$/.test(p))) return null;
  const n = parts.map(Number);
  const secs = n.length === 1 ? n[0] * 60 : n.length === 2 ? n[0] * 60 + n[1] : n[0] * 3600 + n[1] * 60 + n[2];
  return secs > 0 ? secs : null;
}

/** 1920 -> "32 min", 1935 -> "32:15", 4310 -> "1:11:50" */
export function fmtTime(secs: number) {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (x: number) => String(x).padStart(2, '0');
  if (h) return s ? `${h}:${pad(m)}:${pad(s)}` : `${h} h ${m} min`;
  return s ? `${m}:${pad(s)}` : `${m} min`;
}

/** Same time in the form you'd type it: "32", "32:15", "1:05:10". */
function toInput(secs: number) {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  const pad = (x: number) => String(x).padStart(2, '0');
  if (h) return `${h}:${pad(m)}:${pad(s)}`;
  return s ? `${m}:${pad(s)}` : String(m);
}

/**
 * "Stopped at 32 min": remember where you paused an episode or movie.
 * Cleared automatically once it's marked watched.
 */
export function PauseEditor({ pauseKey, onBeforeSave }: { pauseKey: string; onBeforeSave?: () => void }) {
  const paused = useStore((s) => s.paused[pauseKey]);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [bad, setBad] = useState(false);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const secs = parseTime(value);
    if (!secs) return setBad(true);
    onBeforeSave?.();
    useStore.getState().setPaused(pauseKey, secs);
    haptic();
    setEditing(false);
  };

  if (editing) {
    return (
      <form className="pause-form" onSubmit={save}>
        <label className="grow">
          <span className="muted small">Stopped at (min, or 1:05:10)</span>
          <input
            type="text"
            inputMode="numeric"
            value={value}
            autoFocus
            placeholder="e.g. 32 or 32:15"
            onChange={(e) => {
              setValue(e.target.value);
              setBad(false);
            }}
            className={bad ? 'bad' : ''}
          />
        </label>
        <button className="btn primary">Save</button>
        <button type="button" className="btn" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </form>
    );
  }

  if (paused) {
    return (
      <div className="pause-row">
        <span className="pause-chip">⏸ Stopped at {fmtTime(paused.seconds)}</span>
        <button
          className="text-btn"
          onClick={() => {
            setValue(toInput(paused.seconds));
            setEditing(true);
          }}
        >
          Change
        </button>
        <button className="text-btn" onClick={() => useStore.getState().setPaused(pauseKey, null)}>
          Clear
        </button>
      </div>
    );
  }

  return (
    <button
      className="text-btn left"
      onClick={() => {
        setValue('');
        setEditing(true);
      }}
    >
      ⏸ I stopped partway
    </button>
  );
}
