import type { TrackedMovie } from '../types';

export interface ReleaseEvent {
  date: string; // YYYY-MM-DD
  label: string; // "In cinemas", "Streaming & digital", ...
  kind: 'cinema' | 'digital' | 'release';
}

/**
 * The release days of a movie for Upcoming and the calendar: cinema and digital (streaming/rent/buy)
 * dates for your country when known, otherwise TMDB's general release date.
 */
export function movieReleaseEvents(m: TrackedMovie): ReleaseEvent[] {
  const r = m.releases;
  if (r && (r.cinema || r.digital)) {
    const where = r.country && r.country !== r.region ? ` (${r.country})` : '';
    if (r.cinema && r.cinema === r.digital) return [{ date: r.cinema, label: `Cinemas & digital${where}`, kind: 'release' }];
    const out: ReleaseEvent[] = [];
    if (r.cinema) out.push({ date: r.cinema, label: `In cinemas${where}`, kind: 'cinema' });
    if (r.digital) out.push({ date: r.digital, label: `Streaming & digital${where}`, kind: 'digital' });
    return out;
  }
  return m.releaseDate ? [{ date: m.releaseDate, label: 'Movie release', kind: 'release' }] : [];
}
