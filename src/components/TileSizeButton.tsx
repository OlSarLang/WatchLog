import { TILE_SIZES, setTileSize, useTileSize, type TileSize } from '../lib/tiles';

const LABEL: Record<TileSize, string> = { small: 'Small', medium: 'Medium', large: 'Large' };

/** Grid icon: more, smaller squares for small posters; fewer, bigger ones for large. */
function GridIcon({ size }: { size: TileSize }) {
  const n = size === 'small' ? 3 : size === 'medium' ? 2 : 1;
  const gap = 2;
  const cell = (18 - gap * (n - 1)) / n;
  const rects = [];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      rects.push(<rect key={`${r}${c}`} x={3 + c * (cell + gap)} y={3 + r * (cell + gap)} width={cell} height={cell} rx={n === 3 ? 1 : 2} />);
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} fill="currentColor" aria-hidden>
      {rects}
    </svg>
  );
}

/** Small button next to a grid: tap to cycle Small → Medium → Large posters (remembered). */
export function TileSizeButton() {
  const size = useTileSize();
  const next = TILE_SIZES[(TILE_SIZES.indexOf(size) + 1) % TILE_SIZES.length];
  return (
    <button
      className="tile-size-btn"
      onClick={() => setTileSize(next)}
      aria-label={`Poster size: ${LABEL[size]}. Tap for ${LABEL[next].toLowerCase()}.`}
      title={`Poster size: ${LABEL[size]}`}
    >
      <GridIcon size={size} />
    </button>
  );
}
