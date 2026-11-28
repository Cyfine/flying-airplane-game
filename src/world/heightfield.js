import { createNoise2D, fbm, ridged, smoothstep, hash2 } from '../math/noise.js';

/**
 * The single source of truth for the shape of the world.
 *
 * domain-warped continents + ridged mountains masked to high ground
 *               + hills + beach shaping. Same function feeds the mesh (worker),
 *               the collision grid and tree placement, so what you see is what you hit.
 */
export function createHeightfield(seed) {
  const nContinent = createNoise2D(seed);
  const nMountain = createNoise2D(seed + 1);
  const nHill = createNoise2D(seed + 2);
  const nWarp = createNoise2D(seed + 3);
  const nForest = createNoise2D(seed + 4);

  function height(x, z) {
    // Domain warping: offset the lookup point by another noise field -> organic, non-grid shapes.
    const wx = x + 220 * fbm(nWarp, x * 0.0009, z * 0.0009, 3);
    const wz = z + 220 * fbm(nWarp, x * 0.0009 + 31.7, z * 0.0009 - 12.3, 3);

    const continent = fbm(nContinent, wx * 0.00032, wz * 0.00032, 4);
    const mountainMask = smoothstep(0.02, 0.42, continent);
    const m = ridged(nMountain, wx * 0.0015, wz * 0.0015, 5);
    const hills = fbm(nHill, x * 0.0055, z * 0.0055, 3);

    let h = continent * 240 + 34 + mountainMask * m * m * 560 + hills * 12;

    // Beach shaping: flatten the band just above sea level, keep lake beds shallow.
    if (h > 0) {
      const t = smoothstep(0, 14, h);
      h = h * (0.3 + 0.7 * t);
    } else {
      h *= 0.75;
    }
    return h;
  }

  /** Forest density in [0, 1]: where trees cluster. */
  function forest(x, z) {
    return smoothstep(-0.15, 0.45, fbm(nForest, x * 0.0035, z * 0.0035, 3));
  }

  return { height, forest, hash: (ix, iz) => hash2(ix, iz, seed) };
}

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
