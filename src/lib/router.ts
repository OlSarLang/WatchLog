import { useEffect, useState } from 'react';

export type RouteName =
  | 'upnext'
  | 'upcoming'
  | 'shows'
  | 'movies'
  | 'mcu'
  | 'discover'
  | 'profile'
  | 'search'
  | 'import'
  | 'show'
  | 'movie'
  | 'person'
  | 'fix'
  | 'history'
  | 'sync';
export interface Route {
  name: RouteName;
  id?: number;
  param?: string;
  hash: string;
}

const SIMPLE: RouteName[] = ['upcoming', 'shows', 'movies', 'mcu', 'discover', 'profile', 'search', 'import', 'fix', 'history', 'sync'];

export function parseHash(hash: string): Route {
  const [a = '', b] = hash.replace(/^#\/?/, '').split('/');
  if ((a === 'show' || a === 'movie' || a === 'person') && Number(b) > 0) return { name: a, id: Number(b), hash };
  if ((SIMPLE as string[]).includes(a)) return { name: a as RouteName, param: b, hash };
  return { name: 'upnext', hash: '#/' };
}

export function useRoute() {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export function go(path: string) {
  location.hash = path;
}

export function back() {
  if (history.length > 1) history.back();
  else go('/');
}
