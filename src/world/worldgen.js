import {
  createNoise2D, createNoise2Dd, fbm, ridged, erodedRidged, worley, smoothstep, hash2,
} from '../math/noise.js';

/**
 * The shape of the world — an infinite one, so every layer must be a pure function of (x, z)
 * that only looks a bounded distance away. Interesting terrain needs global structure
 * (ranges, river systems, landmarks), so structure is built coarse-to-fine:
 *
 *   climate    ~40 km   continentalness / temperature / moisture fields
 *   regions    6.5 km   jittered Voronoi cells; each picks one LANDFORM recipe from the climate
 *   structure  1–5 km   river network (zero contour of a noise field), ridge lines, one landmark per cell
 *   detail     8 m      eroded noise, strata terraces, dunes, towers
 *
 * A point blends the recipes of the nearest cells, then landmark stamps are applied on top.
 * The same function feeds the mesh (in a worker, at four levels of detail), collision,
 * trees, the air model and the map — what you see is what you hit and what the wind hits.
 */
export const REGION = 6500;     // m per region cell
const BLEND = 1500;             // m of cross-fade between neighbouring regions
const RWARP = 780;              // m: how far region borders wander

/** attr = [arid, red rock, dark basalt, lava, snow-line shift (m), lush, forest density, pine share] */
export const LANDFORMS = [
  { id: 'archipelago', mean: 40, zh: '群岛', en: 'Archipelago', base: 20, attr: [0, 0, 0, 0, 0, 0, 1, 0.35], clim: [-0.15, 0.0, 0.2], bias: 0, map: [120, 190, 110] },
  { id: 'plains', mean: 15, zh: '平原河网', en: 'River plains', base: 15, attr: [0.05, 0, 0, 0, 300, 0.25, 1.15, 0.1], clim: [0.25, 0.1, 0.4], bias: 0, map: [150, 200, 100] },
  { id: 'alpine', mean: 650, zh: '雪山', en: 'Alpine range', base: 320, attr: [0, 0, 0, 0, 380, 0, 0.9, 0.9], clim: [0.5, -0.3, 0.2], bias: 0.18, map: [200, 200, 210] },
  { id: 'plateau', mean: 1350, zh: '高原', en: 'High plateau', base: 1350, attr: [0.72, 0.12, 0, 0, 1900, 0, 0.06, 0.8], clim: [0.7, -0.1, -0.4], bias: 0.25, map: [190, 180, 120] },
  { id: 'mesa', mean: 300, zh: '台地峡谷', en: 'Mesa & canyon', base: 300, attr: [0.8, 1, 0, 0, 1500, 0, 0.04, 0.3], clim: [0.4, 0.5, -0.5], bias: 0, map: [200, 120, 80] },
  { id: 'fjord', mean: 300, zh: '峡湾', en: 'Fjords', base: 120, attr: [0, 0, 0.15, 0, -40, 0, 0.9, 0.95], clim: [-0.05, -0.6, 0.3], bias: 0, map: [110, 140, 150] },
  { id: 'karst', mean: 30, zh: '喀斯特峰林', en: 'Karst towers', base: 5, attr: [0, 0, 0, 0, 1500, 1, 1.3, 0], clim: [-0.05, 0.5, 0.6], bias: 0.05, map: [70, 160, 90] },
  { id: 'volcanic', mean: 0, zh: '火山岛', en: 'Volcanic isles', base: 0, attr: [0.1, 0, 1, 0, 1100, 0.1, 0.35, 0.2], clim: [-0.25, 0.4, 0.0], bias: -0.22, map: [80, 70, 80] },
  { id: 'dunes', mean: 60, zh: '沙海', en: 'Sand sea', base: 40, attr: [1, 0.25, 0, 0, 2000, 0, 0, 0], clim: [0.45, 0.7, -0.8], bias: 0.05, map: [230, 200, 130] },
  { id: 'ocean', mean: -40, zh: '大洋环礁', en: 'Ocean & atolls', base: 0, attr: [0.3, 0, 0, 0, 1500, 0.4, 0.5, 0], clim: [-0.6, 0.2, 0.0], bias: -0.05, map: [50, 120, 190] },
  { id: 'icecap', mean: 250, zh: '冰原', en: 'Ice cap', base: 150, attr: [0, 0, 0, 0, -700, 0, 0, 1], clim: [0.1, -0.95, 0.0], bias: -0.12, map: [235, 245, 250] },
];
const L = Object.fromEntries(LANDFORMS.map((l, i) => [l.id, i]));
export const LANDMARKS = {
  volcano: { zh: '火山', en: 'Stratovolcano' }, horn: { zh: '角峰', en: 'Horn peak' }, tower: { zh: '魔鬼塔', en: 'Tower butte' },
  crater: { zh: '陨石坑', en: 'Impact crater' }, tiankeng: { zh: '天坑', en: 'Tiankeng sinkhole' }, kailash: { zh: '神山圣湖', en: 'Holy mountain & lake' },
  richat: { zh: '沙漠之眼', en: 'Eye of the desert' }, bluehole: { zh: '蓝洞', en: 'Blue hole' }, caldera: { zh: '破火山口岛', en: 'Caldera island' },
  spire: { zh: '冰原岩峰', en: 'Nunatak' },
};

/** The neighbourhood of home is hand-picked so the first ten minutes show the range; beyond it the climate decides. */
const CURATED = {
  '0,0': 'archipelago', '1,0': 'alpine', '-1,0': 'karst', '0,1': 'mesa', '0,-1': 'fjord',
  '1,1': 'plateau', '-1,-1': 'volcanic', '1,-1': 'plains', '-1,1': 'dunes', '0,-2': 'icecap', '-2,0': 'ocean',
};

const lerp = (a, b, t) => a + (b - a) * t;
const frac = (v) => v - Math.floor(v);
const NA = 8;

export function createWorld(seed) {
  const nWarp = createNoise2D(seed + 3), nHill = createNoise2D(seed + 2), nForest = createNoise2D(seed + 4);
  const nContinent = createNoise2D(seed), nMountain = createNoise2D(seed + 1);
  const nA = createNoise2D(seed + 5), nB = createNoise2D(seed + 6), nRW = createNoise2D(seed + 7);
  const nClimC = createNoise2D(seed + 8), nClimT = createNoise2D(seed + 9), nClimM = createNoise2D(seed + 10);
  const nRiver = createNoise2Dd(seed + 11), nTrib = createNoise2Dd(seed + 12), nErode = createNoise2Dd(seed + 13);
  const W = { d: 0, id: 0, px: 0, pz: 0 };

  // ------------------------------------------------------------------ per-sample scratch
  let x = 0, z = 0, wx = 0, wz = 0, _hills = NaN, _river = -1, _trib = -1;
  const hills = () => (_hills === _hills ? _hills : (_hills = fbm(nHill, x * 0.0055, z * 0.0055, 3)));
  /** Metres to the nearest main river: |n| / |∇n| is the first-order distance to the zero contour of n. */
  function river() {
    if (_river >= 0) return _river;
    const f = 1 / 8200;
    const a = nRiver(wx * f, wz * f); let gx = nRiver.grad.x, gz = nRiver.grad.y;
    const b = nRiver(wx * f * 2.6 + 11.3, wz * f * 2.6 - 7.1); gx += 0.65 * nRiver.grad.x; gz += 0.65 * nRiver.grad.y;
    const g = Math.max(0.5, Math.hypot(gx, gz)) * f;
    return (_river = Math.min(6000, Math.abs(a + 0.25 * b) / g));
  }
  function trib() {
    if (_trib >= 0) return _trib;
    const f = 1 / 2300;
    const a = nTrib(wx * f + 3.1, wz * f + 8.7);
    const g = Math.max(0.6, Math.hypot(nTrib.grad.x, nTrib.grad.y)) * f;
    return (_trib = Math.min(2500, Math.abs(a) / g));
  }
  /** Quantise height into strata: flat treads, steep risers. */
  function terrace(h, step, tread = 0.6) {
    const t = h / step, f = Math.floor(t);
    return (f + smoothstep(tread, 0.98, t - f)) * step;
  }

  // ------------------------------------------------------------------ landform recipes (heights in m, sea level 0)
  const recipe = [];
  /** 2026 v2 home: domain-warped islands with ridged mountains on the high ground. */
  recipe[L.archipelago] = () => {
    const continent = fbm(nContinent, wx * 0.00032, wz * 0.00032, 4);
    const mask = smoothstep(0.02, 0.42, continent);
    const m = ridged(nMountain, wx * 0.0015, wz * 0.0015, 5);
    return continent * 240 + 34 + mask * m * m * 560 + hills() * 12;
  };
  /** Low rolling country: a meandering river on a broad floodplain, streams, ponds. */
  recipe[L.plains] = () => {
    const low = fbm(nA, wx / 5200, wz / 5200, 3);
    let h = 16 + 26 * low + 6 * hills();
    const d = river();
    h = lerp(Math.min(h, 9 + 0.01 * d), h, smoothstep(250, 950, d));     // floodplain meadows
    return lerp(-5, h, smoothstep(45, 150, d));
  };
  /** Eroded ridges to ~1800 m with flat-floored glacial trunk valleys between them. */
  recipe[L.alpine] = () => {
    const low = fbm(nA, wx / 6000, wz / 6000, 2);
    // 2 km of relief needs ~9 km between valleys, or the faces are steeper than a heightfield can draw
    const r = erodedRidged(nErode, wx / 9000, wz / 9000, 7, 0.8, 0.4);
    const big = 0.74 + 0.26 * fbm(nB, wx / 11000, wz / 11000, 2);
    const h = 300 + 110 * low + 1950 * Math.pow(Math.min(1.15, r / 0.62), 1.1) * big;
    const u = smoothstep(100, 900, river());
    return lerp(150 + 70 * low + 25 * hills(), h, u * Math.sqrt(u));
  };
  /** A tableland at 1350 m: thin air, gentle swells, a few rounded ranges, shallow braided valleys. */
  recipe[L.plateau] = () => {
    const low = fbm(nA, wx / 7000, wz / 7000, 3);
    const r = ridged(nMountain, wx / 4200 + 9, wz / 4200, 4);
    const range = Math.max(0, r - 0.45) / 0.55;
    const h = 1350 + 110 * low + 22 * hills() + 640 * range * range;
    return h - 70 * (1 - smoothstep(40, 420, river()));
  };
  /** Layered sandstone: a main canyon cut down to a river at sea level, hanging side canyons, buttes. */
  recipe[L.mesa] = () => {
    const low = fbm(nA, wx / 4800, wz / 4800, 3);
    let top = 330 + 170 * low + 9 * hills();
    worley(wx, wz, 950, seed + 61, W, 0.3);
    const Rb = 120 + 110 * W.id;
    top += (90 + 100 * frac(W.id * 7.7)) * smoothstep(Rb, Rb * 0.72, W.d);
    const main = lerp(-6, top, Math.pow(smoothstep(30, 640 + 200 * low, river()), 0.75));
    const side = lerp(top * 0.42, top, Math.pow(smoothstep(14, 270, trib()), 0.8));
    const h = Math.min(main, side);
    return h > 10 ? 10 + terrace(h - 10, 46) : h;
  };
  /** Mountains straight out of the sea, split by deep steep-walled inlets. */
  recipe[L.fjord] = () => {
    const m = erodedRidged(nErode, wx / 4200 + 40, wz / 4200 - 15, 6, 0.7, 0.42);
    const big = 0.55 + 0.45 * fbm(nB, wx / 6000, wz / 6000, 2);
    let h = 90 + 950 * Math.pow(Math.min(1.1, m / 0.6), 1.25) * big + 14 * hills();
    h = lerp(-55, h, Math.pow(smoothstep(170, 780, river()), 0.6));
    return lerp(Math.min(h, 50 + 0.25 * h), h, smoothstep(40, 420, trib()));
  };
  /** Drowned limestone: hundreds of steep green towers standing in shallow water (Guilin / Ha Long). */
  recipe[L.karst] = () => {
    const low = fbm(nA, wx / 2600, wz / 2600, 3);
    const cluster = smoothstep(-0.3, 0.25, fbm(nB, wx / 1900 + 7, wz / 1900, 2));
    worley(wx, wz, 330, seed + 71, W, 0.8);
    let R = 85 + 75 * W.id, s = smoothstep(1, 0.3, W.d / R);
    let tower = (110 + 210 * frac(W.id * 7.13)) * (0.7 * s + 0.3 * s * s);
    worley(wx, wz, 170, seed + 77, W, 0.55);
    R = 42 + 40 * W.id; s = smoothstep(1, 0.3, W.d / R);
    tower = Math.max(tower, (45 + 110 * frac(W.id * 5.3)) * s);
    return -5 + 13 * low + 2 * hills() + tower * cluster * (1 + 0.06 * hills());
  };
  /** Black islets and cinder cones around the region's stratovolcano (which is a landmark stamp). */
  recipe[L.volcanic] = () => {
    const low = fbm(nA, wx / 3400, wz / 3400, 3);
    let h = -40 + 60 * Math.max(0, low + 0.15) + 6 * hills();
    worley(wx, wz, 2100, seed + 91, W, 0.45);
    const Rc = 380 + 260 * W.id, q = W.d / Rc;
    if (q < 1) {
      const Hc = 140 + 240 * frac(W.id * 9.7);
      let cone = Hc * Math.pow(1 - q, 1.3);
      if (q < 0.2) cone = Math.min(cone, Hc * (0.66 + 0.5 * q));      // summit crater
      h = Math.max(h, h * 0.3 + cone);
    }
    return h;
  };
  /** Sand sea: star-dune giants with small transverse dunes riding on them, slip faces downwind. */
  recipe[L.dunes] = (cell) => {
    const low = fbm(nA, wx / 5200, wz / 5200, 2);
    const ca = Math.cos(cell.ang), sa = Math.sin(cell.ang);
    const u = x * ca + z * sa, v = -x * sa + z * ca;
    const saw = (t) => { t -= Math.floor(t); return t < 0.74 ? t / 0.74 : (1 - t) / 0.26; };
    const wob = 150 * nB(u / 1700, v / 700) + 35 * nHill(u / 300, v / 260);
    const env = 0.3 + 0.7 * smoothstep(-0.45, 0.45, nA(u / 2600 + 9, v / 2600));
    const mega = 85 * Math.pow(saw((u + wob) / 1150), 1.4) * env;
    const small = 12 * saw((u + 0.4 * wob + 28 * nHill(v / 150, u / 420)) / 140) * (0.45 + 0.55 * env);
    return 30 + 22 * low + mega + small;
  };
  /** Open water, and coral atolls: a broken ring of sand around a turquoise lagoon. */
  recipe[L.ocean] = () => {
    let h = -70 + 18 * fbm(nA, wx / 3000, wz / 3000, 2);
    worley(x, z, 3600, seed + 101, W, 0.42);
    const Ra = 380 + 520 * W.id, e = W.d - Ra;
    if (e < 420) {
      const ang = Math.atan2(z - W.pz, x - W.px);
      const gap = smoothstep(-0.4, 0.15, nB(Math.cos(ang) * 1.4 + W.id * 40, Math.sin(ang) * 1.4 - W.id * 23));
      const ring = -1.6 + 7 * gap - Math.abs(e) / 22;
      h = Math.max(h, e < 0 ? Math.max(ring, -3.5 - 4.5 * smoothstep(Ra, Ra * 0.5, W.d)) : Math.max(ring, -1 - e * 0.22));
    }
    return h;
  };
  /** Ice sheet: a smooth dome ending in a shelf cliff, rock nunataks, tabular icebergs offshore. */
  recipe[L.icecap] = () => {
    const low = fbm(nA, wx / 6500, wz / 6500, 2) + 0.25 * fbm(nB, wx / 2200, wz / 2200, 2);
    const raw = 430 * (low + 0.22);
    if (raw > -4) {
      const r = ridged(nMountain, wx / 2600 - 4, wz / 2600, 4);
      const nun = Math.max(0, r - 0.5) / 0.5;
      const land = 24 + Math.pow(Math.max(0, raw), 0.9) + 2.5 * hills() + 650 * nun * nun * nun * smoothstep(60, 260, raw);
      return lerp(-12, land, smoothstep(-4, 4, raw));
    }
    let h = -28 + raw * 0.25;
    worley(x, z, 430, seed + 111, W, 0.4);
    const Rb = 55 + 95 * W.id;
    if (W.d < Rb) h = Math.max(h, (8 + 17 * frac(W.id * 3.7)) * smoothstep(Rb, Rb * 0.86, W.d));
    return h;
  };

  // ------------------------------------------------------------------ regions
  const cellCache = new Array(4096);
  function climate(px, pz) {
    return [
      fbm(nClimC, px / 30000, pz / 30000, 3) * 1.25,
      Math.max(-0.9, Math.min(0.9, pz / 80000)) + 0.7 * fbm(nClimT, px / 42000, pz / 42000, 2),   // −z is north and cold
      fbm(nClimM, px / 36000 + 5, pz / 36000, 2) * 1.2,
    ];
  }
  function cellAt(ix, iz) {
    const slot = ((ix & 63) << 6) | (iz & 63);
    let c = cellCache[slot];
    if (c && c.ix === ix && c.iz === iz) return c;
    const r = (k) => hash2(ix * 3 + k, iz * 5 - k, seed + 400);
    const cx = (ix + (r(1) - 0.5) * 0.56) * REGION, cz = (iz + (r(2) - 0.5) * 0.56) * REGION;
    let land = CURATED[`${ix},${iz}`];
    if (!land) {
      const [C, T, M] = climate(cx, cz);
      let best = -Infinity;
      LANDFORMS.forEach((lf, i) => {
        const s = -(1.6 * (C - lf.clim[0]) ** 2 + (T - lf.clim[1]) ** 2 + 0.6 * (M - lf.clim[2]) ** 2) + lf.bias + 0.5 * hash2(ix + i * 31, iz - i * 17, seed + 401);
        if (s > best) { best = s; land = lf.id; }
      });
    }
    c = { ix, iz, x: cx, z: cz, li: L[land], land: LANDFORMS[L[land]], ang: r(3) * Math.PI, lm: undefined, blend: 0 };
    cellCache[slot] = c;
    return c;
  }
  /**
   * How wide this cell's border zone is: wider where it meets much higher or lower country,
   * so a 1300 m plateau ends in an escarpment a heightfield can draw, not a wall.
   */
  function blendOf(c) {
    if (c.blend) return c.blend;
    let rel = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) rel = Math.max(rel, Math.abs(cellAt(c.ix + i, c.iz + j).land.mean - c.land.mean));
    return (c.blend = BLEND + rel);
  }
  const nc = new Array(9), nw = new Float64Array(9);
  let nn = 0, rxw = 0, rzw = 0;
  const warpX = (px, pz) => RWARP * nRW(px / 5200, pz / 5200) + 130 * nRW(px / 900 + 13.1, pz / 900);
  const warpZ = (px, pz) => RWARP * nRW(px / 5200 + 71.3, pz / 5200 - 28.6) + 130 * nRW(px / 900 - 5.7, pz / 900 + 41.9);
  /** The 3×3 cells around the (border-warped) point and their blend weights; nn = how many matter. */
  function regions() {
    rxw = x + warpX(x, z); rzw = z + warpZ(x, z);
    const ix = Math.round(rxw / REGION), iz = Math.round(rzw / REGION);
    let dmin = Infinity, k = 0;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const c = cellAt(ix + i, iz + j);
        const d = Math.hypot(c.x - rxw, c.z - rzw);
        nc[k] = c; nw[k++] = d;
        if (d < dmin) dmin = d;
      }
    }
    let sum = 0;
    for (k = 0; k < 9; k++) { const t = Math.max(0, 1 - (nw[k] - dmin) / blendOf(nc[k])); nw[k] = t * t * (3 - 2 * t); sum += nw[k]; }
    nn = 0;
    for (k = 0; k < 9; k++) { nw[k] /= sum; if (nw[k] > 0.002) nn++; }
  }

  // ------------------------------------------------------------------ landmarks: one stamp per region cell
  /** Where a site sits in real space (sites live in border-warped space): fixed-point inverse of the warp. */
  function unwarp(sx, sz) {
    let px = sx, pz = sz;
    for (let i = 0; i < 8; i++) { const nx = sx - warpX(px, pz), nz = sz - warpZ(px, pz); px = nx; pz = nz; }
    return [px, pz];
  }
  function landmark(cell) {
    if (cell.lm !== undefined) return cell.lm;
    const r = (k) => hash2(cell.ix * 7 + k, cell.iz * 11 - k, seed + 500);
    const id = cell.land.id, home = cell.ix === 0 && cell.iz === 0;
    const curated = !!CURATED[`${cell.ix},${cell.iz}`];
    const chance = { archipelago: 0.3, ocean: 0.45, plains: 0.45 }[id] ?? 0.8;
    let type = null;
    if (id === 'volcanic') type = curated || r(0) < 0.8 ? 'volcano' : null;
    else if (!home && (curated || r(0) < chance)) {
      type = { alpine: 'horn', mesa: r(9) < 0.6 ? 'tower' : 'crater', plains: 'crater', karst: 'tiankeng', plateau: 'kailash', dunes: 'richat',
        ocean: 'bluehole', archipelago: 'caldera', icecap: 'spire' }[id] ?? null;
    }
    if (!type) return (cell.lm = null);
    const [px, pz] = unwarp(cell.x + (r(1) - 0.5) * 0.2 * REGION, cell.z + (r(2) - 0.5) * 0.2 * REGION);
    const lm = { type, x: px, z: pz, ang: r(3) * Math.PI * 2, u: r(4), v: r(5), w: r(6), cell, ...LANDMARKS[type], base: NaN, top: 0, lake: null, R: 0 };
    const b = () => (lm.base === lm.base ? lm.base : (lm.base = rawHeight(lm.x, lm.z)));
    switch (type) {
      case 'volcano': {
        lm.H = 950 + 1500 * lm.v * lm.v; lm.R = 1700 + 1.25 * lm.H + 500 * lm.u; lm.rc = 190 + 0.075 * lm.H + 80 * lm.w; lm.depth = 110 + 0.06 * lm.H;
        const g = (q) => (Math.exp(-2 * q) - Math.exp(-2)) / (1 - Math.exp(-2));
        lm.rim = lm.H * g(lm.rc / lm.R); lm.top = lm.rim; lm.floor = lm.rim - lm.depth;
        if (!curated && r(7) < 0.5) lm.lake = { x: px, z: pz, r: lm.rc, level: lm.floor + lm.depth * 0.38 }; else lm.lava = true;   // the one near home is alive
        lm.g = g;
        break;
      }
      case 'horn': lm.R = 2900; lm.H = 2350 + 500 * lm.u; lm.top = lm.H; break;
      case 'spire': lm.R = 1100; lm.H = 0; lm.rise = 520 + 300 * lm.u; break;
      case 'tower': lm.R = 560; lm.rise = 300 + 110 * lm.u; break;
      case 'crater': lm.R = 1150; break;
      case 'tiankeng': lm.R = 980; lm.rise = 300 + 80 * lm.u; break;
      case 'richat': lm.R = 2500; break;
      case 'bluehole': lm.R = 1500; break;
      case 'caldera': lm.R = 2600; break;
      case 'kailash': {
        // the lake lies at the heart of the cell (deep on the tableland), the peak beside it
        lm.R = 3300; lm.rise = 620 + 240 * lm.u;
        const [sx, sz] = unwarp(cell.x, cell.z);
        const lr = 540 + 180 * lm.v;                        // big enough for a floatplane's take-off run
        lm.lake = { x: sx, z: sz, r: lr * 1.14, shore: lr, level: NaN };
        lm.px = sx + Math.cos(lm.ang) * 1800; lm.pz = sz + Math.sin(lm.ang) * 1800;
        lm.x = (sx + lm.px) / 2; lm.z = (sz + lm.pz) / 2;
        break;
      }
      default:
    }
    lm.baseFn = b;
    return (cell.lm = lm);
  }

  /** Height after this landmark's stamp. dx, dz are measured from the landmark; A are the biome attributes. */
  function stamp(lm, h, dx, dz, A) {
    const d = Math.hypot(dx, dz);
    if (d >= lm.R) return h;
    const q = d / lm.R, edge = smoothstep(1, 0.82, q);
    switch (lm.type) {
      case 'volcano': {
        const ang = Math.atan2(dz, dx);
        const rib = 1 + 0.07 * nB(Math.cos(ang) * 4 + lm.u * 30, Math.sin(ang) * 4) * smoothstep(0.04, 0.3, q);
        const qs = Math.min(1, q / (0.86 + 0.14 * nB(Math.cos(ang) * 1.7 - lm.v * 20, Math.sin(ang) * 1.7 + lm.u * 9)));   // lava-flow lobes: not a perfect circle
        const q1 = lerp(q, qs, smoothstep(0.2, 0.6, q));
        let cone = lm.H * (lm.g(q1) * rib - 0.035 * q1 * q1) + 7 * nHill(x / 150, z / 150) * smoothstep(0.03, 0.2, q);     // dips below the sea before the stamp ends: the shore is the lobes', not a circle
        if (d < lm.rc * 1.3) cone = Math.min(cone, lm.floor + lm.depth * smoothstep(lm.rc * 0.3, lm.rc, d) + (d > lm.rc ? (lm.H * lm.g(q) - lm.rim) : 0));
        if (A) {
          A[2] = lerp(A[2], 1, smoothstep(1, 0.55, q)); A[0] *= 1 - edge; A[5] *= 1 - smoothstep(0.9, 0.4, q); A[6] *= smoothstep(0.25, 0.8, q);
          if (lm.lava) A[3] = smoothstep(lm.rc * 0.62, lm.rc * 0.35, d);
        }
        return Math.max(h, cone);
      }
      case 'horn': case 'spire': {
        const ang = Math.atan2(dz, dx) - lm.ang;
        const de = Math.min(lm.R, d * (1 + 0.16 * Math.cos(4 * ang)) * (1 + 0.08 * nB(x / 800, z / 800)));     // four concave faces
        const H = lm.type === 'horn' ? lm.H : lm.baseFn() + lm.rise;
        if (lm.type === 'spire') lm.top = H;
        const peak = H * Math.pow(Math.max(0, 1 - de / lm.R), lm.type === 'horn' ? 1.22 : 1.3) + (150 * (ridged(nMountain, x / 900 + lm.u * 7, z / 900, 3) - 0.3) + 9 * nHill(x / 140, z / 140)) * smoothstep(lm.R, lm.R * 0.7, de) * smoothstep(0, 0.12 * lm.R, de);   // ribs and couloirs
        if (A && lm.type === 'spire' && peak > h) A[4] = lerp(A[4], -240, smoothstep(h, h + 60, peak));         // grey rock, not blue ice, on the steep faces
        return Math.max(h, peak);
      }
      case 'tower': {
        const base = lm.baseFn(), ang = Math.atan2(dz, dx);
        lm.top = base + lm.rise;
        const rc = 105 + 30 * lm.v + 5 * Math.sin(ang * 22);                                    // fluted columns
        const apron = (lm.rise * 0.42) * Math.pow(Math.max(0, 1 - d / lm.R), 1.25);
        const col = lm.rise * smoothstep(rc + 34, rc, d);
        return lerp(h, Math.max(h, base + Math.max(apron, col) - 4), edge);
      }
      case 'crater': {
        const base = lm.baseFn(), rr = 560, t = d / rr;
        lm.top = base + 105;
        const p = t < 1 ? -150 + 255 * t * t + 70 * Math.exp(-((t / 0.13) ** 2)) : 105 * Math.exp(-(t - 1) * 3.2);
        return lerp(h, base + p + 4 * hills(), edge);
      }
      case 'tiankeng': {
        const base = Math.max(4, lm.baseFn());
        lm.top = base + lm.rise;
        let m = lerp(h, Math.max(h, base + lm.rise * smoothstep(lm.R * 0.96, lm.R * 0.66, d) * (1 + 0.05 * hills())), edge);
        const perp = Math.abs(-dx * Math.sin(lm.ang) + dz * Math.cos(lm.ang));
        m = lerp(-3, m, smoothstep(52, 96, perp));                // a slot gorge straight through the massif: fly it
        m = lerp(-7, m, smoothstep(228, 268, d));                 // the pit, a pond 300 m below the rim
        if (A) { A[5] = 1; A[6] = Math.max(A[6], 1.2); }
        return m;
      }
      case 'richat': {
        const base = lm.baseFn();
        const rings = 26 * Math.cos(q * Math.PI * 9) * Math.pow(1 - q, 0.3) + 22 * (1 - q);
        if (A) { A[1] = lerp(A[1], 0.5 + 0.5 * Math.cos(q * Math.PI * 9), edge); A[0] = lerp(A[0], 0.75, edge); }
        return lerp(h, base + rings + 2 * hills(), edge);
      }
      case 'bluehole': {
        let bank = -2.2 + 1.2 * nB(x / 300, z / 300) + 2.6 * smoothstep(0.62, 0.7, q) * smoothstep(0.8, 0.7, q) * (0.5 + nHill(x / 400, z / 400));
        bank = lerp(-115, bank, smoothstep(205, 250, d));
        return lerp(h, bank, edge);
      }
      case 'caldera': {
        const ang = Math.atan2(dz, dx), rr = 1500;
        const gap = smoothstep(-0.62, -0.3, nB(Math.cos(ang) * 0.55 + lm.u * 50, Math.sin(ang) * 0.55));     // one or two channels into the bay
        const Hr = (170 + 110 * lm.v) * (0.75 + 0.25 * nB(Math.cos(ang) * 3, Math.sin(ang) * 3 + lm.w * 9));
        const e = d - rr;
        let p = e < 0 ? Hr * Math.pow(smoothstep(-330, 0, e), 2.4) : Hr * Math.exp(-e / 380);              // cliff inside, gentle outside
        p = lerp(-60, p, e < 0 ? smoothstep(-420, -280, e) : 1) * gap + (1 - gap) * -30;
        p = Math.max(p, 70 * smoothstep(300, 110, d) - 40);                                                  // the young islet in the middle
        if (A) { A[2] = lerp(A[2], 0.75, edge); A[0] = lerp(A[0], 0.25, edge); }
        return lerp(h, p + 5 * hills(), edge);
      }
      case 'kailash': {
        const base = lm.baseFn(), pdx = x - lm.px, pdz = z - lm.pz;
        lm.top = base + lm.rise;
        const de = Math.hypot(pdx, pdz) * (1 + 0.12 * Math.cos(4 * (Math.atan2(pdz, pdx) - lm.ang)));
        let m = lerp(h, Math.max(h, base + lm.rise * Math.pow(Math.max(0, 1 - de / 1500), 1.6) + 8 * nHill(x / 140, z / 140)), smoothstep(1500, 1050, de));
        const lk = lm.lake, ld = Math.hypot(x - lk.x, z - lk.z);
        if (lk.level !== lk.level) {
          // the lake sits at the lowest point of its own shoreline, so no wall is needed to hold it
          let lo = Infinity;
          for (let i = 0; i < 10; i++) lo = Math.min(lo, rawHeight(lk.x + Math.cos(i * 0.628) * lk.shore * 1.2, lk.z + Math.sin(i * 0.628) * lk.shore * 1.2));
          lk.level = lo - 1.5;
        }
        if (ld < lk.shore * 1.5) {
          m = Math.max(m, lerp(lk.level + 2, m, smoothstep(lk.shore * 1.14, lk.shore * 1.5, ld)));
          m = lerp(lk.level - 2 - 12 * (1 - (ld / lk.shore) ** 2), m, smoothstep(lk.shore * 0.8, lk.shore * 1.12, ld));
        }
        return m;
      }
      default: return h;
    }
  }

  // ------------------------------------------------------------------ the height function
  const A = new Float64Array(NA), hCache = new Float64Array(LANDFORMS.length);
  function begin(px, pz) {
    x = px; z = pz; _hills = NaN; _river = -1; _trib = -1;
    // domain warping: offset the lookup by another noise field -> organic, non-grid shapes
    wx = x + 220 * fbm(nWarp, x * 0.0009, z * 0.0009, 3);
    wz = z + 220 * fbm(nWarp, x * 0.0009 + 31.7, z * 0.0009 - 12.3, 3);
    regions();
  }
  function blended(attrs) {
    let h = 0;
    hCache.fill(NaN);
    if (attrs) A.fill(0);
    for (let k = 0; k < 9; k++) {
      const w = nw[k];
      if (w <= 0.002) continue;
      const c = nc[k], li = c.li;
      let hi;
      if (li === L.dunes) hi = recipe[li](c);
      else { hi = hCache[li]; if (hi !== hi) hi = hCache[li] = recipe[li](c); }
      h += w * hi;
      if (attrs) { const a = c.land.attr; for (let i = 0; i < NA; i++) A[i] += w * a[i]; }
    }
    return h;
  }
  /** Regions only — no landmark stamps. Landmarks use this to find the ground they stand on. */
  function rawHeight(px, pz) {
    const sx = x, sz = z, swx = wx, swz = wz, sh = _hills, sr = _river, st = _trib, sn = nn, srx = rxw, srz = rzw;
    const snc = nc.slice(), snw = Float64Array.from(nw);
    begin(px, pz);
    const h = blended(false);
    x = sx; z = sz; wx = swx; wz = swz; _hills = sh; _river = sr; _trib = st; nn = sn; rxw = srx; rzw = srz;
    for (let k = 0; k < 9; k++) { nc[k] = snc[k]; nw[k] = snw[k]; }
    return h;
  }
  function sample(px, pz, attrs) {
    begin(px, pz);
    let h = blended(attrs);
    for (let k = 0; k < 9; k++) {
      const lm = landmark(nc[k]);
      if (!lm) continue;
      const dx = px - lm.x, dz = pz - lm.z;
      if (dx * dx + dz * dz < lm.R * lm.R) h = stamp(lm, h, dx, dz, attrs ? A : null);
    }
    for (let k = 0; k < 9; k++) {                             // whatever noise or a neighbour's stamp did, a lake's rim holds its water
      const lk = nc[k].lm?.lake;
      if (!lk || lk.level !== lk.level) continue;
      const ld = Math.hypot(px - lk.x, pz - lk.z);
      if (ld > lk.r * 0.9 && ld < lk.r * 1.25) h = Math.max(h, lerp(lk.level + 2, h, smoothstep(lk.r * 1.1, lk.r * 1.25, ld)));
    }
    // beach shaping: flatten the band just above sea level, keep the shallows shallow
    if (h > 0) { if (h < 14) h *= 0.3 + 0.7 * smoothstep(0, 14, h); } else h *= 0.75;
    return h;
  }

  const height = (px, pz) => sample(px, pz, false);
  /** Height + biome attributes (left in `attr`): [arid, red, dark, lava, snowShift, lush, forest, pine]. */
  const sampleAttr = (px, pz) => sample(px, pz, true);

  /** Where trees cluster, in [0, 1] — multiply by the landform's forest attribute. */
  function forest(px, pz) {
    return smoothstep(-0.15, 0.45, fbm(nForest, px * 0.0035, pz * 0.0035, 3));
  }

  /** Dominant landform at a point: { land, weight, cell }. */
  function regionAt(px, pz) {
    x = px; z = pz; regions();
    let best = 0;
    for (let k = 1; k < 9; k++) if (nw[k] > nw[best]) best = k;
    return { land: nc[best].land, weight: nw[best], cell: nc[best] };
  }
  /** Regional ground level (m): what clouds and thermals should sit above. Smooth, cheap. */
  function baseAt(px, pz) {
    x = px; z = pz; regions();
    let b = 0;
    for (let k = 0; k < 9; k++) b += nw[k] * nc[k].land.base;
    return b;
  }
  /** Landmarks whose cells lie within `radius` of the point. */
  function landmarksNear(px, pz, radius) {
    const out = [], r = Math.ceil(radius / REGION) + 1;
    const ix = Math.round(px / REGION), iz = Math.round(pz / REGION);
    for (let j = -r; j <= r; j++) {
      for (let i = -r; i <= r; i++) {
        const lm = landmark(cellAt(ix + i, iz + j));
        if (lm && Math.hypot(lm.x - px, lm.z - pz) < radius) {
          if (!lm.ready) {                                    // resolve the heights that depend on the ground it stands on
            lm.ready = true;
            sample(lm.x + 1, lm.z + 1, false);
            if (lm.lake) sample(lm.lake.x, lm.lake.z, false);
            lm.alt = sample(lm.x, lm.z, false);
          }
          out.push(lm);
        }
      }
    }
    return out;
  }
  /** Water surface level at a point: a perched lake if we are over one, else the sea (0). */
  function waterLevel(px, pz) {
    const ix = Math.round(px / REGION), iz = Math.round(pz / REGION);
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const lm = landmark(cellAt(ix + i, iz + j)), lk = lm?.lake;
        if (!lk) continue;
        const dx = px - lk.x, dz = pz - lk.z;
        if (dx * dx + dz * dz < lk.r * lk.r) {
          if (lk.level !== lk.level) sample(lk.x, lk.z, false);
          return lk.level;
        }
      }
    }
    return 0;
  }

  return { height, sampleAttr, attr: A, forest, hash: (ix, iz) => hash2(ix, iz, seed), regionAt, baseAt, landmarksNear, waterLevel, cellAt, climate };
}
