import type { Ep } from '../types';
import { fmtEp } from './episodes';

const KEY = 'watchlog.pirateUrl';
export const DEFAULT_PIRATE_URL = 'https://1337x.to/search/{query}/1/';

/** The search URL template; "{query}" is replaced by the search. Empty string = Pirate buttons hidden. */
export function getPirateTemplate() {
  return localStorage.getItem(KEY) ?? DEFAULT_PIRATE_URL;
}
export function setPirateTemplate(template: string) {
  localStorage.setItem(KEY, template.trim());
}

/**
 * Build a search like release names use: punctuation stripped, plus S01E01 / S01 / year.
 * "It's Always Sunny in Philadelphia" + S01E01 -> "Its Always Sunny in Philadelphia S01E01"
 */
export function pirateQuery(title: string, opts: { ep?: Ep; season?: number; year?: string } = {}) {
  const clean = title
    .replace(/['’]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const suffix = opts.ep
    ? fmtEp(opts.ep.season, opts.ep.episode)
    : opts.season !== undefined
      ? `S${String(opts.season).padStart(2, '0')}`
      : opts.year;
  return [clean, suffix].filter(Boolean).join(' ');
}

export function pirateUrl(query: string): string | undefined {
  const template = getPirateTemplate();
  if (!template) return undefined;
  const q = query.split(/\s+/).filter(Boolean).map(encodeURIComponent).join('+');
  return template.includes('{query}') ? template.replace('{query}', q) : template + q;
}
