import type { ReactionId } from '../types';

// Ordered from best to worst reaction.
export const REACTIONS: { id: ReactionId; emoji: string; label: string }[] = [
  { id: 'wow', emoji: '🤯', label: 'Mind-blown' },
  { id: 'love', emoji: '😍', label: 'Loved it' },
  { id: 'happy', emoji: '😄', label: 'Happy' },
  { id: 'sad', emoji: '😢', label: 'Sad' },
  { id: 'bored', emoji: '😴', label: 'Boring' },
  { id: 'awful', emoji: '🤮', label: 'Awful' },
];

/** 4 -> "4", 4.5 -> "4.5" */
export const fmtStars = (n: number) => (n % 1 ? n.toFixed(1) : String(n));

/** Star values for pickers and filters: 0.5, 1, 1.5 ... 5 */
export const STAR_STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];

export const reactionEmoji =(id?: ReactionId) => REACTIONS.find((r) => r.id === id)?.emoji;
