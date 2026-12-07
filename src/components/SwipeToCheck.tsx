import { useRef, useState, type ReactNode } from 'react';
import { Icon } from './ui';

/**
 * Swipe the wrapped card to the right to mark it watched (like archiving in a mail app).
 * Vertical scrolling still works; a swipe that's let go early springs back.
 */
export function SwipeToCheck({ onSwipe, children }: { onSwipe: () => void; children: ReactNode }) {
  const [dx, setDx] = useState(0);
  const [animate, setAnimate] = useState(false);
  const drag = useRef<{ x: number; y: number; width: number; swiping: boolean } | null>(null);
  const justSwiped = useRef(false);
  const threshold = (w: number) => Math.min(140, w * 0.35);

  const end = (cancelled: boolean) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.swiping) return;
    justSwiped.current = true; // the click that follows the swipe shouldn't open the show
    setTimeout(() => (justSwiped.current = false), 50);
    setAnimate(true);
    if (!cancelled && dx >= threshold(d.width)) {
      setDx(d.width);
      setTimeout(() => {
        onSwipe();
        setAnimate(false);
        setDx(0);
      }, 180);
    } else {
      setDx(0);
    }
  };

  const w = drag.current?.width ?? 300;
  const progress = Math.min(1, dx / threshold(w));

  return (
    <div
      className={`swipe${dx > 0 ? ' active' : ''}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        drag.current = { x: e.clientX, y: e.clientY, width: e.currentTarget.offsetWidth, swiping: false };
        setAnimate(false);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const mx = e.clientX - d.x;
        const my = e.clientY - d.y;
        if (!d.swiping) {
          if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) {
            drag.current = null; // it's a scroll
            return;
          }
          if (mx < 12 || mx < Math.abs(my) * 1.3) return;
          d.swiping = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        setDx(Math.max(0, mx));
      }}
      onPointerUp={() => end(false)}
      onPointerCancel={() => end(true)}
      onClickCapture={(e) => {
        if (justSwiped.current) {
          e.stopPropagation();
          e.preventDefault();
        }
      }}
    >
      <div className={`swipe-bg${progress >= 1 ? ' ready' : ''}`} style={{ opacity: Math.max(0.25, progress) }} aria-hidden>
        <Icon name="check" size={26} />
        <span>Watched</span>
      </div>
      <div className="swipe-fg" style={{ transform: `translateX(${dx}px)`, transition: animate ? 'transform 0.18s ease-out' : 'none' }}>
        {children}
      </div>
    </div>
  );
}
