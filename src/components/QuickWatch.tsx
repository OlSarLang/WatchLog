import { useState } from 'react';
import { useStore } from '../store';
import type { Ep } from '../types';
import { airedEpisodes, epKey, isEnded, progress } from '../lib/episodes';
import { getMovie, getShow, toTrackedMovie, toTrackedShow } from '../lib/tmdb';
import { toast } from '../lib/toast';
import { errMsg, haptic, plural } from '../lib/util';
import { Icon } from './ui';

const EMPTY: Record<string, number> = {};

/**
 * Round ✓ button for poster thumbnails.
 * Movie: toggles watched / watchlist. Show: marks every aired episode watched — if that's more
 * than one episode (i.e. this isn't just advancing to the next one), it asks first, same as
 * un-marking already did; both are easy to trigger by mistake otherwise.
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

  if (locked) {
    return (
      <span className={`quick-watch${isWatched ? ' on' : ''}${isFinished ? ' done' : ''}`} aria-hidden>
        <Icon name="check" size={18} />
      </span>
    );
  }

  const run = async () => {
    const st = useStore.getState();
    if (kind === 'movie') {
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
      return;
    }

    // Show
    let s = show;
    const wasTracked = !!s;
    if (!s) {
      s = toTrackedShow(await getShow(id), 'watching');
      st.saveShows([s]);
    }
    const current = useStore.getState().watched[id] ?? EMPTY;
    if (isWatched) {
      if (!confirm(`Mark all episodes of ${s.name} as unwatched?`)) return;
      const eps: Ep[] = Object.keys(current).map((k) => {
        const [season, episode] = k.split(':').map(Number);
        return { season, episode };
      });
      st.setWatched(id, eps, false);
      toast(`Unmarked ${s.name}`, { label: 'Undo', run: () => useStore.getState().setWatched(id, eps, true) });
      return;
    }
    const missing = [...airedEpisodes(s)].filter((e) => !current[epKey(e.season, e.episode)]);
    if (!missing.length) return;
    // Marking just the next episode is the common, low-stakes tap; marking a whole backlog at once
    // (easy to trigger by mistake on a show you're partway through) gets a confirmation first.
    if (missing.length > 1 && !confirm(`Mark all ${plural(missing.length, 'episode')} of ${s.name} as watched?`)) return;
    st.setWatched(id, missing, true);
    toast(`Marked ${plural(missing.length, 'episode')} of ${s.name} as watched`, {
      label: 'Undo',
      run: () => {
        if (wasTracked) useStore.getState().setWatched(id, missing, false);
        else useStore.getState().removeShow(id);
      },
    });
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
