import { useState } from 'react';
import type { Rating, ReactionId } from '../types';
import { availableToMe, getMyServices } from './services';

export interface Filters {
  minStars: number; // 0 = any
  maxStars: number; // 0 = any
  reactions: ReactionId[]; // match any of these
  genres: string[]; // must have all of these (Comedy + Crime = crime comedies)
  availableOnly: boolean; // only titles streaming on one of "my services"
  services: number[]; // narrow further to specific provider_ids of "my services" (match any)
}

export const NO_FILTERS: Filters = {
  minStars: 0,
  maxStars: 0,
  reactions: [],
  genres: [],
  availableOnly: false,
  services: [],
};

/** How many filter groups are switched on (for the badge on the Filter button). */
export const activeFilterCount = (f: Filters) =>
  (f.minStars || f.maxStars ? 1 : 0) +
  (f.reactions.length ? 1 : 0) +
  (f.genres.length ? 1 : 0) +
  (f.availableOnly || f.services.length ? 1 : 0);

/** Star and face filters only match items you've rated that way. */
export function matchesFilters(
  f: Filters,
  rating: Rating | undefined,
  genres: string[] | undefined,
  providerIds?: number[],
) {
  if (f.minStars && (!rating?.stars || rating.stars < f.minStars)) return false;
  if (f.maxStars && (!rating?.stars || rating.stars > f.maxStars)) return false;
  if (f.reactions.length && (!rating?.reaction || !f.reactions.includes(rating.reaction))) return false;
  if (f.genres.length && !f.genres.every((g) => genres?.includes(g))) return false;
  if (f.availableOnly && !availableToMe(providerIds, getMyServices())) return false;
  if (f.services.length && !providerIds?.some((id) => f.services.includes(id))) return false;
  return true;
}

/** Filter state remembered for the session, so it survives opening a show and coming back. */
export function useFilters(key: string) {
  const [filters, setState] = useState<Filters>(() => {
    try {
      return { ...NO_FILTERS, ...JSON.parse(sessionStorage.getItem(key) ?? '{}') };
    } catch {
      return NO_FILTERS;
    }
  });
  const setFilters = (f: Filters) => {
    sessionStorage.setItem(key, JSON.stringify(f));
    setState(f);
  };
  return [filters, setFilters] as const;
}

export function useSessionFlag(key: string) {
  const [on, setOn] = useState(() => sessionStorage.getItem(key) === '1');
  return [
    on,
    (v: boolean) => {
      sessionStorage.setItem(key, v ? '1' : '0');
      setOn(v);
    },
  ] as const;
}
