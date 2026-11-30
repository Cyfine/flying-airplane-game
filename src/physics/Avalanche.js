/**
 * A slab avalanche, released when something loads a steep snow slope.
 *
 * The slab is cut into parcels that slide over the terrain under the Voellmy friction law, the
 * standard of avalanche engineering (Voellmy 1955; it is what RAMMS and the Swiss guidelines use):
 *
 *   deceleration = μ·g·cos θ  +  g·v² / (ξ·h)
 *
 * a dry Coulomb term that decides where the flow stops (it runs on while tan θ > μ) and a
 * velocity-squared "turbulent" term that sets how fast it gets: v_max = √(ξ·h·(sin θ − μ cos θ)).
 * μ ≈ 0.2–0.3 and ξ ≈ 1000–2000 m/s² are the textbook ranges for dry flowing snow.
 *
 * What comes from the model: where the snow goes, how fast, where it stops and how much lies
 * there. What is ours: the size of the slab an impact releases, and the snow depth itself.
 * The energy is the slope's own — the impact is only the trigger.
 */
import { Vector3 } from 'three';
import { bump } from '../world/Scars.js';

const G = 9.81, DEG = Math.PI / 180;
const GRID = 6;                                  // m: spacing of the stamps that record slab and deposit
const KERNEL = Math.PI * 1.6 * 1.6 / 3;          // ∫(1−q²)² over a stamp of radius 1.6·GRID, in GRID² units: what one stamp adds on average
const RHO_SLAB = 250, RHO_DEPOSIT = 450;         // kg/m³: the snow as it lay, and as it packs where it stops
const _p = new Vector3(), _v = new Vector3(), _g = {};

export class Avalanche {
  constructor(sys) {
    this.sys = sys;
    this.parcels = [];
    this.active = null;
    this.past = [];
    this.acc = 0;
  }

  get running() { return !!this.active; }

  /** Steep enough to slide, not so steep that snow never stays; deep enough to make a slab. */
  canRelease(g) {
    return !this.active && g.kind === 'snow' && g.snowDepth >= 0.45 && g.slope > 28 * DEG && g.slope < 55 * DEG;
  }

  /** @returns { area, volume, mass } of the slab, or null when this slope has already gone */
  release(x, z, g, energy) {
    if (this.active || this.past.some((p) => Math.hypot(p.x - x, p.z - z) < p.r)) return null;
    const { world, terrain, scars } = this.sys;
    const n = world.groundNormal(x, z, _v);
    let dx = n.x, dz = n.z;                                    // downhill, horizontally
    const hl = Math.hypot(dx, dz);
    if (hl < 1e-4) return null;
    dx /= hl; dz /= hl;
    const thick = Math.min(1.2, g.snowDepth * 0.7);
    const W = Math.min(46, 18 + 4 * Math.log10(1 + energy / 1e3) * 2), up = 0.9 * W, down = 0.45 * W;
    const ev = scars.nextEvent();
    const step = 3.2, parcels = [];
    let area = 0;
    for (let a = -up; a <= down; a += step) {
      for (let c = -W; c <= W; c += step) {
        // a rounded slab: full width at the trigger, narrowing to the crown above it
        const e = (c / W) ** 2 + (a < 0 ? (a / up) ** 2 : (a / down) ** 2);
        if (e > 1) continue;
        const px = x + dx * a - dz * c + (Math.random() - 0.5) * step, pz = z + dz * a + dx * c + (Math.random() - 0.5) * step;
        const gg = terrain.groundAt(px, pz, _g);
        if (gg.kind !== 'snow' || gg.slope < 24 * DEG) continue;
        const h = Math.min(thick, gg.snowDepth * 0.7) * (1 - 0.5 * e * e);
        parcels.push({ x: px, z: pz, vx: 0, vz: 0, vol: step * step * h, mu: 0.2 + Math.random() * 0.1, xi: 1000 + Math.random() * 1000, h: Math.max(0.6, h * 1.5), on: true, t: -Math.hypot(a, c) / 40 - Math.random() * 0.2, x0: px, z0: pz });   // the fracture runs out from the trigger at some 40 m/s
        area += step * step;
      }
    }
    if (parcels.length < 12) return null;
    // the slab is gone from where it lay: a hollow with a step at the crown
    this.stamp(parcels.map((p) => [p.x, p.z, -p.vol]), 1, 0.22, ev, 0);
    const volume = parcels.reduce((s, p) => s + p.vol, 0);
    this.parcels = parcels;
    this.active = { x, z, ev, t: 0, bins: new Map(), volume, mass: volume * RHO_SLAB, area, vmax: 0, run: 0, drop: 0, y0: world.groundHeight(x, z), trees: 0 };
    this.past.push({ x, z, r: 2.5 * W });
    this.sys.notify?.('slide', this.active);
    return { area, volume, mass: volume * RHO_SLAB };
  }

  /**
   * Lay volumes (m³, signed) down as smooth stamps on a grid: [[x, z, volume], …].
   * `bins` keeps one stamp per grid point, so snow that keeps arriving raises the stamp that is there.
   */
  stamp(list, pack, tint, ev, rough, bins = new Map()) {
    const scars = this.sys.scars, touched = new Set();
    for (const [x, z, vol] of list) {
      const i = Math.round(x / GRID), j = Math.round(z / GRID), k = i + ',' + j;
      let b = bins.get(k);
      if (!b) bins.set(k, b = { i, j, v: 0, s: null });
      b.v += vol;
      touched.add(b);
    }
    for (const b of touched) {
      const H = Math.max(-2, Math.min(5, b.v * pack / (GRID * GRID * KERNEL)));
      if (b.s) scars.update(b.s, (s) => { s.H = H; });
      else if (Math.abs(H) >= 0.03) b.s = scars.add(bump({ x: b.i * GRID, z: b.j * GRID, R: 1.6 * GRID, H, rough, tint, g: 3, snow: 1, ev }));
    }
  }

  step(dt) {
    const A = this.active;
    if (!A) return;
    const { world, effects } = this.sys;
    A.t += dt;
    this.acc += dt;
    const sweep = this.acc > 0.2;
    if (sweep) this.acc = 0;
    // a frozen lake is ground to an avalanche: it runs out over the ice
    const iced = world.iceFactor > 0.7;
    const surf = iced ? (x, z) => Math.max(world.groundHeight(x, z), world.waterHeight(x, z)) : (x, z) => world.groundHeight(x, z);
    let moving = 0, stopped = null;
    for (const p of this.parcels) {
      if (!p.on) continue;
      if ((p.t += dt) < 0) { moving++; continue; }                 // the fracture has not reached it yet
      const e = 2;
      const sx = (surf(p.x + e, p.z) - surf(p.x - e, p.z)) / (2 * e);
      const sz = (surf(p.x, p.z + e) - surf(p.x, p.z - e)) / (2 * e);
      const s2 = sx * sx + sz * sz, cos = 1 / Math.sqrt(1 + s2);
      const vh = Math.hypot(p.vx, p.vz);
      // along the path: how steep the ground is in the direction of travel turns horizontal speed into speed along the slope
      const along = vh > 1e-3 ? (sx * p.vx + sz * p.vz) / vh : -Math.sqrt(s2);
      const stretch = Math.sqrt(1 + along * along), v = vh * stretch;
      const drive = G * cos * cos;                                 // horizontal acceleration of a point sliding on the slope: −g·∇h / (1 + |∇h|²)
      let ax = -drive * sx, az = -drive * sz;
      const brake = (p.mu * G * cos + G * v * v / (p.xi * p.h)) / stretch;
      if (vh > 0.05) { ax -= brake * p.vx / vh; az -= brake * p.vz / vh; }
      else if (Math.sqrt(s2) < p.mu) { ax = 0; az = 0; }           // at rest on ground too flat to start it again
      p.vx += ax * dt; p.vz += az * dt;
      if (vh > 0.05 && p.vx * (p.vx - ax * dt) + p.vz * (p.vz - az * dt) < 0 && Math.sqrt(s2) < p.mu) { p.vx = 0; p.vz = 0; }   // friction stops it, it does not push it back uphill
      p.x += p.vx * dt; p.z += p.vz * dt;
      const speed = Math.hypot(p.vx, p.vz) * stretch;
      if (speed > A.vmax) A.vmax = speed;
      const y = surf(p.x, p.z);
      const wet = !iced && world.waterHeight(p.x, p.z) > y + 0.3;
      if (wet || (p.t > 1.5 && speed < (s2 < p.mu * p.mu ? 1.5 : 0.4)) || p.t > 75) {
        p.on = false;
        (stopped ??= []).push([p.x, p.z, p.vol]);
        A.run = Math.max(A.run, Math.hypot(p.x - p.x0, p.z - p.z0));
        A.drop = Math.max(A.drop, A.y0 - y);
        if (wet && Math.random() < 0.3) this.sys.waterEntry(_p.set(p.x, y, p.z), p.vol * RHO_SLAB, speed, 'frame');
        continue;
      }
      moving++;
      // the powder cloud: what you see of it
      if (speed > 3 && Math.random() < Math.min(1, 14 * dt)) {
        _p.set(p.x, y + 0.8, p.z);
        _v.set(p.vx * 0.7 + (Math.random() - 0.5) * 3, 1 + speed * 0.12 + Math.random() * 2, p.vz * 0.7 + (Math.random() - 0.5) * 3);
        const big = Math.min(2.2, 0.7 + speed / 18);
        effects.alpha.emit(_p, _v, { life: 2.5 + Math.random() * 2.5, size: [2.5 * big, (7 + Math.random() * 6) * big], c0: [0.96, 0.98, 1, 0.5], c1: [0.96, 0.98, 1, 0], drag: 0.9, gravity: -0.01, spin: (Math.random() - 0.5) });
      }
      if (sweep && speed > 5) {
        _v.set(p.vx, 0, p.vz);
        world.forEachTreeNear(p.x, p.z, 2.5, (tree) => { if (tree.alive && Math.random() < 0.6) { world.breakTree(tree, _v, A.trees++ % 5 !== 0); } });   // most are buried or carried off; one in five is left lying
      }
    }
    // what has stopped is laid down where it stopped, packed denser than it lay
    if (stopped) this.stamp(stopped, RHO_SLAB / RHO_DEPOSIT, 0.12, A.ev, 0.45, A.bins);
    if (!moving) {
      this.active = null;
      this.last = A;
      this.sys.notify?.('slideEnd', A);
      if (this.sys.report && this.sys.report.slide) Object.assign(this.sys.report.slide, { run: A.run, vmax: A.vmax, drop: A.drop, trees: A.trees, done: true });
    }
  }
}
