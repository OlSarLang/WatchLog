import { useEffect, useState } from 'react';

/** Poster size on the Shows / Movies / MCU / people grids. Applied as <html data-tiles="…">. */
export type TileSize = 'small' | 'medium' | 'large';
const KEY = 'watchlog.tiles';
export const TILE_SIZES: TileSize[] = ['small', 'medium', 'large'];

export function getTileSize(): TileSize {
  const v = localStorage.getItem(KEY);
  return v === 'small' || v === 'large' ? v : 'medium';
}

const listeners = new Set<(s: TileSize) => void>();

export function setTileSize(size: TileSize) {
  if (size === 'medium') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, size);
  document.documentElement.dataset.tiles = size;
  listeners.forEach((l) => l(size));
}

export function initTileSize() {
  document.documentElement.dataset.tiles = getTileSize();
}

/** Current size, kept in step across every grid button on screen. */
export function useTileSize() {
  const [size, setSize] = useState(getTileSize);
  useEffect(() => {
    listeners.add(setSize);
    return () => {
      listeners.delete(setSize);
    };
  }, []);
  return size;
}
