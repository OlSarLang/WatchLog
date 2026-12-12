import { useEffect, useState } from 'react';
import { useStore, ratingKey } from '../store';
import { go } from '../lib/router';
import { haptic } from '../lib/util';
import { toast } from '../lib/toast';
import { RatingBadge } from './rating';
import { Icon, Poster } from './ui';

export interface PickItem {
  kind: 'tv' | 'movie';
  id: number;
  title: string;
  posterPath: string | null;
  year?: string;
  genres?: string[];
}

/**
 * Dice button: picks something at random from `items` (whatever the page is showing, so filters,
 * search and lists narrow it down). Works for shows and movies alike. When `genres` is given, the
 * result sheet offers mood chips to narrow the pool and re-roll within just that genre.
 */
export function RandomPickButton({ items, what, genres }: { items: PickItem[]; what: string; genres?: string[] }) {
  const [pick, setPick] = useState<PickItem | null>(null);
  const [mood, setMood] = useState<string | null>(null);

  const poolFor = (g: string | null) => (g ? items.filter((i) => i.genres?.includes(g)) : items);

  const roll = (g: string | null, avoid?: PickItem | null) => {
    const base = poolFor(g);
    const pool = base.length > 1 && avoid ? base.filter((i) => i.id !== avoid.id || i.kind !== avoid.kind) : base;
    if (!pool.length) {
      toast(`Nothing to pick from${g ? ` for ${g}` : ''}: your ${what} is empty with these filters`);
      return;
    }
    haptic();
    setMood(g);
    setPick(pool[Math.floor(Math.random() * pool.length)]);
  };

  return (
    <>
      <button className="icon-btn" onClick={() => roll(mood)} aria-label="Pick something for me" title="Pick something for me">
        <Icon name="dice" size={21} />
      </button>
      {pick && (
        <PickSheet
          item={pick}
          count={poolFor(mood).length}
          genres={genres}
          mood={mood}
          onMood={(g) => roll(g)}
          onAgain={() => roll(mood, pick)}
          onClose={() => setPick(null)}
        />
      )}
    </>
  );
}

function PickSheet({
  item,
  count,
  genres,
  mood,
  onMood,
  onAgain,
  onClose,
}: {
  item: PickItem;
  count: number;
  genres?: string[];
  mood: string | null;
  onMood: (g: string | null) => void;
  onAgain: () => void;
  onClose: () => void;
}) {
  const rating = useStore((s) => s.ratings[ratingKey(item.kind === 'tv' ? 'show' : 'movie', item.id)]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet pick-sheet" role="dialog" aria-label="Random pick" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn sheet-close" onClick={onClose} aria-label="Close">
          <Icon name="close" size={20} />
        </button>
        <div className="muted small">How about…</div>
        <div className="pick-poster" key={`${item.kind}${item.id}`}>
          <Poster path={item.posterPath} title={item.title} badge={<RatingBadge rating={rating} />} />
        </div>
        <h2>{item.title}</h2>
        <div className="muted small">{[item.year, item.genres?.slice(0, 3).join(', ')].filter(Boolean).join(' · ')}</div>
        {genres && genres.length > 0 && (
          <div className="mood-chips">
            <button className={`chip${!mood ? ' active' : ''}`} onClick={() => onMood(null)}>
              Any mood
            </button>
            {genres.map((g) => (
              <button key={g} className={`chip${mood === g ? ' active' : ''}`} onClick={() => onMood(g)}>
                {g}
              </button>
            ))}
          </div>
        )}
        <div className="row">
          <button className="btn grow" onClick={onAgain} disabled={count < 2}>
            <Icon name="dice" size={18} /> Another
          </button>
          <button
            className="btn primary grow"
            onClick={() => {
              onClose();
              go(`/${item.kind === 'tv' ? 'show' : 'movie'}/${item.id}`);
            }}
          >
            Open
          </button>
        </div>
      </div>
    </div>
  );
}
