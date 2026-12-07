import { useStore } from '../store';
import type { Rating } from '../types';
import { fmtStars, REACTIONS, reactionEmoji } from '../lib/ratings';
import { haptic } from '../lib/util';

function StarSvg({ size, filled }: { size: number; filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <path
        d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Stars (0.5-5, in half steps) plus one optional reaction face.
 * Tap the left half of a star for a half star, the right half for a whole one.
 * Tapping the current choice again clears it.
 */
export function RatingPanel({ ratingKey, title = 'Your rating', compact = false }: { ratingKey: string; title?: string; compact?: boolean }) {
  const rating = useStore((s) => s.ratings[ratingKey]);
  const setRating = useStore((s) => s.setRating);
  const stars = rating?.stars ?? 0;
  const size = compact ? 28 : 36;

  const pickStars = (n: number) => {
    haptic();
    setRating(ratingKey, { stars: stars === n ? null : n });
  };

  return (
    <div className={`panel rating-panel${compact ? ' compact' : ''}`}>
      <div className="row between">
        <b>{title}</b>
        <span className="row">
          {stars > 0 && <span className="stars-value">{fmtStars(stars)} / 5</span>}
          {rating && (
            <button className="text-btn" onClick={() => setRating(ratingKey, { stars: null, reaction: null })}>
              Clear
            </button>
          )}
        </span>
      </div>
      <div className="stars" role="group" aria-label="Stars">
        {[1, 2, 3, 4, 5].map((n) => {
          const fill = stars >= n ? 1 : stars >= n - 0.5 ? 0.5 : 0;
          return (
            <span key={n} className="star" style={{ width: size, height: size }}>
              <StarSvg size={size} filled={false} />
              {fill > 0 && (
                <span className="star-fill" style={fill === 0.5 ? { clipPath: 'inset(0 50% 0 0)' } : undefined}>
                  <StarSvg size={size} filled />
                </span>
              )}
              <button className="star-half left" aria-label={`${fmtStars(n - 0.5)} stars`} onClick={() => pickStars(n - 0.5)} />
              <button className="star-half right" aria-label={`${n} stars`} onClick={() => pickStars(n)} />
            </span>
          );
        })}
      </div>
      <div className="reactions">
        {REACTIONS.map((r) => {
          const on = rating?.reaction === r.id;
          return (
            <button
              key={r.id}
              className={`reaction${on ? ' on' : ''}`}
              aria-pressed={on}
              aria-label={r.label}
              title={r.label}
              onClick={() => {
                haptic();
                setRating(ratingKey, { reaction: on ? null : r.id });
              }}
            >
              <span className="emoji">{r.emoji}</span>
              {!compact && <span className="reaction-label">{r.label}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Small badge for thumbnails and season rows, e.g. "😍 ★4.5". */
export function RatingBadge({ rating, inline = false }: { rating?: Rating; inline?: boolean }) {
  if (!rating || (!rating.stars && !rating.reaction)) return null;
  return (
    <span
      className={`rating-badge${inline ? ' inline' : ''}`}
      aria-label={`Rated${rating.stars ? ` ${fmtStars(rating.stars)} stars` : ''}`}
    >
      {rating.reaction && <span className="emoji">{reactionEmoji(rating.reaction)}</span>}
      {rating.stars ? <span>★{fmtStars(rating.stars)}</span> : null}
    </span>
  );
}
