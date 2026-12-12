import { useMemo, useState } from 'react';
import { useStore } from '../store';
import type { Ep, TrackedShow } from '../types';
import { fmtEp } from '../lib/episodes';
import { movieReleaseEvents } from '../lib/releases';
import { DAY, fmtDate, relativeDay, todayStr } from '../lib/util';
import { go } from '../lib/router';
import { Empty, Icon, Poster } from '../components/ui';
import { downloadCalendar } from '../lib/ics';
import { toast } from '../lib/toast';
import { errMsg } from '../lib/util';

interface Item {
  date: string;
  href: string;
  title: string;
  sub: string;
  poster: string | null;
  key: string;
}

interface AiringItem {
  show: TrackedShow;
  airDate: string;
  ep: Ep;
}

function weekdayLabel(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00');
  const today = new Date(todayStr() + 'T00:00:00');
  const diffDays = Math.round((d.getTime() - today.getTime()) / DAY);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  return d.toLocaleDateString(undefined, { weekday: 'short' });
}

/** Shows you're watching with a next episode airing in the next 7 days — a quick glance, no permission needed. */
function AiringThisWeek({ items }: { items: AiringItem[] }) {
  if (!items.length) return null;
  return (
    <>
      <h2 className="section">Airing this week</h2>
      <div className="airing-strip">
        {items.map((a) => (
          <div key={a.show.id} className="airing-card" role="link" onClick={() => go(`/show/${a.show.id}`)}>
            <Poster path={a.show.posterPath} title={a.show.name} size="w92" />
            <div className="muted small">{weekdayLabel(a.airDate)}</div>
            <div className="small">{fmtEp(a.ep.season, a.ep.episode)}</div>
          </div>
        ))}
      </div>
    </>
  );
}

/** Air dates for new episodes, and release dates for watchlist movies, grouped by day. */
export function UpcomingList() {
  const shows = useStore((s) => s.shows);
  const movies = useStore((s) => s.movies);

  const airingThisWeek = useMemo(() => {
    const today = todayStr();
    const end = todayStr(new Date(Date.now() + 6 * DAY));
    const items: AiringItem[] = [];
    for (const show of Object.values(shows)) {
      if (show.status !== 'watching') continue;
      const next = show.nextToAir;
      if (next?.airDate && next.airDate >= today && next.airDate <= end) {
        items.push({ show, airDate: next.airDate, ep: { season: next.season, episode: next.episode } });
      }
    }
    items.sort((a, b) => a.airDate.localeCompare(b.airDate));
    return items;
  }, [shows]);

  const groups = useMemo(() => {
    const today = todayStr();
    const items: Item[] = [];
    for (const s of Object.values(shows)) {
      const n = s.nextToAir;
      if (s.status === 'dropped' || !n?.airDate || n.airDate < today) continue;
      items.push({
        key: `s${s.id}`,
        date: n.airDate,
        href: `/show/${s.id}`,
        title: s.name,
        sub: `${fmtEp(n.season, n.episode)}${n.name && !/^Episode \d+$/.test(n.name) ? ` · ${n.name}` : ''}`,
        poster: s.posterPath,
      });
    }
    for (const m of Object.values(movies)) {
      if (m.status !== 'watchlist') continue;
      for (const r of movieReleaseEvents(m)) {
        if (r.date < today) continue;
        items.push({ key: `m${m.id}${r.kind}`, date: r.date, href: `/movie/${m.id}`, title: m.title, sub: r.label, poster: m.posterPath });
      }
    }
    items.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
    const map = new Map<string, Item[]>();
    for (const i of items) map.set(i.date, [...(map.get(i.date) ?? []), i]);
    return [...map.entries()];
  }, [shows, movies]);

  if (groups.length === 0) {
    return (
      <>
        <AiringThisWeek items={airingThisWeek} />
        <Empty title="Nothing scheduled" icon="calendar">
          <p>Air dates for new episodes of your shows, and release dates for movies on your watchlist, will show up here.</p>
        </Empty>
      </>
    );
  }

  return (
    <>
      <AiringThisWeek items={airingThisWeek} />
      {groups.map(([date, items]) => (
        <section key={date}>
          <h2 className="section">
            {relativeDay(date)} <span className="faint">· {fmtDate(date)}</span>
          </h2>
          <div className="list">
            {items.map((i) => (
              <div className="card compact" role="link" key={i.key} onClick={() => go(i.href)}>
                <Poster path={i.poster} title={i.title} size="w92" />
                <div className="card-body">
                  <div className="card-title">{i.title}</div>
                  <div className="muted small ellipsis">{i.sub}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

/** Download an .ics file of everything upcoming, to add to Google / Apple / Outlook calendar. */
export function CalendarExportButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="icon-btn"
      disabled={busy}
      aria-label="Add to my calendar"
      title="Add to my calendar"
      onClick={async () => {
        setBusy(true);
        try {
          const n = await downloadCalendar();
          toast(n ? `Calendar file with ${n} dates downloaded. Open it to add them to your calendar.` : 'Nothing upcoming to add yet', undefined, 6000);
        } catch (e) {
          toast(`Couldn't make the calendar file: ${errMsg(e)}`);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Icon name="calendarPlus" size={21} />
    </button>
  );
}
