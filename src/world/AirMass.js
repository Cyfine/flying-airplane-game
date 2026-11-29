import { hash2, createNoise2D, createNoise3D } from '../math/noise.js';

export const CLOUD_BASE = 760;      // m above the regional ground — thermals top out here and cumulus form on top
const CELL = 650;                   // one potential thermal per cell
const WAVE_CELL = 320;              // lattice the lee-wave field is evaluated on
const SCAN_STEP = 350, SCAN_N = 30; // how far upwind a point looks for the ridge that makes its wave (~10 km)
const BV = 0.012;                   // Brunt–Väisälä frequency N of a stable atmosphere (1/s): λ = 2πU/N
const gust = createNoise2D(911);
const turb = [0, 1, 2].map((i) => createNoise3D(4201 + i));   // one field per velocity component
const OCTAVES = [900, 300, 100, 33];                            // wavelengths (m) the turbulence is built from
const sst = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const ikey = (ix, iz) => (ix + 200000) * 400009 + (iz + 200000);

/**
 * The moving air the aircraft flies through — shaped by the terrain under it:
 *   wind      season-driven horizontal flow, slower near the surface
 *   gusts     turbulence: a frozen field drifting with the wind, Dryden intensity and scales —
 *             stronger near the ground, in the lee of ridges, in rotors and in thermals
 *   ridge     air forced up windward slopes (w = V·∇h), sinking in the lee
 *   rotor     the churning roll under the first wave crest, behind and below a ridge line
 *   wave      lee waves: a ridge sets the stable air above it oscillating downwind,
 *             w = −W₀ sin(2πd/λ) e^(−d/3λ), smooth lift far above the summits (to the stratosphere)
 *   thermals  columns of rising air (Gaussian core + sinking ring) over sun-heated land,
 *             each with its own life cycle; cumulus clouds sit on top of the strong ones
 * Aerodynamics use velocity relative to THIS air, so wind and lift come out of the
 * same equations — groundspeed ≠ airspeed, crosswind landings, soaring.
 */
export class AirMass {
  constructor(terrain, water, seasons, seed) {
    this.terrain = terrain;
    this.water = water;
    this.seasons = seasons;
    this.seed = seed;
    this.cache = new Map();
    this.coarse = new Map();
    this.waves = new Map();
    this.time = 0;
    /** What the last windAt() was made of (m/s): for the HUD and the knowledge cards. */
    this.last = { ridge: 0, wave: 0, rotor: 0, thermal: 0 };
    this.turbulence = 1;      // 0 = smooth air
    this._g = { au: [0, 0, 0, 0], aw: [0, 0, 0, 0], ox: 0, oz: 0, sigma: 0 };
    this.lens = [];
    this._scan = 0;
  }

  update(dt) { this.time += dt; }

  /** Cloud base (m MSL) over a point: it rides on the regional ground level, so a plateau has its own sky. */
  cloudBase(x, z) { return CLOUD_BASE + Math.max(0, this.terrain.heightfield.baseAt(x, z) - 40); }

  thermalCell(ix, iz) {
    const k = ikey(ix, iz);
    let t = this.cache.get(k);
    if (t !== undefined) return t;
    t = null;
    if (hash2(ix, iz, this.seed + 17) < 0.6) {
      const x = (ix + 0.2 + 0.6 * hash2(ix, iz, this.seed + 18)) * CELL;
      const z = (iz + 0.2 + 0.6 * hash2(ix, iz, this.seed + 19)) * CELL;
      const hf = this.terrain.heightfield;
      const ground = hf.height(x, z);
      if (ground > Math.max(8, hf.waterLevel(x, z))) {
        const base = Math.max(this.cloudBase(x, z), ground + 420);
        t = {
          x, z, ground, base,
          radius: 55 + 70 * hash2(ix, iz, this.seed + 20),
          strength: 1.6 + 2.8 * hash2(ix, iz, this.seed + 21),
          phase: hash2(ix, iz, this.seed + 22) * Math.PI * 2,
          period: 70 + 60 * hash2(ix, iz, this.seed + 23),
        };
      }
    }
    if (this.cache.size > 4000) this.cache.clear();
    this.cache.set(k, t);
    return t;
  }

  /** Current core updraft of a thermal (m/s), including its life cycle and the season. */
  thermalStrength(t) {
    const cycle = 0.5 + 0.5 * Math.sin(this.time * 2 * Math.PI / t.period + t.phase);
    return t.strength * this.seasons.uniforms.uThermals.value * (0.35 + 0.65 * cycle);
  }

  /** Where a thermal's column reaches cloud base (for placing its cumulus). */
  cloudTop(t, out) {
    const u = this.seasons.uniforms, s = u.uWindSpeed.value, az = u.uWindAz.value;
    const h = t.base - t.ground;
    return out.set(t.x + Math.cos(az) * s * h * 0.06, t.base, t.z + Math.sin(az) * s * h * 0.06);
  }

  thermalsNear(x, z, radius) {
    const out = [];
    const r = Math.ceil(radius / CELL);
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let j = -r; j <= r; j++) {
      for (let i = -r; i <= r; i++) {
        const t = this.thermalCell(cx + i, cz + j);
        if (t) out.push({ t, w: this.thermalStrength(t) });
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ lee waves
  /** Terrain on a 250 m lattice, cached: what the wind "sees" of the mountains. */
  coarseH(x, z) {
    const ix = Math.round(x / 250), iz = Math.round(z / 250), k = ikey(ix, iz);
    let h = this.coarse.get(k);
    if (h === undefined) {
      if (this.coarse.size > 60000) this.coarse.clear();
      h = Math.max(0, this.terrain.heightfield.height(ix * 250, iz * 250));
      this.coarse.set(k, h);
    }
    return h;
  }

  /**
   * The ridge that governs the wave at a lattice node: look upwind for the highest crest and the
   * lowest ground between it and here. { A: relief (m), d: distance downwind of the crest, lo, hi, W0, lam }.
   */
  waveNode(ix, iz, wx, wz, speed) {
    const azq = Math.round(Math.atan2(wz, wx) * 10), sq = Math.round(speed);
    const k = ikey(ix, iz);
    let n = this.waves.get(k);
    if (n && n.azq === azq && n.sq === sq) return n;
    const x = ix * WAVE_CELL, z = iz * WAVE_CELL, ux = wx / (speed || 1), uz = wz / (speed || 1);
    let hi = -Infinity, dHi = 0, lo = Infinity, loAtHi = 0;
    for (let s = 0; s <= SCAN_N; s++) {
      const h = this.coarseH(x - ux * s * SCAN_STEP, z - uz * s * SCAN_STEP);
      if (h < lo) lo = h;
      if (h > hi && s > 0) { hi = h; dHi = s * SCAN_STEP; loAtHi = lo; }
    }
    const A = Math.max(0, hi - loAtHi - 120);
    const lam = Math.min(6000, Math.max(1800, 2 * Math.PI * speed / BV));
    n = { azq, sq, A, d: dHi, lo: loAtHi, hi, lam, W0: Math.min(8, 0.0058 * A) * sst(2, 6, speed) * (A > 60 ? 1 : 0) };
    if (this.waves.size > 20000) this.waves.clear();
    this.waves.set(k, n);
    return n;
  }

  /** Vertical speed of the lee wave (and rotor strength) at a point: bilinear over the lattice. */
  waveAt(x, y, z, wx, wz, speed, out) {
    out.w = 0; out.rotor = 0;
    if (speed < 2) return out;
    const gx = x / WAVE_CELL, gz = z / WAVE_CELL, ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
    const ux = wx / speed, uz = wz / speed;
    for (let j = 0; j <= 1; j++) {
      for (let i = 0; i <= 1; i++) {
        const n = this.waveNode(ix + i, iz + j, wx, wz, speed);
        if (n.W0 <= 0) continue;
        const wgt = (i ? fx : 1 - fx) * (j ? fz : 1 - fz);
        const d = n.d + ((x - (ix + i) * WAVE_CELL) * ux + (z - (iz + j) * WAVE_CELL) * uz);
        if (d <= 0) continue;
        const env = Math.exp(-d / (3 * n.lam)) * sst(0, 0.25 * n.lam, d);
        const F = sst(n.lo + 80, n.lo + 80 + 0.75 * (n.hi - n.lo), y) * (1 - sst(15000, 22000, y));
        out.w += wgt * -n.W0 * Math.sin(2 * Math.PI * d / n.lam) * env * F;
        // rotor: under the first crest, below ridge height
        out.rotor += wgt * n.W0 * sst(0.3 * n.lam, 0.6 * n.lam, d) * (1 - sst(1.0 * n.lam, 1.4 * n.lam, d)) * (1 - sst(n.lo + 0.6 * (n.hi - n.lo), n.hi + 60, y));
      }
    }
    return out;
  }

  /**
   * Lenticular clouds: where the streamlines crest, one wavelength downwind of a big ridge.
   * Scans a few lattice nodes per call around (x, z); returns the current list of
   * { x, y, z, size, az } (stable while the wind holds).
   */
  lenticulars(x, z) {
    const u = this.seasons.uniforms, speed = u.uWindSpeed.value, az = u.uWindAz.value;
    const wx = Math.cos(az) * speed, wz = Math.sin(az) * speed;
    const key = Math.round(az * 10) * 100 + Math.round(speed);
    if (key !== this._lensKey) { this._lensKey = key; this.lens = []; }
    const G = 6, step = 2200;
    for (let n = 0; n < 5; n++) {
      const s = this._scan++ % ((2 * G + 1) ** 2);
      const px = (Math.round(x / step) + (s % (2 * G + 1)) - G) * step, pz = (Math.round(z / step) + Math.floor(s / (2 * G + 1)) - G) * step;
      const node = this.waveNode(Math.round(px / WAVE_CELL), Math.round(pz / WAVE_CELL), wx, wz, speed);
      if (node.W0 < 4.5) continue;                                                     // only a strong wave makes cloud
      const nx = Math.round(px / WAVE_CELL) * WAVE_CELL, nz = Math.round(pz / WAVE_CELL) * WAVE_CELL;
      const cx = nx - (wx / speed) * node.d, cz = nz - (wz / speed) * node.d;          // the crest that makes this wave
      const id = ikey(Math.round(cx / 7000), Math.round(cz / 7000));                   // one bank per ridge
      if (this.lens.some((l) => l.id === id)) continue;
      for (let m = 1; m <= (node.W0 > 7 ? 2 : 1); m++) {
        this.lens.push({
          id, x: cx + (wx / speed) * node.lam * m, z: cz + (wz / speed) * node.lam * m, y: node.hi + 0.3 * node.A + 260 + 120 * m,
          size: Math.min(1.5, node.W0 / 4) * (m === 1 ? 1 : 0.7), az, W0: node.W0,
        });
      }
    }
    for (const l of this.lens) l.dist = Math.hypot(l.x - x, l.z - z);
    this.lens = this.lens.filter((l) => l.dist < 24000).sort((a, b) => a.dist - b.dist).slice(0, 24);
    return this.lens;
  }

  /** Air velocity at a point (m/s, world frame). */
  windAt(x, y, z, out) {
    const u = this.seasons.uniforms;
    const speed = u.uWindSpeed.value, az = u.uWindAz.value;
    const wx = Math.cos(az) * speed, wz = Math.sin(az) * speed;
    const ground = this.terrain.groundHeight(x, z);
    const water = this.water.heightAt(x, z);
    const agl = y - Math.max(ground, water);
    const L = this.last;

    // boundary layer: slower near the surface (the gusts are a field of their own: gustField / gustAt)
    const bl = Math.min(1, 0.55 + Math.max(0, agl) / 300);
    out.set(wx * bl, 0, wz * bl);
    L.agl = agl; L.speed = speed;

    // ridge lift: the slope the wind meets, felt at two scales (the facet under you, and the hillside)
    let w = 0;
    L.ridge = 0;
    if (ground > water) {
      const e = 8, E = 140;
      const dhdx = (this.terrain.groundHeight(x + e, z) - this.terrain.groundHeight(x - e, z)) / (2 * e);
      const dhdz = (this.terrain.groundHeight(x, z + e) - this.terrain.groundHeight(x, z - e)) / (2 * e);
      const Dx = (this.terrain.groundHeight(x + E, z) - this.terrain.groundHeight(x - E, z)) / (2 * E);
      const Dz = (this.terrain.groundHeight(x, z + E) - this.terrain.groundHeight(x, z - E)) / (2 * E);
      const near = Math.max(-3, Math.min(5, (wx * dhdx + wz * dhdz) * 1.1)) * Math.exp(-Math.max(0, agl) / 160);
      const hill = Math.max(-4, Math.min(7, (wx * Dx + wz * Dz) * 1.5)) * Math.exp(-Math.max(0, agl) / 420);
      L.ridge = 0.5 * near + hill;
      w += L.ridge;
    }

    // lee wave + rotor
    const wv = this.waveAt(x, y, z, wx, wz, speed, (this._wv ??= { w: 0, rotor: 0 }));
    L.wave = wv.w; L.rotor = wv.rotor;
    w += wv.w;
    if (wv.rotor > 0.2) {
      const t = this.time, r = wv.rotor * 0.55;
      out.x += r * gust(x * 0.016 + t * 0.9, z * 0.016 - 31);
      out.z += r * gust(z * 0.016 - t * 0.8, x * 0.016 + 57);
      w += r * 1.3 * gust(x * 0.02 + 13, z * 0.02 + t * 1.1);
    }

    // thermals: Gaussian core, weak sinking ring, fade in above ground and out at cloud base
    L.thermal = 0;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const t = this.thermalCell(cx + i, cz + j);
        if (!t || y > t.base + 40) continue;
        // the column leans downwind with height
        const h = Math.max(0, y - t.ground);
        const tx = t.x + wx * h * 0.06, tz = t.z + wz * h * 0.06;
        const r = Math.hypot(x - tx, z - tz);
        if (r > t.radius * 3.5) continue;
        const S = this.thermalStrength(t);
        const q = r / t.radius;
        let v = S * Math.exp(-q * q) - 0.22 * S * Math.exp(-((q - 2) ** 2));
        v *= Math.min(1, h / 60) * (1 - Math.min(1, Math.max(0, (y - (t.base - 120)) / 160)));
        L.thermal += v;
      }
    }
    out.y = w + L.thermal;
    return out;
  }

  /**
   * Set up the turbulence where windAt() was last asked: returns its intensity σ (m/s).
   * Low-altitude model of MIL-F-8785C: σ_w = 0.1·W₂₀, σ_u = σ_w / (0.177 + 0.000823h)^0.4 and
   * scale lengths L_w = h, L_u = h / (0.177 + 0.000823h)^1.2 (h in feet), fading above the
   * boundary layer. On top: the air tumbling off slopes, the rotor under a lee wave (severe),
   * and the ragged edges of thermals. The Dryden spectrum L·Ω / (1 + (LΩ)²) decides how the
   * energy is shared between the octaves — small eddies near the ground, long swells up high.
   */
  gustField() {
    const g = this._g, L = this.last;
    g.sigma = 0;
    if (!(this.turbulence > 0)) return 0;
    const agl = Math.max(3, L.agl ?? 100), hft = Math.min(1000, agl * 3.28), k = 0.177 + 0.000823 * hft;
    const fade = Math.exp(-Math.max(0, agl - 300) / 800);
    const extra = 0.12 + 0.3 * Math.abs(L.ridge) * Math.exp(-agl / 500) + 0.55 * L.rotor + 0.3 * Math.abs(L.thermal);
    const sw = (0.1 * 0.55 * L.speed * fade + extra) * this.turbulence;
    const su = (0.1 * 0.55 * L.speed * fade / k ** 0.4 + extra) * this.turbulence;
    const Lw = Math.min(500, Math.max(8, agl)), Lu = Math.min(530, Math.max(20, agl / k ** 1.2));
    let eu = 0, ew = 0;
    for (let i = 0; i < 4; i++) {
      const om = 2 * Math.PI / OCTAVES[i];
      g.au[i] = (Lu * om) / (1 + (Lu * om) ** 2); eu += g.au[i];
      g.aw[i] = (Lw * om) / (1 + (Lw * om) ** 2); ew += g.aw[i];
    }
    for (let i = 0; i < 4; i++) { g.au[i] = su * Math.sqrt(g.au[i] / eu); g.aw[i] = sw * Math.sqrt(g.aw[i] / ew); }
    // the field rides on the wind (Taylor's frozen turbulence)
    const u = this.seasons.uniforms, az = u.uWindAz.value, drift = 0.55 * u.uWindSpeed.value * this.time;
    g.ox = Math.cos(az) * drift; g.oz = Math.sin(az) * drift;
    g.sigma = Math.hypot(su, su, sw) / Math.sqrt(3);
    return g.sigma;
  }

  /** The gust at a point (m/s, world frame), with the intensity set up by the last gustField(). */
  gustAt(x, y, z, out) {
    const g = this._g;
    let gx = 0, gy = 0, gz = 0;
    if (g.sigma > 0) {
      const px = x - g.ox, pz = z - g.oz;
      for (let i = 0; i < 4; i++) {
        const f = 1 / (0.5 * OCTAVES[i]), o = i * 37.3;                // one lattice cell = half a wavelength
        if (g.au[i] > 0.02) { gx += g.au[i] * turb[0](px * f + o, y * f, pz * f); gz += g.au[i] * turb[2](px * f, y * f + o, pz * f); }
        if (g.aw[i] > 0.02) gy += g.aw[i] * turb[1](px * f, y * f, pz * f + o);
      }
    }
    return out.set(gx, gy, gz);
  }
}
