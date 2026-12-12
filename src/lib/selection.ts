import { useState } from 'react';

/**
 * Multi-select state for a library grid (long-press to start, tap to toggle more). Scoped to one
 * page/kind at a time; ids are TMDB ids of whatever's showing (shows or movies, never mixed).
 */
export function useSelection() {
  const [active, setActive] = useState(false);
  const [ids, setIds] = useState<Set<number>>(new Set());

  const enter = (id?: number) => {
    setActive(true);
    if (id !== undefined) setIds(new Set([id]));
  };
  const toggle = (id: number) =>
    setIds((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const exit = () => {
    setActive(false);
    setIds(new Set());
  };
  const selectAll = (allIds: number[]) => setIds(new Set(allIds));

  return { active, ids, enter, toggle, exit, selectAll };
}

export type Selection = ReturnType<typeof useSelection>;
