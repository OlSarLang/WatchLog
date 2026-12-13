import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { img, setApiKey, tmdb, TmdbError } from '../lib/tmdb';
import { dismissToast, useToasts } from '../lib/toast';
import { back, go } from '../lib/router';
import { errMsg, plural, todayStr } from '../lib/util';
import { useStore } from '../store';
import { newToday } from '../lib/episodes';
import { useThemePref, type ThemePref } from '../lib/theme';

const ICONS: Record<string, ReactNode> = {
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </>
  ),
  back: <path d="M15 5l-7 7 7 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  chevron: <path d="M6 9l6 6 6-6" />,
  play: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 8.5v7l5.5-3.5z" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  tv: (
    <>
      <rect x="2" y="7" width="20" height="14" rx="2" />
      <path d="M8 2l4 4 4-4" />
    </>
  ),
  film: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M7 3v18M17 3v18M3 8h4M3 12h4M3 16h4M17 8h4M17 12h4M17 16h4" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
    </>
  ),
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  bookmark: <path d="M6 3h12v18l-6-4-6 4z" />,
  filter: <path d="M3 5h18l-7 8.5V19l-4 2v-7.5z" />,
  dice: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
      <circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" />
      <circle cx="15.5" cy="8.5" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
      <circle cx="8.5" cy="15.5" r="1.2" fill="currentColor" />
      <circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  moon: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />,
  monitor: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>
  ),
  list: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  share: (
    <>
      <path d="M12 3v12M7.5 7.5L12 3l4.5 4.5" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </>
  ),
  calendarPlus: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" />
    </>
  ),
  shield: (
    <>
      <path d="M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6z" />
      <path d="M12 7.5l1.3 2.7 3 .4-2.2 2.1.5 3-2.6-1.4-2.6 1.4.5-3-2.2-2.1 3-.4z" />
    </>
  ),
  qr: (
    <>
      <rect x="3.5" y="3.5" width="6" height="6" rx="1" />
      <rect x="14.5" y="3.5" width="6" height="6" rx="1" />
      <rect x="3.5" y="14.5" width="6" height="6" rx="1" />
      <path d="M14.5 14.5h2.5v2.5M20.5 14.5v.01M14.5 20.5h.01M17.5 20.5h3v-3" />
    </>
  ),
  camera: (
    <>
      <path d="M3 8.5A1.5 1.5 0 0 1 4.5 7h3L9 4.5h6L16.5 7h3A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h10M18 7h2M4 17h2M8 17h12" />
      <circle cx="16" cy="7" r="2.2" />
      <circle cx="6" cy="17" r="2.2" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3.5 6.5l8.5 6.5 8.5-6.5" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19 4 20z" />
      <path d="M13.5 6.5l3.5 3.5" />
    </>
  ),
};

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 22, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {ICONS[name]}
    </svg>
  );
}

export function Poster({
  path,
  title,
  size = 'w342',
  badge,
}: {
  path?: string | null;
  title: string;
  size?: 'w92' | 'w185' | 'w342';
  badge?: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const src = img(path, size);
  return (
    <div className="poster">
      {src && !failed ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className={loaded ? 'loaded' : ''}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{title}</span>
      )}
      {badge}
    </div>
  );
}

export function PageHeader({
  title,
  search = true,
  showBack = false,
  hideTitle = false,
  children,
}: {
  title: string;
  search?: boolean;
  showBack?: boolean;
  /** For the 4 main tabs: the top nav already shows this exact label, so repeating it as a big
   * heading right below is redundant. Keeps the same spacing (a flex-grow spacer instead of the
   * h1) so the header's buttons stay put. */
  hideTitle?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className="page-header">
      {showBack && (
        <button className="icon-btn" onClick={back} aria-label="Back">
          <Icon name="back" />
        </button>
      )}
      {hideTitle ? <div className="grow" /> : <h1>{title}</h1>}
      {children}
      {search && (
        <button className="icon-btn" onClick={() => go('/search')} aria-label="Search">
          <Icon name="search" />
        </button>
      )}
    </header>
  );
}

/** Progress bar. `tone` colors it to match the show's state (see `showTone` in lib/episodes.ts). */
export function ProgressBar({ value, max, tone }: { value: number; max: number; tone?: 'plan' | 'watching' | 'caughtup' | 'done' | 'dropped' }) {
  return (
    <div className={`progress${tone ? ` ${tone}` : ''}`}>
      <div style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%` }} />
    </div>
  );
}

export function CheckCircle({
  checked,
  disabled,
  onClick,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onClick: (e: React.MouseEvent) => void;
  label: string;
}) {
  return (
    <button
      className={`check-circle${checked ? ' on' : ''}`}
      disabled={disabled}
      onClick={onClick}
      aria-pressed={checked}
      aria-label={label}
    >
      <Icon name="check" size={18} />
    </button>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          className={`tab${value === t.id ? ' active' : ''}`}
          onClick={() => {
            if (value !== t.id) window.scrollTo(0, 0);
            onChange(t.id);
          }}
        >
          <span className="tab-label">{t.label}</span>
          {t.count !== undefined && <span className="tab-count">{t.count.toLocaleString()}</span>}
        </button>
      ))}
    </div>
  );
}

export const Spinner = () => <div className="spinner" />;

/** "MCU" button in the Shows / Movies headers; opens the MCU page pre-filtered to that kind. */
export function McuButton({ kind }: { kind: 'tv' | 'movie' }) {
  return (
    <button className="btn small mcu-btn" onClick={() => go(`/mcu/${kind}`)} aria-label="Marvel Cinematic Universe">
      <Icon name="shield" size={16} /> MCU
    </button>
  );
}

export function Empty({ title, icon = 'film', children }: { title: string; icon?: IconName; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} size={32} className="empty-icon" />
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div className="toaster">
      {toasts.map((t) => (
        <div className="toast" key={t.id}>
          <span className="grow">{t.msg}</span>
          {t.action && (
            <button
              onClick={() => {
                t.action!.run();
                dismissToast(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

const TABS = [
  { route: 'upnext', href: '#/', label: 'Up Next', icon: 'play' },
  { route: 'shows', href: '#/shows', label: 'Shows', icon: 'tv' },
  { route: 'movies', href: '#/movies', label: 'Movies', icon: 'film' },
  { route: 'profile', href: '#/profile', label: 'Profile', icon: 'user' },
] as const;

/** Number of shows you're watching with a new, unwatched episode out today. */
function useNewTodayCount() {
  const shows = useStore((s) => s.shows);
  const watched = useStore((s) => s.watched);
  const today = todayStr();
  return useMemo(() => Object.values(shows).filter((s) => newToday(s, watched[s.id], today)).length, [shows, watched, today]);
}

export function TopNav({ active }: { active: string }) {
  const newCount = useNewTodayCount();
  return (
    <nav className="top-nav">
      <div className="inner">
        {TABS.map((t) => (
          <a
            key={t.route}
            href={t.href}
            className={active === t.route ? 'active' : ''}
            title={t.route === 'upnext' && newCount > 0 ? `${plural(newCount, 'show')} with a new episode out today` : undefined}
          >
            <span className="nav-icon">
              <Icon name={t.icon} size={24} />
              {t.route === 'upnext' && newCount > 0 && (
                <span className="nav-dot" aria-label={`${newCount} new today`}>
                  {newCount}
                </span>
              )}
            </span>
            <span>{t.label}</span>
          </a>
        ))}
      </div>
      <div className="nav-theme">
        <ThemeSwitcher />
      </div>
    </nav>
  );
}

const THEME_OPTIONS: { id: ThemePref; label: string; icon: 'monitor' | 'sun' | 'moon' }[] = [
  { id: 'system', label: 'Match device', icon: 'monitor' },
  { id: 'light', label: 'Light', icon: 'sun' },
  { id: 'dark', label: 'Dark', icon: 'moon' },
];

/** Round button with a small Light / Dark / Match device menu. */
export function ThemeSwitcher() {
  const [pref, setPref] = useThemePref();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const current = THEME_OPTIONS.find((o) => o.id === pref)!;
  return (
    <div className="theme-switcher" ref={ref}>
      <button className="icon-btn" onClick={() => setOpen((x) => !x)} aria-label="Theme" aria-expanded={open} title="Theme">
        <Icon name={current.icon} size={20} />
      </button>
      {open && (
        <div className="menu" role="menu">
          {THEME_OPTIONS.map((o) => (
            <button
              key={o.id}
              role="menuitemradio"
              aria-checked={pref === o.id}
              className={pref === o.id ? 'active' : ''}
              onClick={() => {
                setPref(o.id);
                setOpen(false);
              }}
            >
              <Icon name={o.icon} size={18} />
              <span className="grow">{o.label}</span>
              {pref === o.id && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function KeyForm({ onSaved }: { onSaved: () => void }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!key.trim()) return;
    setBusy(true);
    setError('');
    try {
      await tmdb('/configuration', {}, key.trim());
      setApiKey(key);
      onSaved();
    } catch (err) {
      setError(
        err instanceof TmdbError && err.status === 401
          ? 'TMDB rejected that key. Check that you copied all of it.'
          : `Couldn't check the key: ${errMsg(err)}`,
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="stack">
      <input
        type="text"
        placeholder="Paste API key or Read Access Token"
        value={key}
        onChange={(e) => setKey(e.target.value)}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
      />
      {error && <p className="error">{error}</p>}
      <button className="btn primary block" disabled={busy || !key.trim()}>
        {busy ? 'Checking…' : 'Save key'}
      </button>
    </form>
  );
}
