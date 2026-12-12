/** The user's preferred language for titles, overviews and cast/crew names from TMDB. */
const LANG_KEY = 'watchlog.language';

export function getLanguage(): string {
  const saved = localStorage.getItem(LANG_KEY);
  if (saved) return saved;
  const lang = (navigator.languages?.[0] ?? navigator.language ?? 'en').split('-')[0];
  return lang || 'en';
}

export function setLanguage(code: string) {
  localStorage.setItem(LANG_KEY, code);
}

export function languageName(code: string) {
  try {
    return new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
