import { SORT_IDS, SORT_LABELS, type SortId } from '../lib/library';
import { Icon } from './ui';
import { TileSizeButton } from './TileSizeButton';

/** Search box + sort menu above the Shows / Movies grids. */
export function LibraryToolbar({
  query,
  onQuery,
  sort,
  onSort,
  placeholder,
}: {
  query: string;
  onQuery: (q: string) => void;
  sort: SortId;
  onSort: (s: SortId) => void;
  placeholder: string;
}) {
  return (
    <div className="lib-toolbar">
      <label className="lib-search">
        <Icon name="search" size={18} />
        <input type="search" value={query} onChange={(e) => onQuery(e.target.value)} placeholder={placeholder} enterKeyHint="search" />
        {query && (
          <button type="button" onClick={() => onQuery('')} aria-label="Clear search">
            <Icon name="close" size={16} />
          </button>
        )}
      </label>
      <span className="select-wrap lib-sort">
        <select value={sort} onChange={(e) => onSort(e.target.value as SortId)} aria-label="Sort">
          {SORT_IDS.map((id) => (
            <option key={id} value={id}>
              {SORT_LABELS[id]}
            </option>
          ))}
        </select>
      </span>
      <TileSizeButton />
    </div>
  );
}
