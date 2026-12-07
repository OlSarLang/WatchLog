import { useEffect, useRef, useState } from 'react';
import { Icon } from './ui';

const TRIGGER = 64; // px of (damped) pull needed to refresh

/**
 * Pull down at the top of the page to refresh (touch screens). Shows a spinning arrow that grows
 * as you pull; let go past the line and `onRefresh` runs.
 */
export function PullToRefresh({ onRefresh }: { onRefresh: () => Promise<unknown> }) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false); // no animation while the finger moves
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;
  const busyRef = useRef(false);

  useEffect(() => {
    let start: { x: number; y: number } | null = null;
    let decided: 'pull' | 'other' | null = null;
    let dist = 0;

    const onStart = (e: TouchEvent) => {
      if (window.scrollY > 0 || busyRef.current || e.touches.length > 1) return void (start = null);
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      decided = null;
      dist = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (!decided) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        // Sideways (e.g. swiping a card) or upwards: not a pull.
        decided = dy > 0 && dy > Math.abs(dx) && window.scrollY <= 0 ? 'pull' : 'other';
        if (decided === 'pull') setDragging(true);
      }
      if (decided !== 'pull') return;
      dist = Math.min(120, Math.max(0, dy) * 0.5);
      setPull(dist);
      if (e.cancelable) e.preventDefault(); // stop the browser's own pull/bounce
    };
    const onEnd = async () => {
      if (!start || decided !== 'pull') return void (start = null);
      start = null;
      setDragging(false);
      if (dist < TRIGGER) return setPull(0);
      busyRef.current = true;
      setBusy(true);
      setPull(52);
      try {
        await refresh.current();
      } finally {
        busyRef.current = false;
        setBusy(false);
        setPull(0);
      }
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  return (
    <div className={`ptr${pull ? ' active' : ''}${dragging ? '' : ' springy'}`} style={{ height: pull }} aria-hidden={!busy}>
      <div
        className={`ptr-icon${busy ? ' spin' : ''}${pull >= TRIGGER ? ' ready' : ''}`}
        style={busy ? undefined : { transform: `rotate(${pull * 4}deg)`, opacity: Math.min(1, pull / TRIGGER) }}
        role={busy ? 'status' : undefined}
        aria-label={busy ? 'Checking for new episodes' : undefined}
      >
        <Icon name="refresh" size={20} />
      </div>
    </div>
  );
}
