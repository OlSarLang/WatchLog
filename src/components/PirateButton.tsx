import { pirateUrl } from '../lib/pirate';

/** Opens the pirate search for `query` in a new tab. Renders nothing if the search URL is turned off. */
export function PirateButton({ query, label, small = false }: { query: string; label?: string; small?: boolean }) {
  const href = pirateUrl(query);
  if (!href) return null;
  return (
    <a
      className={label ? 'btn pirate-btn' : `pirate-icon${small ? ' small' : ''}`}
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={`Pirate search: ${query}`}
      title={query}
      onClick={(e) => e.stopPropagation()}
    >
      <span className="pirate-emoji" aria-hidden>
        ☠️
      </span>
      {label && <span>{label}</span>}
    </a>
  );
}
