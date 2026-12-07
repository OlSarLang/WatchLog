import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { fmtEp } from '../lib/episodes';
import { movieReleaseEvents } from '../lib/releases';
import { fmtDate, relativeDay, todayStr } from '../lib/util';
import { go } from '../lib/router';
import { Empty, Icon, PageHeader, Poster, Tabs } from '../components/ui';
import { downloadCalendar } from '../lib/ics';
import { toast } from '../lib/toast';
import { errMsg } from '../lib/util';
import { CalendarView } from './Calendar';

interface Item {
  date: string;
  href: string;
  title: string;
  sub: string;
  poster: string | null;
  key: string;
}

export function UpcomingPage() {
  const shows = useStore((s) => s.shows);
  const movies = useStore((s) => s.movies);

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

  const [view, setViewState] = useState<'list' | 'calendar'>(() =>
    sessionStorage.getItem('upcomingView') === 'calendar' ? 'calendar' : 'list',
  );
  const setView = (v: 'list' | 'calendar') => {
    sessionStorage.setItem('upcomingView', v);
    setViewState(v);
  };

  return (
    <>
      <PageHeader title="Upcoming">
        <CalendarExportButton />
      </PageHeader>
      <Tabs
        value={view}
        onChange={setView}
        tabs={[
          { id: 'list', label: 'List' },
          { id: 'calendar', label: 'Calendar' },
        ]}
      />
      {view === 'calendar' ? (
        <CalendarView />
      ) : groups.length === 0 ? (
        <Empty title="Nothing scheduled">
          <p>Air dates for new episodes of your shows, and release dates for movies on your watchlist, will show up here.</p>
        </Empty>
      ) : (
        groups.map(([date, items]) => (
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
        ))
      )}
    </>
  );
}

/** Download an .ics file of everything upcoming, to add to Google / Apple / Outlook calendar. */
function CalendarExportButton() {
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
