import {
  createNoise2D, createNoise2Dd, fbm, ridged, erodedRidged, smoothstep, hash2,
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
 * Two rules keep it from looking assembled: nothing is built on a bare distance-to-centre
 * (see organic(): every outline is stretched, rotated and pushed around by noise), and
 * neighbours follow the climate (no glacier next to a desert).
 * The same function feeds the mesh (in a worker, at four levels of detail), collision,
 * trees, the air model and the map — what you see is what you hit and what the wind hits.
 */
export const REGION = 6500;     // m per region cell
/** Half a climate cycle along z (m): cold north → temperate → hot south → temperate → cold … */
export const CLIMATE_HALF = 90000;
const BLEND = 1500;             // m of cross-fade between neighbouring regions
const RWARP = 780;              // m: how far region borders wander

/**
 * attr = [arid, red rock, dark basalt, lava, snow-line shift (m), lush, forest density, pine share]
 * clim = [continentalness, temperature, moisture, how much temperature matters] it is happiest in
 */
export const LANDFORMS = [
  { id: 'archipelago', mean: 40, zh: '群岛', en: 'Archipelago', base: 20, attr: [0, 0, 0, 0, 0, 0, 1, 0.35], clim: [-0.15, 0.0, 0.2], bias: 0, map: [120, 190, 110] },
  { id: 'plains', mean: 15, zh: '平原河网', en: 'River plains', base: 15, attr: [0.05, 0, 0, 0, 300, 0.25, 1.15, 0.1], clim: [0.25, 0.1, 0.4], bias: 0.1, map: [150, 200, 100] },
  { id: 'alpine', mean: 650, zh: '雪山', en: 'Alpine range', base: 320, attr: [0, 0, 0, 0, 380, 0, 0.9, 0.9], clim: [0.5, -0.3, 0.2], bias: 0.18, map: [200, 200, 210] },
  { id: 'plateau', mean: 1350, zh: '高原', en: 'High plateau', base: 1350, attr: [0.72, 0.12, 0, 0, 1900, 0, 0.06, 0.8], clim: [0.7, -0.1, -0.4], bias: 0.25, map: [190, 180, 120] },
  { id: 'mesa', mean: 300, zh: '台地峡谷', en: 'Mesa & canyon', base: 300, attr: [0.8, 1, 0, 0, 1500, 0, 0.04, 0.3], clim: [0.4, 0.5, -0.5, 1.6], bias: 0, map: [200, 120, 80] },
  { id: 'fjord', mean: 300, zh: '峡湾', en: 'Fjords', base: 120, attr: [0, 0, 0.15, 0, -40, 0, 0.9, 0.95], clim: [-0.05, -0.6, 0.3, 1.6], bias: 0, map: [110, 140, 150] },
  { id: 'karst', mean: 30, zh: '喀斯特峰林', en: 'Karst towers', base: 5, attr: [0, 0, 0, 0, 1500, 1, 1.3, 0], clim: [-0.1, 0.6, 0.6, 2], bias: -0.24, map: [70, 160, 90] },
  { id: 'volcanic', mean: 0, zh: '火山岛', en: 'Volcanic isles', base: 0, attr: [0.1, 0, 1, 0, 1100, 0.1, 0.35, 0.2], clim: [-0.3, 0.45, 0.0, 1.6], bias: -0.3, map: [80, 70, 80] },
  { id: 'dunes', mean: 60, zh: '沙海', en: 'Sand sea', base: 40, attr: [1, 0.25, 0, 0, 2000, 0, 0, 0], clim: [0.45, 0.7, -0.8, 2.5], bias: 0.05, map: [230, 200, 130] },
  { id: 'ocean', mean: -40, zh: '大洋环礁', en: 'Ocean & atolls', base: 0, attr: [0.3, 0, 0, 0, 1500, 0.4, 0.5, 0], clim: [-0.75, null, 0.0], bias: -0.1, map: [50, 120, 190] },
  { id: 'icecap', mean: 250, zh: '冰原', en: 'Ice cap', base: 150, attr: [0, 0, 0, 0, -700, 0, 0, 1], clim: [0.1, -0.95, 0.0, 2.5], bias: -0.12, map: [235, 245, 250] },
];
const L = Object.fromEntries(LANDFORMS.map((l, i) => [l.id, i]));
export const LANDMARKS = {
  volcano: { zh: '火山', en: 'Stratovolcano' }, horn: { zh: '角峰', en: 'Horn peak' }, tower: { zh: '魔鬼塔', en: 'Tower butte' },
  crater: { zh: '陨石坑', en: 'Impact crater' }, tiankeng: { zh: '天坑', en: 'Tiankeng sinkhole' }, kailash: { zh: '神山圣湖', en: 'Holy mountain & lake' },
  richat: { zh: '沙漠之眼', en: 'Eye of the desert' }, bluehole: { zh: '蓝洞', en: 'Blue hole' }, caldera: { zh: '破火山口岛', en: 'Caldera island' },
  spire: { zh: '冰原岩峰', en: 'Nunatak' },
};

/** Home is the 2.x archipelago; everything else follows the climate. */
const CURATED = { '0,0': 'archipelago' };

const lerp = (a, b, t) => a + (b - a) * t;
const frac = (v) => v - Math.floor(v);
const NA = 8;

export function createWorld(seed) {
  const nWarp = createNoise2D(seed + 3), nHill = createNoise2D(seed + 2), nForest = createNoise2D(seed + 4);
  const nContinent = createNoise2D(seed), nMountain = createNoise2D(seed + 1);
  const nA = createNoise2D(seed + 5), nB = createNoise2D(seed + 6), nRW = createNoise2D(seed + 7);
  const nClimC = createNoise2D(seed + 8), nClimT = createNoise2D(seed + 9), nClimM = createNoise2D(seed + 10);
  const nRiver = createNoise2Dd(seed + 11), nTrib = createNoise2Dd(seed + 12), nErode = createNoise2Dd(seed + 13);

  // ------------------------------------------------------------------ per-sample scratch
  let x = 0, z = 0, wx = 0, wz = 0, _hills = NaN, _river = -1, _trib = -1;
  /**
   * Sampling pitch of whoever is asking (8 m mesh … 512 m far ring). Detail finer than the
   * mesh can show is left out instead of aliased into random spikes.
   */
  let pitch = 8;
  const hills = () => {
    if (_hills === _hills) return _hills;
    return (_hills = pitch > 48 ? 0 : pitch > 16 ? 0.6 * nHill(x * 0.0055, z * 0.0055) : fbm(nHill, x * 0.0055, z * 0.0055, 3));
  };
  /**
   * Distance from a feature's centre, made organic: measured in a randomly stretched and
   * rotated frame, then pushed in and out by noise scaled to the feature. Nothing built on
   * it comes out a circle. Result ≥ 0.6 × the true distance for rough ≤ 0.26.
   * `inward` only ever shrinks the shape (result ≥ true distance): for basins that must stay inside a rim.
   */
  function organic(dx, dz, R, id, rough, inward = false, stretch = 0.44) {
    let n = 0.75 * nB(x / (R * 1.1) + id * 51.7, z / (R * 1.1) - id * 29.1);
    if (pitch <= 16) n += 0.35 * nHill(x / (R * 0.33) + 7.3, z / (R * 0.33) - id * 3.1);
    n = Math.max(-1, Math.min(1, n));
    if (inward) return Math.hypot(dx, dz) * (1 + rough * (1 + n));
    const th = id * 23.1, c = Math.cos(th), sn = Math.sin(th), asp = 1 + (frac(id * 13.7) - 0.5) * stretch;
    return Math.hypot((dx * c + dz * sn) / asp, (-dx * sn + dz * c) * asp) * (1 + rough * n);
  }
  /**
   * Every feature point of a jittered grid within `reach` of (px, pz): fn(dx, dz, d, id).
   * All of them, not just the nearest — features that overlap merge instead of being cut
   * along the line where "nearest" changes.
   */
  function eachPoint(px, pz, cell, sd, chance, reach, fn) {
    const gx = Math.floor(px / cell), gz = Math.floor(pz / cell), r2 = reach * reach;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const cx = gx + i, cz = gz + j, id = hash2(cx, cz, sd);
        if (id > chance) continue;
        const dx = px - (cx + 0.15 + 0.7 * hash2(cx, cz, sd + 1)) * cell, dz = pz - (cz + 0.15 + 0.7 * hash2(cx, cz, sd + 2)) * cell;
        const d2 = dx * dx + dz * dz;
        if (d2 < r2) fn(dx, dz, Math.sqrt(d2), id / chance);
      }
    }
  }
  let acc = 0;
  const butte = (dx, dz, d, id) => {
    const Rb = 120 + 110 * id;
    if (d > Rb * 1.9) return;
    acc = Math.max(acc, (90 + 100 * frac(id * 7.7)) * smoothstep(Rb, Rb * 0.7, organic(dx, dz, Rb, id, 0.26)));
  };
  const towerBig = (dx, dz, d, id) => {
    const R = 85 + 75 * id;
    if (d > R * 1.9) return;
    const s = smoothstep(1, 0.3, organic(dx, dz, R, id, 0.26) / R);
    acc = Math.max(acc, (110 + 210 * frac(id * 7.13)) * (0.7 * s + 0.3 * s * s));
  };
  const towerSmall = (dx, dz, d, id) => {
    const R = 42 + 40 * id;
    if (d > R * 1.9) return;
    acc = Math.max(acc, (45 + 110 * frac(id * 5.3)) * smoothstep(1, 0.3, organic(dx, dz, R, id, 0.22) / R));
  };
  const cinder = (dx, dz, d, id) => {
    const Rc = 380 + 260 * id, q = organic(dx, dz, Rc, id, 0.14) / Rc;
    if (q >= 1) return;
    const Hc = 140 + 240 * frac(id * 9.7);
    let cone = Hc * Math.pow(1 - q, 1.3);
    if (q < 0.2) cone = Math.min(cone, Hc * (0.66 + 0.5 * q));      // summit crater
    acc = Math.max(acc, cone);
  };
  /** A coral atoll: a wandering ring of reef, sand islets where it breaks the surface, a turquoise lagoon inside. */
  const atoll = (dx, dz, d, id) => {
    const Ra = 380 + 520 * id;
    if (d > Ra * 1.7 + 450) return;
    const ds = organic(dx, dz, Ra, id, 0.24), e = ds - Ra;
    if (e > 420) return;
    // where the reef reaches the surface: patches along the ring, not spokes through it
    const gap = smoothstep(-0.35, 0.2, nB(x / (Ra * 0.42) + id * 40, z / (Ra * 0.42) - id * 23));
    const wide = 14 + 20 * (0.5 + 0.5 * nB(x / 260 + id * 9, z / 260));          // the reef flat is broad here, a thread there
    const ring = -1.6 + 7 * gap - Math.abs(e) / wide;
    acc = Math.max(acc, e < 0 ? Math.max(ring, -3.5 - 4.5 * smoothstep(Ra, Ra * 0.5, ds)) : Math.max(ring, -1 - e * 0.22));
  };
  const berg = (dx, dz, d, id) => {
    const Rb = 55 + 95 * id;
    if (d > Rb * 1.9) return;
    const o = organic(dx, dz, Rb, id, 0.3, false, 1.1);                                   // slabs, not coins
    if (o < Rb) acc = Math.max(acc, -30 + (38 + 17 * frac(id * 3.7)) * smoothstep(Rb, Rb - Math.max(26, 0.16 * Rb), o));
  };
  /**
   * Metres to the nearest main river. Rivers are the integer level lines of φ = u/P + noise,
   * u a coordinate across the drainage direction: long valleys ~8 km apart that meander but
   * rarely close into loops (level lines of plain noise are all loops — moats, not rivers).
   * Distance to a level line, to first order: |φ − round φ| / |∇φ|.
   */
  const RIV_P = 8200, TRIB_P = 2600, cR = Math.cos(0.5), sR = Math.sin(0.5);
  function river() {
    if (_river >= 0) return _river;
    const f = 1 / 9000;
    const n = nRiver(wx * f, wz * f);
    let gx = cR / RIV_P + 0.5 * nRiver.grad.x * f, gz = sR / RIV_P + 0.5 * nRiver.grad.y * f;
    const f2 = 1 / 2300, m = nRiver(wx * f2 + 40.5, wz * f2 - 17.5);                 // meanders
    gx += 0.085 * nRiver.grad.x * f2; gz += 0.085 * nRiver.grad.y * f2;
    const phi = (wx * cR + wz * sR) / RIV_P + 0.5 * n + 0.085 * m;
    return (_river = Math.min(6000, Math.abs(phi - Math.round(phi)) / Math.max(0.4 / RIV_P, Math.hypot(gx, gz))));
  }
  /** Side valleys: level lines running across the rivers, dying out 1.5 km from them. */
  function trib() {
    if (_trib >= 0) return _trib;
    const f = 1 / 2600;
    const n = nTrib(wx * f + 3.1, wz * f + 8.7);
    const gx = -sR / TRIB_P + 0.45 * nTrib.grad.x * f, gz = cR / TRIB_P + 0.45 * nTrib.grad.y * f;
    const phi = (-wx * sR + wz * cR) / TRIB_P + 0.45 * n;
    const d = Math.abs(phi - Math.round(phi)) / Math.max(0.4 / TRIB_P, Math.hypot(gx, gz));
    return (_trib = Math.min(2500, d + 0.8 * Math.max(0, river() - 1400)));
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
    if (pitch <= 160) { acc = 0; eachPoint(wx, wz, 950, seed + 61, 0.3, 440, butte); top += acc; }
    const main = lerp(-6, top, Math.pow(smoothstep(30, 640 + 200 * low, river()), 0.75));
    const side = lerp(top * 0.42, top, Math.pow(smoothstep(14, 270, trib()), 0.8));
    const h = Math.min(main, side);
    return h > 10 && pitch <= 48 ? 10 + terrace(h - 10, 46) : h;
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
    acc = 0;
    eachPoint(wx, wz, 330, seed + 71, 0.8, 310, towerBig);
    if (pitch <= 48) eachPoint(wx, wz, 170, seed + 77, 0.55, 160, towerSmall);
    return -5 + 13 * low + 2 * hills() + acc * cluster * (1 + 0.06 * hills());
  };
  /** Black islets and cinder cones around the region's stratovolcano (which is a landmark stamp). */
  recipe[L.volcanic] = () => {
    const low = fbm(nA, wx / 3400, wz / 3400, 3);
    let h = -40 + 60 * Math.max(0, low + 0.15) + 6 * hills();
    acc = 0;
    eachPoint(wx, wz, 2100, seed + 91, 0.45, 900, cinder);
    if (acc > 0) h = Math.max(h, h * 0.3 + acc);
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
    const h = -70 + 18 * fbm(nA, wx / 3000, wz / 3000, 2);
    const warm = smoothstep(0.05, 0.35, Math.sin(Math.PI * z / CLIMATE_HALF));      // coral needs warm water
    if (warm <= 0) return h;
    acc = -1e9;
    eachPoint(x, z, 3600, seed + 101, 0.42, 2000, atoll);
    return Math.max(h, lerp(h, acc, warm));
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
    const h = -28 + raw * 0.25;
    if (pitch > 48) return h;
    acc = -1e9;
    eachPoint(x, z, 430, seed + 111, 0.4, 290, berg);
    return Math.max(h, acc);
  };

  // ------------------------------------------------------------------ regions
  const cellCache = new Array(4096);
  /**
   * [continentalness, temperature, moisture] in about −1…1. Temperature runs in latitude bands
   * (−z is north; cold → temperate → hot over 90 km, then back), so climates change as you fly
   * and neighbours make sense. Home sits in the temperate band, on a coast.
   */
  function climate(px, pz) {
    return [
      1.2 * fbm(nClimC, px / 34000, pz / 34000, 3) - 0.25 * Math.exp(-(px * px + pz * pz) / 2.5e8),
      0.95 * Math.sin(Math.PI * pz / CLIMATE_HALF) + 0.22 * fbm(nClimT, px / 40000, pz / 40000, 2),
      1.2 * fbm(nClimM, px / 36000 + 5, pz / 36000, 2),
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
        const s = -(1.6 * (C - lf.clim[0]) ** 2 + (lf.clim[1] === null ? 0.15 : (lf.clim[3] ?? 1) * (T - lf.clim[1]) ** 2) + 0.6 * (M - lf.clim[2]) ** 2) + lf.bias + 0.2 * hash2(ix + i * 31, iz - i * 17, seed + 401);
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
    const chance = { archipelago: 0.25, ocean: 0.4, plains: 0.35, alpine: 0.6, karst: 0.6, icecap: 0.6 }[id] ?? 0.75;
    let type = null;
    if (id === 'volcanic') type = r(0) < 0.8 ? 'volcano' : null;
    else if (!home && r(0) < chance) {
      type = { alpine: 'horn', mesa: r(9) < 0.6 ? 'tower' : 'crater', plains: 'crater', karst: 'tiankeng', plateau: 'kailash', dunes: 'richat',
        ocean: 'bluehole', archipelago: 'caldera', icecap: 'spire' }[id] ?? null;
      // coral and blue holes belong to warm seas; a cold ocean gets a drowned volcano now and then
      if (type === 'bluehole' && Math.sin(Math.PI * cell.z / CLIMATE_HALF) < 0.3) type = r(9) < 0.4 ? 'caldera' : null;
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
        if (r(7) < 0.5) lm.lake = { x: px, z: pz, r: lm.rc, level: lm.floor + lm.depth * 0.38 }; else lm.lava = true;
        lm.g = g;
        break;
      }
      // Rn = nominal size of the feature; R = how far its organic outline can possibly reach
      case 'horn': lm.Rn = 2900; lm.R = 4600; lm.H = 2350 + 500 * lm.u; lm.top = lm.H; break;
      case 'spire': lm.Rn = 1100; lm.R = 1750; lm.H = 0; lm.rise = 520 + 300 * lm.u; break;
      case 'tower': lm.R = 560; lm.rise = 300 + 110 * lm.u; break;
      case 'crater': lm.R = 1150; break;
      case 'tiankeng': lm.Rn = 930; lm.R = 1500; lm.rise = 300 + 80 * lm.u; break;
      case 'richat': lm.Rn = 1750; lm.R = 2500; break;
      case 'bluehole': lm.Rn = 1000; lm.R = 1800; break;
      case 'caldera': lm.Rn = 1900; lm.R = 2900; break;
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
        const ang = Math.atan2(dz, dx), ga = ang + 0.3 * nB(x / 1300 + lm.u * 9, z / 1300) * q;          // gullies wander on the way down
        const rib = 1 + 0.07 * nB(Math.cos(ga) * 4 + lm.u * 30, Math.sin(ga) * 4) * smoothstep(0.04, 0.3, q);
        const qs = Math.min(1, q / (0.86 + 0.14 * nB(Math.cos(ang) * 1.7 - lm.v * 20, Math.sin(ang) * 1.7 + lm.u * 9)));   // lava-flow lobes: not a perfect circle
        const q1 = lerp(q, qs, smoothstep(0.2, 0.6, q));
        let cone = lm.H * (lm.g(q1) * rib - 0.035 * q1 * q1) + 7 * nHill(x / 150, z / 150) * smoothstep(0.03, 0.2, q);     // dips below the sea before the stamp ends: the shore is the lobes', not a circle
        // the crater: an irregular bowl. With a lake it only ever shrinks inward, so the rim holds the water
        const dc = organic(dx, dz, lm.rc, lm.u, 0.16, !!lm.lake);
        if (dc < lm.rc) cone = Math.min(cone, lm.floor + lm.depth * smoothstep(lm.rc * 0.3, lm.rc, dc));
        if (A) {
          A[2] = lerp(A[2], 1, smoothstep(1, 0.55, q)); A[0] *= 1 - edge; A[5] *= 1 - smoothstep(0.9, 0.4, q); A[6] *= smoothstep(0.25, 0.8, q);
          if (lm.lava) A[3] = smoothstep(lm.rc * 0.62, lm.rc * 0.35, dc);
        }
        return Math.max(h, cone);
      }
      case 'horn': case 'spire': {
        const ang = Math.atan2(dz, dx) - lm.ang;
        const de = organic(dx, dz, lm.Rn, lm.u, 0.13) * (1 + 0.1 * Math.cos(4 * ang));      // a lopsided pyramid with four hinted faces
        const H = lm.type === 'horn' ? lm.H : lm.baseFn() + lm.rise;
        if (lm.type === 'spire') lm.top = H;
        if (de >= lm.Rn) return h;
        const peak = H * Math.pow(1 - de / lm.Rn, lm.type === 'horn' ? 1.22 : 1.3) + (150 * (ridged(nMountain, x / 900 + lm.u * 7, z / 900, 3) - 0.3) + 9 * nHill(x / 140, z / 140)) * smoothstep(lm.Rn, lm.Rn * 0.7, de) * smoothstep(0, 0.12 * lm.Rn, de);   // ribs and couloirs
        if (A && lm.type === 'spire' && peak > h) A[4] = lerp(A[4], -240, smoothstep(h, h + 60, peak));         // grey rock, not blue ice, on the steep faces
        return Math.max(h, peak);
      }
      case 'tower': {
        const base = lm.baseFn(), ang = Math.atan2(dz, dx);
        lm.top = base + lm.rise;
        const rc = 105 + 30 * lm.v + 5 * Math.sin(ang * 22);                                    // fluted columns
        const apron = (lm.rise * 0.42) * Math.pow(Math.max(0, 1 - d / lm.R), 1.25);
        const col = lm.rise * smoothstep(rc + 34, rc, organic(dx, dz, rc, lm.u, 0.1, true) / 1.1);
        return lerp(h, Math.max(h, base + Math.max(apron, col) - 4), edge);
      }
      case 'crater': {
        // impact craters really are round — but the rim is ragged and it sits on the land it hit
        const base = lm.baseFn(), ang = Math.atan2(dz, dx), t = organic(dx, dz, 560, lm.u, 0.07) / 560;
        const rim = 105 * (0.75 + 0.45 * nB(Math.cos(ang) * 2.2 + lm.v * 30, Math.sin(ang) * 2.2));
        lm.top = base + 105;
        if (t >= 1) return h + rim * Math.exp(-(t - 1) * 3.2) * edge;                           // ejecta blanket on the existing ground
        const p = -150 + (150 + rim) * t * t + 70 * Math.exp(-((t / 0.13) ** 2));
        return lerp(base + p + 4 * hills(), h + p, smoothstep(0.72, 1, t));
      }
      case 'tiankeng': {
        const base = Math.max(4, lm.baseFn());
        lm.top = base + lm.rise;
        const dm = organic(dx, dz, lm.Rn, lm.u, 0.24);
        let m = lerp(h, Math.max(h, base + lm.rise * (1 + 0.05 * hills())), smoothstep(lm.Rn * 0.96, lm.Rn * 0.66, dm));
        const along = dx * Math.cos(lm.ang) + dz * Math.sin(lm.ang);
        const perp = Math.abs(-dx * Math.sin(lm.ang) + dz * Math.cos(lm.ang) + 70 * nB(along / 420 + lm.w * 9, 3.3));
        m = lerp(-3, m, smoothstep(52, 96, perp));                // a winding slot gorge right through the massif: fly it
        m = lerp(-7, m, smoothstep(228, 268, organic(dx, dz, 250, lm.v, 0.12)));   // the pit, a pond 300 m below the rim
        if (A) { const g = smoothstep(lm.Rn, lm.Rn * 0.8, dm); A[5] = lerp(A[5], 1, g); A[6] = lerp(A[6], 1.2, g); }
        return m;
      }
      case 'richat': {
        // an eroded dome: concentric ridges of harder rock, each one broken and wandering
        const q2 = organic(dx, dz, lm.Rn, lm.u, 0.14) / lm.Rn;
        if (q2 >= 1) return h;
        const base = lm.baseFn(), fade = smoothstep(1, 0.72, q2);
        const ph = q2 * Math.PI * 9 + 1.6 * nB(x / 800 + lm.v * 5, z / 800);
        const rings = 26 * (0.55 + 0.45 * nB(x / 500, z / 500 + lm.w * 7)) * Math.cos(ph) * Math.pow(1 - q2, 0.3) + 22 * (1 - q2);
        if (A) { A[1] = lerp(A[1], 0.5 + 0.5 * Math.cos(ph), fade); A[0] = lerp(A[0], 0.75, fade); }
        return lerp(h, base + rings + 2 * hills(), fade);
      }
      case 'bluehole': {
        // a shallow reef bank of no particular shape, and a sinkhole in it
        const db = organic(dx, dz, lm.Rn, lm.u, 0.26), qb = db / lm.Rn;
        if (qb >= 1) return h;
        let bank = -2.4 + 1.3 * nB(x / 300, z / 300) + 2.8 * smoothstep(0.6, 0.72, qb) * smoothstep(0.92, 0.76, qb) * (0.4 + nHill(x / 400, z / 400));
        bank = lerp(-115, bank, smoothstep(200, 250, organic(dx, dz, 230, lm.v, 0.08)));
        return lerp(h, bank, smoothstep(1, 0.8, qb));
      }
      case 'caldera': {
        const ang = Math.atan2(dz, dx), rr = 1150, ds = organic(dx, dz, rr, lm.u, 0.18), fade = smoothstep(lm.Rn, lm.Rn * 0.8, ds);
        if (fade <= 0) return h;
        const gap = smoothstep(-0.62, -0.3, nB(Math.cos(ang) * 0.55 + lm.u * 50, Math.sin(ang) * 0.55));     // one or two channels into the bay
        const Hr = (170 + 110 * lm.v) * (0.75 + 0.25 * nB(Math.cos(ang) * 3, Math.sin(ang) * 3 + lm.w * 9));
        const e = ds - rr;
        let p = e < 0 ? Hr * Math.pow(smoothstep(-330, 0, e), 2.4) : Hr * Math.exp(-e / 380);              // cliff inside, gentle outside
        p = lerp(-60, p, e < 0 ? smoothstep(-420, -280, e) : 1) * gap + (1 - gap) * -30;
        p = Math.max(p, 70 * smoothstep(300, 110, organic(dx - 120, dz + 60, 260, lm.w, 0.2)) - 40);        // the young islet, off-centre
        if (A) { A[2] = lerp(A[2], 0.75, fade); A[0] = lerp(A[0], 0.25, fade); }
        return lerp(h, p + 5 * hills(), fade);
      }
      case 'kailash': {
        const base = lm.baseFn(), pdx = x - lm.px, pdz = z - lm.pz;
        lm.top = base + lm.rise;
        const de = organic(pdx, pdz, 1500, lm.v, 0.14) * (1 + 0.08 * Math.cos(4 * (Math.atan2(pdz, pdx) - lm.ang)));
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
          const ls = organic(x - lk.x, z - lk.z, lk.shore, lm.w, 0.3, true);                       // bays and points, never past the rim
          m = lerp(lk.level - 2 - 12 * (1 - Math.min(1, ls / lk.shore) ** 2), m, smoothstep(lk.shore * 0.8, lk.shore * 1.12, ls));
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
    const snc = nc.slice(), snw = Float64Array.from(nw), sp = pitch;
    pitch = 8;                    // what is measured here is cached (lake levels, landmark bases): it must not depend on who asked first
    begin(px, pz);
    const h = blended(false);
    pitch = sp;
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

  /** Tell the generator how coarsely it is being sampled (m between samples). Physics and trees use 8. */
  const setPitch = (p) => { pitch = p; };

  return { height, sampleAttr, attr: A, forest, setPitch, hash: (ix, iz) => hash2(ix, iz, seed), regionAt, baseAt, landmarksNear, waterLevel, cellAt, climate };
}
