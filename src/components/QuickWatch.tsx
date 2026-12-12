import { useState } from 'react';
import { useStore } from '../store';
import { isEnded, progress } from '../lib/episodes';
import { getMovie, toTrackedMovie } from '../lib/tmdb';
import { toast } from '../lib/toast';
import { errMsg, haptic } from '../lib/util';
import { Icon } from './ui';

const EMPTY: Record<string, number> = {};

/**
 * Round ✓ on poster thumbnails. Movie: tap toggles watched / watchlist (a single, safe flip).
 * Show: not clickable — marking episodes watched belongs on the show's own page, so here the
 * checkmark only ever displays status (watching/caught-up/finished); a stray tap in the grid
 * can't wipe out a show's progress.
 * Titles not in the library yet are added automatically. Every action has an Undo.
 *
 * `locked`: during multi-select, keeps showing the real watched/caught-up/finished status
 * (instead of swapping it out) but drops the click handler, so a tap falls through to the tile
 * underneath (toggling selection) rather than accidentally marking something watched.
 */
export function QuickWatchButton({ kind, id, title, locked }: { kind: 'tv' | 'movie'; id: number; title: string; locked?: boolean }) {
  const movie = useStore((s) => (kind === 'movie' ? s.movies[id] : undefined));
  const show = useStore((s) => (kind === 'tv' ? s.shows[id] : undefined));
  const w = useStore((s) => (kind === 'tv' ? s.watched[id] : undefined)) ?? EMPTY;
  const [busy, setBusy] = useState(false);

  const p = show ? progress(show, w) : null;
  const isWatched = kind === 'movie' ? movie?.status === 'watched' : !!show && (show.status === 'finished' || (!!p && p.aired > 0 && p.remaining === 0));
  // Finished: an ended show you've seen all of. Gets a green check instead of the yellow "caught up" one.
  // A watched movie is "finished" too, so it also gets the green check.
  const isFinished =
    kind === 'movie'
      ? movie?.status === 'watched'
      : !!show && (show.status === 'finished' || (isEnded(show) && !!p && p.aired > 0 && p.remaining === 0));
  // A tracked show with nothing aired yet has nothing to mark.
  if (show && p && p.aired === 0) return null;

  if (locked || kind === 'tv') {
    return (
      <span className={`quick-watch${isWatched ? ' on' : ''}${isFinished ? ' done' : ''}`} aria-hidden>
        <Icon name="check" size={18} />
      </span>
    );
  }

  const run = async () => {
    const st = useStore.getState();
    if (movie) {
      const prev = movie.status;
      const next = prev === 'watched' ? 'watchlist' : 'watched';
      st.setMovieStatus(id, next);
      toast(next === 'watched' ? `Marked ${title} as watched` : `${title} moved back to your watchlist`, {
        label: 'Undo',
        run: () => useStore.getState().setMovieStatus(id, prev),
      });
    } else {
      const d = await getMovie(id);
      st.saveMovie(toTrackedMovie(d, 'watched'));
      toast(`Marked ${d.title} as watched`, { label: 'Undo', run: () => useStore.getState().removeMovie(id) });
    }
  };

  return (
    <button
      className={`quick-watch${isWatched ? ' on' : ''}${isFinished ? ' done' : ''}`}
      disabled={busy}
      aria-pressed={isWatched}
      aria-label={isFinished ? `${title}: finished` : isWatched ? `${title}: watched` : `Mark ${title} as watched`}
      onClick={async (e) => {
        // The button sits inside the poster link: don't open the page.
        e.preventDefault();
        e.stopPropagation();
        if (busy) return;
        setBusy(true);
        try {
          await run();
          haptic();
        } catch (err) {
          toast(`Couldn't update: ${errMsg(err)}`);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Icon name="check" size={18} />
    </button>
  );
}
