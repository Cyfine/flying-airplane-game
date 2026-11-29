import { createWorld } from './worldgen.js';

/**
 * The single source of truth for the shape of the world: see worldgen.js.
 * (climate → regions → rivers → landmarks: see worldgen.js)
 */
export const createHeightfield = (seed) => createWorld(seed);

/**
 * Triangulation shared by the mesh and collision: in grid cell (i, j) the diagonal
 * runs from (i+1, j) to (i, j+1). Returns the exact height of the rendered surface.
 * @param {Float32Array} h  (seg+1)^2 heights, row-major by z then x
 */
export function sampleGrid(h, seg, cellSize, lx, lz) {
  const gx = Math.min(Math.max(lx / cellSize, 0), seg - 1e-6);
  const gz = Math.min(Math.max(lz / cellSize, 0), seg - 1e-6);
  const i = Math.floor(gx), j = Math.floor(gz);
  const fx = gx - i, fz = gz - j;
  const row = seg + 1;
  const ha = h[j * row + i];
  const hb = h[j * row + i + 1];
  const hc = h[(j + 1) * row + i];
  const hd = h[(j + 1) * row + i + 1];
  if (fx + fz <= 1) return ha + (hb - ha) * fx + (hc - ha) * fz;
  return hd + (hc - hd) * (1 - fx) + (hb - hd) * (1 - fz);
}
