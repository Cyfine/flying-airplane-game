import { createWorld } from './worldgen.js';

/**
 * The single source of truth for the shape of the world: see worldgen.js.
 * (climate → regions → rivers → landmarks: see worldgen.js)
 */
export const createHeightfield = (seed) => createWorld(seed);

/**
 * Which diagonal splits grid cell (a b / c d)? The one whose ends are closer in height: it runs
 * ALONG ridges, cliffs and shorelines instead of sawing across them. true = a–d, false = b–c.
 * The mesh (chunkBuilder) and collision (sampleGrid) both use this rule.
 */
export const diagAD = (ha, hb, hc, hd) => Math.abs(ha - hd) < Math.abs(hb - hc);

/**
 * Exact height of the rendered surface inside one chunk.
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
  if (diagAD(ha, hb, hc, hd)) {
    if (fz >= fx) return ha + (hd - hc) * fx + (hc - ha) * fz;      // triangle a c d
    return ha + (hb - ha) * fx + (hd - hb) * fz;                    // triangle a d b
  }
  if (fx + fz <= 1) return ha + (hb - ha) * fx + (hc - ha) * fz;    // triangle a c b
  return hd + (hc - hd) * (1 - fx) + (hb - hd) * (1 - fz);          // triangle b c d
}
