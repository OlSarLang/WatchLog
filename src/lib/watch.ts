/**
 * "Where to watch" data. TMDB provides this per country, sourced from JustWatch.
 * It says which services carry a title, but not links into those services, so tapping a
 * service opens that service's own search for the title (which usually opens its app on phones).
 */
import { tmdb } from './tmdb';

export interface Provider {
  provider_id: number;
  provider_name: string;
  logo_path: string | null;
  display_priority?: number;
}

export interface CountryProviders {
  link?: string; // TMDB "watch" page with JustWatch links straight to the title
  flatrate?: Provider[];
  free?: Provider[];
  ads?: Provider[];
  rent?: Provider[];
  buy?: Provider[];
}

const REGION_KEY = 'watchlog.region';

/** The user's streaming country: saved choice, else guessed from the device language, else US. */
export function getRegion(): string {
  const saved = localStorage.getItem(REGION_KEY);
  if (saved) return saved;
  for (const lang of navigator.languages ?? [navigator.language]) {
    try {
      const region = new Intl.Locale(lang).maximize().region;
      if (region && /^[A-Z]{2}$/.test(region)) return region;
    } catch {
      /* ignore malformed locale */
    }
  }
  return 'US';
}

export function setRegion(code: string) {
  localStorage.setItem(REGION_KEY, code);
}

export function regionName(code: string) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

const cache = new Map<string, Promise<CountryProviders | null>>();

export function getWatchProviders(kind: 'tv' | 'movie', id: number, region = getRegion()) {
  const key = `${kind}:${id}:${region}`;
  if (!cache.has(key)) {
    const p = tmdb<{ results: Record<string, CountryProviders> }>(`/${kind}/${id}/watch/providers`).then(
      (r) => r.results?.[region] ?? null,
    );
    p.catch(() => cache.delete(key)); // let a failed request be retried
    cache.set(key, p);
  }
  return cache.get(key)!;
}

let regionsPromise: Promise<{ code: string; name: string }[]> | null = null;

export function getRegions() {
  regionsPromise ??= tmdb<{ results: { iso_3166_1: string; english_name: string }[] }>('/watch/providers/regions')
    .then((r) => r.results.map((x) => ({ code: x.iso_3166_1, name: x.english_name })).sort((a, b) => a.name.localeCompare(b.name)))
    .catch((e) => {
      regionsPromise = null;
      throw e;
    });
  return regionsPromise;
}

/**
 * Search pages on each service, matched by provider name. Order matters: "channels" sold through
 * Amazon or Apple are watched there, so those are checked first.
 * The Disney+ and Max search URLs are best-effort; if a service changes its URLs, the link still
 * lands on that service's site.
 */
const SEARCH_LINKS: [RegExp, (q: string) => string][] = [
  [/amazon|prime video/i, (q) => `https://www.primevideo.com/search/?phrase=${q}`],
  [/apple tv/i, (q) => `https://tv.apple.com/search?term=${q}`],
  [/netflix/i, (q) => `https://www.netflix.com/search?q=${q}`],
  [/disney/i, (q) => `https://www.disneyplus.com/search?q=${q}`],
  [/^(hbo )?max\b/i, (q) => `https://play.max.com/search?q=${q}`],
  [/hulu/i, (q) => `https://www.hulu.com/search?q=${q}`],
  [/youtube/i, (q) => `https://www.youtube.com/results?search_query=${q}`],
  [/google play/i, (q) => `https://play.google.com/store/search?q=${q}&c=movies`],
  [/crunchyroll/i, (q) => `https://www.crunchyroll.com/search?q=${q}`],
];

export function providerLink(providerName: string, title: string): string | undefined {
  const q = encodeURIComponent(title);
  return SEARCH_LINKS.find(([re]) => re.test(providerName))?.[1](q);
}

/** Merge stream/free/with-ads into one list, without duplicates, in TMDB's display order. */
export function streamingProviders(p: CountryProviders) {
  return dedupe([...(p.flatrate ?? []), ...(p.free ?? []), ...(p.ads ?? [])]);
}

export function dedupe(list: Provider[]) {
  const seen = new Set<number>();
  return list
    .filter((x) => (seen.has(x.provider_id) ? false : (seen.add(x.provider_id), true)))
    .sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99));
}
