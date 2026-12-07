import { useEffect, useState } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'watchlog.theme';
const media = () => window.matchMedia('(prefers-color-scheme: light)');

export function getThemePref(): ThemePref {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

function resolved(pref: ThemePref): 'light' | 'dark' {
  return pref === 'system' ? (media().matches ? 'light' : 'dark') : pref;
}

/** Set data-theme on <html> and the browser toolbar colour. */
export function applyTheme(pref = getThemePref()) {
  const t = resolved(pref);
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f5f5f7' : '#0f1014');
}

const listeners = new Set<(p: ThemePref) => void>();

export function setThemePref(pref: ThemePref) {
  if (pref === 'system') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, pref);
  applyTheme(pref);
  listeners.forEach((l) => l(pref));
}

/** Call once at startup: applies the theme and follows the system setting when on "system". */
export function initTheme() {
  applyTheme();
  media().addEventListener('change', () => getThemePref() === 'system' && applyTheme('system'));
}

export function useThemePref() {
  const [pref, setPref] = useState(getThemePref);
  useEffect(() => {
    listeners.add(setPref);
    return () => {
      listeners.delete(setPref);
    };
  }, []);
  return [pref, setThemePref] as const;
}
