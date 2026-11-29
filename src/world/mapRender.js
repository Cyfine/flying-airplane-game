/**
 * Top-down map of a square of the world: biome colour + hillshade, water by depth.
 * Pure (no three.js): used by the terrain worker for the in-game map and by tools/world-map.mjs.
 */
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function landColor(h, slope, A, jitter = 0.5) {
  let grass = mix([96, 176, 70], [150, 198, 84], jitter);
  grass = mix(grass, [196, 178, 104], Math.min(1, A[0] * 0.8));
  grass = mix(grass, [58, 132, 70], A[5] * 0.6);
  grass = mix(grass, [58, 56, 58], Math.min(1, A[2] * (0.55 + 0.45 * sst(40, 500, h))));   // ash and lava above the green shore
  let c = mix([231, 215, 162], [226, 196, 128], A[0]);
  c = mix(c, [205, 132, 84], A[1] * 0.7);
  c = mix(c, [62, 60, 64], A[2]);
  c = mix(c, grass, sst(2, 6.5, h) * (1 - sst(0.6, 0.95, A[0])));
  let rock = mix([140, 132, 124], [178, 98, 62], A[1]);
  if (A[1] > 0.05) rock = mix(rock, [226, 184, 138], A[1] * sst(0.55, 0.9, Math.sin(h * 0.068)));
  rock = mix(rock, [48, 46, 50], A[2]);
  c = mix(c, rock, Math.min(1, sst(0.2, 0.36, slope) + sst(240, 360, h - A[4]) * 0.6));
  c = mix(c, [244, 247, 251], sst(315, 345, h - A[4]) * (1 - sst(0.42, 0.62, slope)));
  if (A[3] > 0.02) c = mix(c, [255, 120, 30], A[3]);
  return c;
}

/** @returns {{ rgba: Uint8ClampedArray, heights: Float32Array, res: number }} */
export function renderMap(world, cx, cz, span, res) {
  const n = res + 1, step = span / res, x0 = cx - span / 2, z0 = cz - span / 2;
  const H = new Float32Array(n * n), At = new Float32Array(n * n * 8), Wl = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = x0 + i * step, z = z0 + j * step, k = j * n + i;
      H[k] = world.sampleAttr(x, z);
      At.set(world.attr, k * 8);
      Wl[k] = world.waterLevel(x, z);
    }
  }
  const rgba = new Uint8ClampedArray(res * res * 4), A = new Float32Array(8);
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const k = j * n + i, h = H[k];
      const dx = (H[k + 1] - h) / step, dz = (H[k + n] - h) / step;
      const inv = 1 / Math.hypot(dx, 1, dz), slope = 1 - inv;
      const shade = Math.max(0.35, Math.min(1.35, 0.78 + 1.6 * (-dx * -0.6 + -dz * -0.6) * inv));   // sun from the north-west
      for (let a = 0; a < 8; a++) A[a] = At[k * 8 + a];
      let c;
      const wl = Wl[k];
      if (h < wl) {
        const depth = wl - h;
        c = mix([108, 208, 196], [20, 84, 128], 1 - Math.exp(-depth * 0.07));
        if (depth < 1.2) c = mix([231, 215, 162], c, depth / 1.2);
      } else {
        c = landColor(h, slope, A, ((i * 7 + j * 13) % 10) / 10);
        c = [c[0] * shade, c[1] * shade, c[2] * shade];
      }
      const o = (j * res + i) * 4;
      rgba[o] = c[0]; rgba[o + 1] = c[1]; rgba[o + 2] = c[2]; rgba[o + 3] = 255;
    }
  }
  return { rgba, heights: H, res };
}
