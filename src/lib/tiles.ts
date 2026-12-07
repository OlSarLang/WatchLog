/** Poster size on the Shows / Movies / MCU / people grids. Applied as <html data-tiles="…">. */
export type TileSize = 'small' | 'medium' | 'large';
const KEY = 'watchlog.tiles';

export function getTileSize(): TileSize {
  const v = localStorage.getItem(KEY);
  return v === 'small' || v === 'large' ? v : 'medium';
}

export function setTileSize(size: TileSize) {
  if (size === 'medium') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, size);
  document.documentElement.dataset.tiles = size;
}

export function initTileSize() {
  document.documentElement.dataset.tiles = getTileSize();
}
