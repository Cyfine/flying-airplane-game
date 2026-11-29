/**
 * Seedable 2D simplex noise + fractal helpers.
 * Pure functions, no three.js — shared by the main thread and the terrain worker,
 * so both sides produce bit-identical terrain from the same seed.
 */

/** Small, fast, deterministic PRNG. Returns floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed | 0;
  return function rand() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer hash of a 2D lattice point to [0, 1). Used for per-cell jitter. */
export function hash2(ix, iz, seed = 0) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const GRAD = new Float32Array([
  1, 1, -1, 1, 1, -1, -1, -1,
  1, 0, -1, 0, 0, 1, 0, -1,
]);

/** Returns noise(x, y) in roughly [-1, 1]. */
export function createNoise2D(seed) {
  const rand = mulberry32(seed);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = p[i]; p[i] = p[j]; p[j] = t;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  return function noise(x, y) {
    const s = (x + y) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G2;
    const x0 = x - (i - t);
    const y0 = y - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = 1 - i1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n = 0;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) { const g = (perm[ii + perm[jj]] & 7) << 1; t0 *= t0; n += t0 * t0 * (GRAD[g] * x0 + GRAD[g + 1] * y0); }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) { const g = (perm[ii + i1 + perm[jj + j1]] & 7) << 1; t1 *= t1; n += t1 * t1 * (GRAD[g] * x1 + GRAD[g + 1] * y1); }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 > 0) { const g = (perm[ii + 1 + perm[jj + 1]] & 7) << 1; t2 *= t2; n += t2 * t2 * (GRAD[g] * x2 + GRAD[g + 1] * y2); }
    return 70 * n;
  };
}

/** Fractal Brownian motion: sum of octaves with halving amplitude. */
export function fbm(noise, x, y, octaves, lacunarity = 2, gain = 0.5) {
  let sum = 0, amp = 1, freq = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x * freq, y * freq);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

/** Ridged multifractal: sharp crests, the look of eroded mountain ranges. Range [0, 1]. */
export function ridged(noise, x, y, octaves) {
  let sum = 0, amp = 0.5, freq = 1, weight = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    let n = 1 - Math.abs(noise(x * freq, y * freq));
    n *= n;
    n *= weight;
    weight = Math.min(1, Math.max(0, n * 2));
    sum += n * amp;
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum / norm;
}

export const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Simplex noise that also returns its analytic gradient (written to `grad`).
 * The gradient is what turns a scalar field into geometry: |n| / |∇n| is a distance to the
 * zero contour (rivers), and damping octaves by accumulated slope fakes hydraulic erosion.
 */
export function createNoise2Dd(seed) {
  const rand = mulberry32(seed);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = p[i]; p[i] = p[j]; p[j] = t;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const grad = { x: 0, y: 0 };

  function noise(x, y) {
    const s = (x + y) * F2;
    const i = Math.floor(x + s), j = Math.floor(y + s);
    const t = (i + j) * G2;
    const x0 = x - (i - t), y0 = y - (j - t);
    const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255;
    let n = 0, dx = 0, dy = 0;
    const t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 > 0) {
      const g = (perm[ii + perm[jj]] & 7) << 1, gx = GRAD[g], gy = GRAD[g + 1], d = gx * x0 + gy * y0, t2 = t0 * t0, t4 = t2 * t2;
      n += t4 * d; dx += t4 * gx - 8 * t2 * t0 * x0 * d; dy += t4 * gy - 8 * t2 * t0 * y0 * d;
    }
    const t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 > 0) {
      const g = (perm[ii + i1 + perm[jj + j1]] & 7) << 1, gx = GRAD[g], gy = GRAD[g + 1], d = gx * x1 + gy * y1, t2 = t1 * t1, t4 = t2 * t2;
      n += t4 * d; dx += t4 * gx - 8 * t2 * t1 * x1 * d; dy += t4 * gy - 8 * t2 * t1 * y1 * d;
    }
    const tt = 0.5 - x2 * x2 - y2 * y2;
    if (tt > 0) {
      const g = (perm[ii + 1 + perm[jj + 1]] & 7) << 1, gx = GRAD[g], gy = GRAD[g + 1], d = gx * x2 + gy * y2, t2 = tt * tt, t4 = t2 * t2;
      n += t4 * d; dx += t4 * gx - 8 * t2 * tt * x2 * d; dy += t4 * gy - 8 * t2 * tt * y2 * d;
    }
    grad.x = 70 * dx; grad.y = 70 * dy;
    return 70 * n;
  }
  noise.grad = grad;
  return noise;
}

/**
 * "Eroded" fBm (after Inigo Quilez): each octave is damped by the slope accumulated so far,
 * so steep flanks stay smooth while flat valley floors and crests keep their detail —
 * the signature of water-carved terrain, at the price of ordinary noise. Range ≈ [-1, 1].
 */
export function erodedFbm(noiseD, x, y, octaves, k = 0.6) {
  let sum = 0, amp = 1, freq = 1, norm = 0, dx = 0, dy = 0;
  for (let o = 0; o < octaves; o++) {
    const n = noiseD(x * freq, y * freq);
    sum += amp * n / (1 + k * (dx * dx + dy * dy));     // damped by the slope of the octaves below it
    dx += noiseD.grad.x * amp; dy += noiseD.grad.y * amp;
    norm += amp;
    amp *= 0.5;
    // rotate between octaves so the simplex lattice doesn't line up
    const rx = (x * 0.8 - y * 0.6), ry = (x * 0.6 + y * 0.8);
    x = rx; y = ry;
    freq *= 2.02;
  }
  return sum / norm;
}

/** Eroded ridged multifractal: sharp crests, smooth scree flanks, flat-floored valleys. Range [0, 1]. */
export function erodedRidged(noiseD, x, y, octaves, k = 0.5, gain = 0.5) {
  let sum = 0, amp = 0.5, freq = 1, weight = 1, norm = 0, dx = 0, dy = 0;
  for (let o = 0; o < octaves; o++) {
    const raw = noiseD(x * freq, y * freq);
    const sgn = raw > 0 ? -1 : 1;
    let n = 1 - Math.abs(raw);
    const gx = sgn * noiseD.grad.x * 2 * n, gy = sgn * noiseD.grad.y * 2 * n;
    n *= n;
    n *= weight;
    weight = Math.min(1, Math.max(0, n * 2));
    sum += n * amp / (1 + k * (dx * dx + dy * dy));      // damped by the slope of the octaves below it
    dx += gx * amp; dy += gy * amp;
    norm += amp;
    const rx = (x * 0.8 - y * 0.6), ry = (x * 0.6 + y * 0.8);
    x = rx; y = ry;
    freq *= 2.03;
    amp *= gain;
  }
  return sum / norm;
}

/**
 * Cellular (Worley) lookup: nearest jittered feature point in a grid of `cell`-sized squares.
 * Fills `out` = { d (distance), id (0..1 hash of the winning cell), px, pz (its position) }.
 * `chance` thins the points out: cells whose hash is above it are empty.
 */
export function worley(x, z, cell, seed, out, chance = 1) {
  const gx = Math.floor(x / cell), gz = Math.floor(z / cell);
  let best = Infinity, bid = 0, bx = 0, bz = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = gx + i, cz = gz + j;
      const id = hash2(cx, cz, seed);
      if (id > chance) continue;
      const px = (cx + 0.15 + 0.7 * hash2(cx, cz, seed + 1)) * cell, pz = (cz + 0.15 + 0.7 * hash2(cx, cz, seed + 2)) * cell;
      const d = (px - x) * (px - x) + (pz - z) * (pz - z);
      if (d < best) { best = d; bid = id / chance; bx = px; bz = pz; }
    }
  }
  out.d = Math.sqrt(best); out.id = bid; out.px = bx; out.pz = bz;
  return out;
}

/**
 * Seedable 3D value noise, unit variance (quintic-interpolated lattice of ±1 values, scaled).
 * Cheap and band-limited to about one lattice cell: the turbulence field sums a few octaves of it.
 */
export function createNoise3D(seed) {
  const sd = Math.imul(seed | 0, 0x9e3779b1);
  const h = (x, y, z) => {
    let n = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(z, 0xcb1ab31f) ^ sd;
    n = Math.imul(n ^ (n >>> 13), 0x5bd1e995);
    return ((n ^ (n >>> 15)) >>> 0) / 2147483648 - 1;
  };
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return function noise3D(x, y, z) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const u = fade(x - ix), v = fade(y - iy), w = fade(z - iz);
    const a = h(ix, iy, iz), b = h(ix + 1, iy, iz), c = h(ix, iy + 1, iz), d = h(ix + 1, iy + 1, iz);
    const e = h(ix, iy, iz + 1), f = h(ix + 1, iy, iz + 1), g = h(ix, iy + 1, iz + 1), k = h(ix + 1, iy + 1, iz + 1);
    const x00 = a + (b - a) * u, x10 = c + (d - c) * u, x01 = e + (f - e) * u, x11 = g + (k - g) * u;
    const y0 = x00 + (x10 - x00) * v, y1 = x01 + (x11 - x01) * v;
    return (y0 + (y1 - y0) * w) * NOISE3_GAIN;
  };
}
const NOISE3_GAIN = 2.5;     // 1 / rms of the raw interpolated lattice (measured: tools/turbulence-test.mjs)
