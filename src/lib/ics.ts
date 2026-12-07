/**
 * "Add to calendar": an .ics file with upcoming episodes and movie releases, as all-day events.
 * It's a snapshot; export again later for newly announced dates. Event ids are stable, so most
 * calendar apps update the existing events instead of adding duplicates.
 */
import { useStore } from '../store';
import { fmtEp } from './episodes';
import { movieReleaseEvents } from './releases';
import { loadSeason } from './seasonCache';
import { DAY, downloadText, parseLocalDate, todayStr } from './util';

interface CalEvent {
  uid: string;
  date: string; // YYYY-MM-DD
  title: string;
  description: string;
  url: string;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const ymd = (d: string) => d.replace(/-/g, '');
const nextDay = (d: string) => todayStr(new Date(parseLocalDate(d).getTime() + DAY + 3_600_000));

/** Lines longer than 75 bytes must be folded (continued on the next line after a space). */
const enc = new TextEncoder();
function fold(line: string) {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length; // "å" is 2 bytes, emoji 4
    if (bytes + n > 74) {
      out.push(cur);
      cur = ' '; // continuation lines start with a space
      bytes = 1;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n');
}

function buildIcs(events: CalEvent[]) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Watchlog//Upcoming//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Watchlog'];
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}@watchlog`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(e.date)}`,
      `DTEND;VALUE=DATE:${ymd(nextDay(e.date))}`,
      `SUMMARY:${esc(e.title)}`,
      `DESCRIPTION:${esc(e.description)}`,
      `URL:${e.url}`,
      'TRANSP:TRANSPARENT', // shows as "free", doesn't block your calendar
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** Upcoming episodes (whole upcoming seasons, not just the next one) and watchlist movie releases. */
export async function upcomingEvents(): Promise<CalEvent[]> {
  const { shows, movies } = useStore.getState();
  const today = todayStr();
  const until = todayStr(new Date(Date.now() + 365 * DAY));
  const appUrl = location.href.split('#')[0];
  const events: CalEvent[] = [];

  await Promise.all(
    Object.values(shows).map(async (s) => {
      const next = s.nextToAir;
      if (s.status === 'dropped' || !next?.airDate || next.airDate < today) return;
      try {
        const eps = await loadSeason(s.id, next.season, DAY);
        for (const e of eps) {
          if (!e.air_date || e.air_date < today || e.air_date > until) continue;
          const code = fmtEp(e.season_number, e.episode_number);
          const name = e.name && !/^Episode \d+$/.test(e.name) ? e.name : '';
          events.push({
            uid: `ep-${s.id}-${e.season_number}-${e.episode_number}`,
            date: e.air_date,
            title: `${s.name} ${code}`,
            description: [name, e.overview].filter(Boolean).join('\n\n'),
            url: `${appUrl}#/show/${s.id}`,
          });
        }
      } catch {
        // Offline or not cached: at least the next episode we already know about.
        events.push({
          uid: `ep-${s.id}-${next.season}-${next.episode}`,
          date: next.airDate,
          title: `${s.name} ${fmtEp(next.season, next.episode)}`,
          description: next.name ?? '',
          url: `${appUrl}#/show/${s.id}`,
        });
      }
    }),
  );

  for (const m of Object.values(movies)) {
    if (m.status !== 'watchlist') continue;
    for (const r of movieReleaseEvents(m)) {
      if (r.date < today || r.date > until) continue;
      events.push({ uid: `movie-${m.id}-${r.kind}`, date: r.date, title: `${m.title}: ${r.label}`, description: '', url: `${appUrl}#/movie/${m.id}` });
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}

export async function downloadCalendar() {
  const events = await upcomingEvents();
  if (events.length) downloadText('watchlog-upcoming.ics', buildIcs(events), 'text/calendar');
  return events.length;
}

export const _test = { buildIcs, fold, esc };
