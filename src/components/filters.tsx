import type { ReactionId } from '../types';
import { activeFilterCount, NO_FILTERS, type Filters } from '../lib/filters';
import { fmtStars, REACTIONS, STAR_STEPS } from '../lib/ratings';
import { getMyServices, useProviderMap } from '../lib/services';
import { go } from '../lib/router';
import { Icon } from './ui';

export function FilterButton({ filters, open, onToggle }: { filters: Filters; open: boolean; onToggle: () => void }) {
  const count = activeFilterCount(filters);
  return (
    <button className={`icon-btn filter-btn${open || count ? ' active' : ''}`} onClick={onToggle} aria-label="Filters" aria-expanded={open}>
      <Icon name="filter" />
      {count > 0 && <span className="filter-count">{count}</span>}
    </button>
  );
}

const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

export function FilterPanel({
  filters,
  onChange,
  genres,
  shown,
  total,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  genres: string[];
  shown: number;
  total: number;
}) {
  const setMin = (minStars: number) =>
    onChange({ ...filters, minStars, maxStars: filters.maxStars && minStars > filters.maxStars ? minStars : filters.maxStars });
  const setMax = (maxStars: number) =>
    onChange({ ...filters, maxStars, minStars: maxStars && filters.minStars > maxStars ? maxStars : filters.minStars });
  const myServices = getMyServices();
  const providerMap = useProviderMap();

  return (
    <div className="panel filter-panel">
      <div className="filter-group">
        <div className="filter-label">Stars</div>
        <div className="row">
          <label className="select-wrap">
            <span>Min</span>
            <select value={filters.minStars} onChange={(e) => setMin(Number(e.target.value))}>
              <option value={0}>Any</option>
              {STAR_STEPS.map((n) => (
                <option key={n} value={n}>
                  {fmtStars(n)} ★
                </option>
              ))}
            </select>
          </label>
          <label className="select-wrap">
            <span>Max</span>
            <select value={filters.maxStars} onChange={(e) => setMax(Number(e.target.value))}>
              <option value={0}>Any</option>
              {STAR_STEPS.map((n) => (
                <option key={n} value={n}>
                  {fmtStars(n)} ★
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="filter-group">
        <div className="filter-label">Reaction</div>
        <div className="filter-chips">
          {REACTIONS.map((r) => (
            <button
              key={r.id}
              className={`chip emoji-chip${filters.reactions.includes(r.id) ? ' active' : ''}`}
              aria-pressed={filters.reactions.includes(r.id)}
              aria-label={r.label}
              title={r.label}
              onClick={() => onChange({ ...filters, reactions: toggle<ReactionId>(filters.reactions, r.id) })}
            >
              {r.emoji}
            </button>
          ))}
        </div>
      </div>

      <div className="filter-group">
        <div className="filter-label">Genre</div>
        {genres.length ? (
          <div className="filter-chips">
            {genres.map((g) => (
              <button
                key={g}
                className={`chip${filters.genres.includes(g) ? ' active' : ''}`}
                aria-pressed={filters.genres.includes(g)}
                onClick={() => onChange({ ...filters, genres: toggle(filters.genres, g) })}
              >
                {g}
              </button>
            ))}
          </div>
        ) : (
          <p className="muted small">Genres are still loading for your library. They'll appear here shortly.</p>
        )}
      </div>

      <div className="filter-group">
        <div className="filter-label">Availability</div>
        {myServices.length ? (
          <div className="filter-chips">
            <button
              className={`chip${filters.availableOnly ? ' active' : ''}`}
              aria-pressed={filters.availableOnly}
              onClick={() => onChange({ ...filters, availableOnly: !filters.availableOnly })}
            >
              Available to me
            </button>
            {myServices.map((id) => {
              const name = providerMap.get(id)?.provider_name;
              if (!name) return null;
              return (
                <button
                  key={id}
                  className={`chip${filters.services.includes(id) ? ' active' : ''}`}
                  aria-pressed={filters.services.includes(id)}
                  onClick={() => onChange({ ...filters, services: toggle(filters.services, id) })}
                >
                  {name}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="muted small">
            <button className="text-btn" onClick={() => go('/profile')}>
              Pick your streaming services
            </button>{' '}
            to filter by what you can watch.
          </p>
        )}
      </div>

      <div className="row between">
        <span className="muted small">
          Showing {shown} of {total}
        </span>
        {activeFilterCount(filters) > 0 && (
          <button className="text-btn" onClick={() => onChange(NO_FILTERS)}>
            Clear filters
          </button>
        )}
      </div>
    </div>
  );
}
