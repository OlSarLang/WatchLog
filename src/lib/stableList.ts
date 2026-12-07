import { useRef } from 'react';

/**
 * Keep a list's order and contents fixed while you're on the page, so marking things doesn't
 * make titles jump around or vanish under your finger. Each item still shows its live state
 * (green check etc.). The list is re-sorted when `resetKey` changes (other tab, sort, filter,
 * search) or when you come back to the page.
 *
 * `lookup` finds items that have left `items` since (e.g. a movie marked watched while on the
 * Watchlist tab), so they stay visible until the next re-sort.
 */
export function useStableList<T>(items: T[], keyOf: (item: T) => string, resetKey: string, lookup?: (key: string) => T | undefined): T[] {
  const snap = useRef<{ reset: string; keys: string[] } | null>(null);
  if (!snap.current || snap.current.reset !== resetKey) snap.current = { reset: resetKey, keys: items.map(keyOf) };

  const current = new Map(items.map((i) => [keyOf(i), i]));
  const out: T[] = [];
  const placed = new Set<string>();
  for (const k of snap.current.keys) {
    const item = current.get(k) ?? lookup?.(k);
    if (item && !placed.has(k)) {
      out.push(item);
      placed.add(k);
    }
  }
  // Newcomers (e.g. data that just loaded, or an Undo) go at the end, and stay there.
  for (const i of items) {
    const k = keyOf(i);
    if (!placed.has(k)) {
      out.push(i);
      placed.add(k);
      snap.current.keys.push(k);
    }
  }
  return out;
}
