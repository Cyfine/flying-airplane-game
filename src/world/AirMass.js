import { hash2, createNoise2D } from '../math/noise.js';

export const CLOUD_BASE = 760;      // m MSL — thermals top out here and cumulus form on top
const CELL = 650;                   // one potential thermal per cell
const gust = createNoise2D(911);

/**
 * The moving air the aircraft flies through:
 *   wind     season-driven horizontal flow, with low-level gusts
 *   ridge    air forced up windward slopes:  w = V_wind · ∇h, decaying with height
 *   thermals columns of rising air (Gaussian core + sinking ring) over sun-heated land,
 *            each with its own life cycle; cumulus clouds sit on top of the strong ones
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
    this.time = 0;
  }

  update(dt) { this.time += dt; }

  thermalCell(ix, iz) {
    const k = ix * 73856093 ^ iz * 19349663;
    let t = this.cache.get(k);
    if (t !== undefined) return t;
    t = null;
    if (hash2(ix, iz, this.seed + 17) < 0.6) {
      const x = (ix + 0.2 + 0.6 * hash2(ix, iz, this.seed + 18)) * CELL;
      const z = (iz + 0.2 + 0.6 * hash2(ix, iz, this.seed + 19)) * CELL;
      const ground = this.terrain.heightfield.height(x, z);
      if (ground > 8) {
        t = {
          x, z, ground,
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
    const h = CLOUD_BASE - t.ground;
    return out.set(t.x + Math.cos(az) * s * h * 0.06, CLOUD_BASE, t.z + Math.sin(az) * s * h * 0.06);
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

  /** Air velocity at a point (m/s, world frame). */
  windAt(x, y, z, out) {
    const u = this.seasons.uniforms;
    const speed = u.uWindSpeed.value, az = u.uWindAz.value;
    const wx = Math.cos(az) * speed, wz = Math.sin(az) * speed;
    const ground = this.terrain.groundHeight(x, z);
    const water = this.water.heightAt(x, z);
    const agl = y - Math.max(ground, water);

    // boundary layer: slower and gustier near the surface
    const bl = Math.min(1, 0.55 + Math.max(0, agl) / 300);
    const g = Math.exp(-Math.max(0, agl) / 220) * (0.6 + speed * 0.12);
    const n1 = gust(x * 0.01 + this.time * 0.35, z * 0.01), n2 = gust(z * 0.01 - this.time * 0.3, x * 0.01 + 40);
    out.set(wx * bl + n1 * g, 0, wz * bl + n2 * g);

    // ridge lift (only over land)
    let w = gust(x * 0.02 + 7, this.time * 0.5) * g * 0.6;
    if (ground > water) {
      const e = 8;
      const dhdx = (this.terrain.groundHeight(x + e, z) - this.terrain.groundHeight(x - e, z)) / (2 * e);
      const dhdz = (this.terrain.groundHeight(x, z + e) - this.terrain.groundHeight(x, z - e)) / (2 * e);
      const ridge = Math.max(-3, Math.min(5, (wx * dhdx + wz * dhdz) * 1.1));
      w += ridge * Math.exp(-Math.max(0, agl) / 160);
    }

    // thermals: Gaussian core, weak sinking ring, fade in above ground and out at cloud base
    if (y < CLOUD_BASE + 40) {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const t = this.thermalCell(cx + i, cz + j);
          if (!t) continue;
          // the column leans downwind with height
          const h = Math.max(0, y - t.ground);
          const tx = t.x + wx * h * 0.06, tz = t.z + wz * h * 0.06;
          const r = Math.hypot(x - tx, z - tz);
          if (r > t.radius * 3.5) continue;
          const S = this.thermalStrength(t);
          const q = r / t.radius;
          let v = S * Math.exp(-q * q) - 0.22 * S * Math.exp(-((q - 2) ** 2));
          v *= Math.min(1, h / 60) * (1 - Math.min(1, Math.max(0, (y - (CLOUD_BASE - 120)) / 160)));
          w += v;
        }
      }
    }
    out.y = w;
    return out;
  }
}
