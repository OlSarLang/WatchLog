/** The user's country, used for "Where to watch" and release dates. */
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
