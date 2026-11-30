/**
 * What happens to the world when something hits it. Impact.js says how big the crater is;
 * this puts it in the ground (Scars), throws the ejecta, breaks the trees, starts the slide,
 * and keeps the record: every crash leaves the scar its energy, angle and ground allow.
 *
 * Formula or simulation? The crater's shape is computed once, at the moment of impact, from the
 * scaling law. The wreckage is simulated (rigid bodies): where a piece comes down hard it digs
 * its own pit by the same law, where it slides through snow or sand it leaves a track. Ejecta
 * are thrown ballistically so that they land where the blanket formula piles the soil up.
 */
import { Vector3, Quaternion, Mesh, IcosahedronGeometry, MeshLambertMaterial } from 'three';
import { GROUND, impact, ejectaThrow, waterCavity, bowlRadius, rimHeight, TNT } from './Impact.js';
import { bowl, groove, KINDS } from '../world/Scars.js';
import { Avalanche } from './Avalanche.js';

const _t = new Vector3(), _p = new Vector3(), _v = new Vector3();
const rnd = (a, b) => a + Math.random() * (b - a);
const DUST = { soil: [0.45, 0.36, 0.26], sand: [0.76, 0.68, 0.5], rock: [0.6, 0.6, 0.6], snow: [0.95, 0.97, 1] };
const CLOD = { soil: [0.17, 0.11, 0.07], sand: [0.6, 0.5, 0.33], rock: [0.42, 0.41, 0.4], snow: [0.93, 0.96, 1] };
const STORE = 'flying-airplane.scars';

export class ImpactSystem {
  /** @param notify (kind, data): 'slide' | 'slideEnd' | 'rockfall' — whoever owns the screen and the speakers says it */
  constructor({ world, terrain, effects, debris, water, audio, seed, notify }) {
    Object.assign(this, { world, terrain, effects, debris, water, audio, seed, notify });
    this.scars = terrain.scars;
    this.avalanche = new Avalanche(this);
    /** bowls of the event in progress, so that pieces landing in the same place deepen one crater instead of stacking several */
    this.recent = [];
    this.timers = [];
    this.report = null;
    this.savedVersion = 0;
    this.saveIn = 0;
    this.rockGeo = new IcosahedronGeometry(1, 0);
    this.rockMat = { rock: new MeshLambertMaterial({ color: 0x8f8a84, flatShading: true }), soil: new MeshLambertMaterial({ color: 0x5b4130, flatShading: true }) };
    this.load();
    // the last few seconds before the page goes are worth keeping too
    globalThis.addEventListener?.('pagehide', () => { if (this.scars.version !== this.savedVersion) this.save(); });
  }

  // ---------------------------------------------------------------- the ground under a point
  /** Material record for a wreck, looked up again only when it has moved on. */
  groundFor(b) {
    const g = b._g;
    if (g && Math.abs(b.pos.x - g.x) < 5 && Math.abs(b.pos.z - g.z) < 5) return g;
    const o = this.terrain.groundAt(b.pos.x, b.pos.z, g ?? {});
    o.x = b.pos.x; o.z = b.pos.z;
    o.G = GROUND[o.kind] ?? GROUND.rock;      // lava is rock to a wreck
    return (b._g = o);
  }

  // ---------------------------------------------------------------- the first impact
  /**
   * @param e { at, vel, parts: [{ kind, mass }], overWater, fuel (0..1), burning }
   * @returns the report, with { normal, ground } for whoever throws the wreckage
   */
  crash(e) {
    const { at, vel, parts } = e;
    const ev = this.scars.nextEvent();
    this.recent.length = 0;
    const mass = parts.reduce((a, p) => a + p.mass, 0), speed = vel.length();
    const rep = this.report = {
      ev, t: 0, at: at.clone(), mass, speed, energy: 0.5 * mass * speed * speed, angle: 0, ground: 'air', under: null, snowDepth: 0,
      crater: null, moved: 0, coupled: 0, trail: 0, pieces: 0, water: false, slide: null, rocks: 0, trees: 0, normal: new Vector3(0, 1, 0), G: null,
    };
    rep.tnt = rep.energy / TNT;
    if (e.overWater) {
      rep.water = true; rep.ground = 'water';
      const vn = Math.max(0, -vel.y);
      rep.angle = Math.atan2(vn, Math.hypot(vel.x, vel.z));
      rep.cavity = this.waterEntry(at, mass, Math.max(vn, speed * 0.35), 'frame');
      return rep;
    }
    const agl = at.y - this.world.groundHeight(at.x, at.z);
    if (agl > 3) return rep;                                   // came apart in the air: the pieces will make their own marks
    const n = this.world.groundNormal(at.x, at.z, rep.normal);
    const vn = Math.max(0, -vel.dot(n));
    _t.copy(vel).addScaledVector(n, vn);
    const vt = _t.length();
    let ax = _t.x, az = _t.z;
    const hl = Math.hypot(ax, az);
    if (hl > 0.5) { ax /= hl; az /= hl; } else { const a = Math.random() * 6.283; ax = Math.cos(a); az = Math.sin(a); }
    const g = this.terrain.groundAt(at.x, at.z);
    rep.ground = g.kind; rep.under = g.under; rep.snowDepth = g.snowDepth; rep.slope = g.slope;
    rep.angle = Math.atan2(vn, Math.max(vt, 1e-6));
    rep.G = GROUND[g.kind] ?? GROUND.rock;
    if (g.kind === 'lava') return rep;                          // nothing to dig in, and nothing left to see

    const r = impact(parts, vn, vt, g);
    rep.moved = r.moved; rep.coupled = r.coupled; rep.work = r.work;
    const burnt = e.fuel > 0.02 ? Math.min(0.9, 0.5 + e.fuel * 0.5) : 0;
    let big = null;
    for (const b of r.bowls) {
      const lean = 0.75 * (1 - 1 / b.s), off = b.R * b.s * (1 - 1 / b.s) * 0.7;
      const s = this.scars.add(bowl({
        x: at.x + ax * off, z: at.z + az * off, R: b.R, s: b.s, ax, az, d: b.d, d0: b.d0, rim: b.rim, lean,
        g: KINDS.indexOf(b.ground), sc: b.ground === 'snow' ? burnt * 0.35 : burnt, snow: b.ground === 'snow' ? 1 : 0, ev,
      }));
      s.V = b.V;
      this.recent.push(s);
      if (!big || b.V > big.V) big = b;
      this.ejecta(s.x, at.y, s.z, b, ax, az, b.ground, lean);
    }
    // even where nothing is dug the turf is torn and the fire leaves its mark
    const span = Math.cbrt(mass / 250);
    if (!big || big.R * big.s < 0.9 * span) {
      const k = g.kind === 'snow' ? 3 : KINDS.indexOf(g.under);
      this.scars.add(bowl({ x: at.x + ax * span, z: at.z + az * span, R: 0.7 * span, s: Math.min(3, 1 + vt / 25), ax, az, d: 0.04, rim: 0, g: Math.max(0, k), sc: burnt * 0.8, snow: g.kind === 'snow' ? 1 : 0, ev }));
    }
    if (big) rep.crater = { width: 2 * big.R, length: 2 * big.R * big.s, depth: r.bowls.reduce((a, b) => a + b.d, 0), volume: r.bowls.reduce((a, b) => a + b.V, 0), ground: big.ground };
    const reach = big ? big.R * big.s : span;
    rep.trees = this.fellTrees(at.x, at.z, Math.max(1.5, reach * 1.15), vel, rep.energy > 2e7 ? reach * 2.2 : 0);
    if (g.under === 'rock' && rep.energy > 3e4) this.chips(at, n, vel, r.bowls.find((b) => b.ground === 'rock')?.V ?? 0, 'rock');
    else if (big && big.ground === 'soil' && big.R > 1.2) this.chips(at, n, vel, big.V * 0.02, 'soil');
    if (g.under === 'rock' && g.slope > 0.6 && rep.energy > 1e5) rep.rocks = this.rockfall(at, n, rep.energy);
    if (this.avalanche.canRelease(g)) rep.slide = this.avalanche.release(at.x, at.z, g, rep.energy);
    this.audio?.thud(Math.min(1.5, 0.4 + Math.log10(1 + rep.energy / 1e5) * 0.4));
    return rep;
  }

  // ---------------------------------------------------------------- wreckage coming down
  /** A piece of wreckage (or a boulder) hit the ground at normal speed vn, sliding at vt (world vector along the ground). */
  debrisHit(b, p, n, vn, vtv) {
    if (b.age - (b._pitAge ?? -1) < 0.12 || (b.kind === 'tree' && vn < 8)) return;
    const g = this.groundFor(b);
    if (g.kind === 'lava') return;
    const vt = vtv.length();
    const r = impact([{ kind: b.kind, mass: b.mass }], vn, vt, g);
    if (this.avalanche.canRelease(g) && 0.5 * b.mass * vn * vn > 2e3) this.avalanche.release(p.x, p.z, g, 0.5 * b.mass * vn * vn);
    if (!r.bowls.length) return;
    b._pitAge = b.age;
    let ax = vtv.x, az = vtv.z;
    const hl = Math.hypot(ax, az);
    if (hl > 0.3) { ax /= hl; az /= hl; } else { ax = 1; az = 0; }
    for (const nb of r.bowls) {
      if (nb.V < 0.012) continue;
      const gi = KINDS.indexOf(nb.ground), G = GROUND[nb.ground], capped = nb.d0 > nb.d;
      // landed in a crater that is already there? one deeper crater, not two stacked
      const near = capped ? null : this.recent.find((s) => s.g === gi && s.d0 === s.d && Math.hypot(s.x - p.x, s.z - p.z) < 0.7 * (s.R * s.s + nb.R));
      if (near) {
        this.scars.update(near, (s) => {
          const V = s.V + nb.V, w = nb.V / V, Rr = bowlRadius(V, G.aspect);
          s.x += (p.x - s.x) * w; s.z += (p.z - s.z) * w;
          s.V = V; s.R = Rr / Math.sqrt(s.s); s.d = s.d0 = 2 * G.aspect * Rr; s.rim = rimHeight(V, Rr, G.keep);
        });
      } else if (this.recent.length < 40) {
        const s = this.scars.add(bowl({ x: p.x, z: p.z, R: nb.R, s: nb.s, ax, az, d: nb.d, d0: nb.d0, rim: nb.rim, lean: 0.75 * (1 - 1 / nb.s), g: gi, sc: b.burn > 2 ? 0.5 : 0, snow: gi === 3 ? 1 : 0 }));
        s.V = nb.V;
        this.recent.push(s);
      }
      if (nb.R > 0.35) this.ejecta(p.x, p.y, p.z, nb, ax, az, nb.ground, 0.75 * (1 - 1 / nb.s), 0.5);
    }
  }

  /** A piece resting on the ground and moving: in snow or sand it sinks until the ground carries it, and leaves a track. */
  debrisSlide(b) {
    if (!b.ev) return;                                            // wreckage only: a hundred sliding trees would cover the slope in tracks
    const g = this.groundFor(b), G = g.G;
    if (G.bearing > 2e5 || g.kind === 'lava') { b._trail = null; return; }
    const hs = Math.hypot(b.vel.x, b.vel.z);
    if (hs < 1) { b._trail = null; return; }
    const tr = b._trail;
    if (!tr) { b._trail = { x: b.pos.x, z: b.pos.z, d: 0, n: b._trail0 ?? 0 }; return; }
    if (tr.n >= 18 || Math.hypot(b.pos.x - tr.x, b.pos.z - tr.z) < 3.5) return;
    const w = Math.min(1.6, Math.max(0.3, Math.min(b.half.x, b.half.z) * 1.2 + 0.15));
    const d = Math.min(g.kind === 'snow' ? 0.7 * g.snowDepth : 0.25, b.mass * 9.81 / (G.bearing * 2 * w));
    if (d > 0.03) this.scars.add(groove({ x: tr.x, z: tr.z, x1: b.pos.x, z1: b.pos.z, w, d: tr.d, d1: d, berm: 1.4 * G.keep, g: KINDS.indexOf(g.kind), snow: g.kind === 'snow' ? 1 : 0 }));
    tr.x = b.pos.x; tr.z = b.pos.z; tr.d = d > 0.03 ? d : 0; tr.n++; b._trail0 = tr.n;
  }

  // ---------------------------------------------------------------- water
  /** Something goes into the water: the cavity it opens sets the splash, the jet that follows, and the wavelength of the rings. */
  waterEntry(p, mass, U, kind = 'frame') {
    const c = waterCavity(mass, U, kind), R = Math.min(c.R, 16);
    const y = this.world.waterHeight(p.x, p.z);
    this.water.addRipple(p.x, p.z, Math.min(1.5, 0.2 + 0.16 * R), R);
    this.effects.splashCrown(_p.set(p.x, y, p.z), R);
    // the cavity closes after about √(R/g) and throws the central jet
    const at = new Vector3(p.x, y, p.z);
    this.timers.push({ t: 1.1 * Math.sqrt(R / 9.81), fn: () => { this.effects.splashJet(at, R); this.water.addRipple(at.x, at.z, Math.min(0.8, 0.08 + 0.07 * R), R * 0.6); } });
    this.audio?.splash(Math.min(1.3, 0.25 + R / 8));
    return c;
  }

  // ---------------------------------------------------------------- things thrown
  /** Clods on ballistic arcs that end where the blanket formula says the soil comes down; dust where they left. */
  ejecta(x, y, z, b, ax, az, kind, lean = 0, share = 1) {
    const Req = b.R * Math.sqrt(b.s), fx = this.effects, clod = CLOD[kind], dust = DUST[kind];
    const n = Math.round(Math.min(340, (12 + 24 * Req * Req) * share));
    const base = Math.atan2(az, ax), big = Math.min(1.7, 0.55 + Req * 0.22);
    for (let i = 0; i < n; i++) {
      let phi = Math.random() * 6.283;
      if (lean > 0 && Math.random() * (1 + lean) > 1 + lean * Math.cos(phi)) phi = (Math.random() - 0.5) * 2.2;   // more of it goes downrange
      const { v } = ejectaThrow(Req, Math.random());
      const el = rnd(0.55, 1.0), c = Math.cos(phi + base), s = Math.sin(phi + base);
      _p.set(x + c * Req * 0.8, y + 0.2, z + s * Req * 0.8);
      _v.set(c * Math.cos(el) * v, Math.sin(el) * v, s * Math.cos(el) * v);
      const life = Math.max(0.35, 2 * v * Math.sin(el) / 9.81);
      if (kind === 'snow') fx.alpha.emit(_p, _v.multiplyScalar(0.6), { life: rnd(1.2, 2.6), size: [rnd(0.5, 1) * big, rnd(2, 4) * big], c0: [...clod, 0.85], c1: [...clod, 0], drag: 1.3, gravity: 0.35, spin: rnd(-1, 1) });
      else { const sz = rnd(0.16, 0.42) * big; fx.alpha.emit(_p, _v, { life, size: [sz, sz * 0.9], c0: [...clod, 1], c1: [...clod, 0.9], drag: 0.04, gravity: 1, spin: rnd(-4, 4) }); }
    }
    const puffs = Math.round(Math.min(30, (4 + Req * 5) * share));
    for (let i = 0; i < puffs; i++) {
      const a = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * Req;
      _p.set(x + Math.cos(a) * rr, y + 0.4, z + Math.sin(a) * rr);
      _v.set(Math.cos(a) * rnd(1, 5) * big, rnd(1.5, 6) * big, Math.sin(a) * rnd(1, 5) * big);
      fx.alpha.emit(_p, _v, { life: rnd(2, 4.5), size: [1.2 * big, rnd(3, 6.5) * big], c0: [...dust, 0.42], c1: [...dust, 0], drag: 1.5, gravity: -0.015, spin: rnd(-0.6, 0.6) });
    }
  }

  /** A lump of rock or soil as a rigid body. */
  lump(pos, vel, size, kind) {
    const m = new Mesh(this.rockGeo, this.rockMat[kind]);
    const h = new Vector3(size * rnd(0.7, 1.2), size * rnd(0.5, 0.85), size * rnd(0.7, 1.2));
    m.scale.copy(h).multiplyScalar(1.15);
    m.castShadow = true;
    const rho = kind === 'rock' ? 2700 : 1600;
    return this.debris.spawn({
      object: m, mass: rho * 4.2 * h.x * h.y * h.z, half: h, pos, quat: new Quaternion().setFromAxisAngle(_v.set(Math.random(), Math.random(), Math.random()).normalize(), Math.random() * 6),
      vel, angVel: new Vector3(rnd(-4, 4), rnd(-4, 4), rnd(-4, 4)), density: rho, friction: 0.75, restitution: kind === 'rock' ? 0.32 : 0.05, kind: kind === 'rock' ? 'rock' : 'clod', shared: true,
    });
  }

  /** Spall: the pieces a hard impact knocks off the rock (or the clods it throws out of the soil). */
  chips(at, n, vel, V, kind) {
    const count = Math.round(Math.min(9, 2 + Math.cbrt(Math.max(V, 0.001)) * 6));
    for (let i = 0; i < count; i++) {
      const size = Math.min(0.55, Math.max(0.12, Math.cbrt(V / count) * rnd(0.5, 1)));
      const a = Math.random() * 6.283, sp = rnd(3, 11);
      this.lump(new Vector3(at.x + Math.cos(a) * 0.6, at.y + 0.5, at.z + Math.sin(a) * 0.6),
        new Vector3(Math.cos(a) * sp, rnd(3, 9), Math.sin(a) * sp).addScaledVector(n, 2).addScaledVector(vel, 0.04), size, kind);
    }
    if (kind === 'rock') for (let i = 0; i < 6; i++) this.effects.sparkle(_p.set(at.x + rnd(-1, 1), at.y + 0.3, at.z + rnd(-1, 1)));
  }

  /** On steep rock the impact works loose more than it breaks: boulders that the slope then carries down with its own energy. */
  rockfall(at, n, energy) {
    const count = Math.round(Math.min(10, 2 + Math.log10(energy / 1e5) * 2.5));
    _t.set(n.x, 0, n.z);                        // downhill, horizontally
    if (_t.lengthSq() < 1e-6) return 0;
    _t.normalize();
    for (let i = 0; i < count; i++) {
      const side = rnd(-6, 6), up = rnd(-2, 8);
      const x = at.x - _t.x * up - _t.z * side, z = at.z - _t.z * up + _t.x * side;
      const size = rnd(0.35, 1.1) * Math.min(1.4, 0.7 + Math.log10(energy / 1e5) * 0.15);
      this.lump(new Vector3(x, this.world.groundHeight(x, z) + size + 0.3, z), new Vector3(_t.x * rnd(1, 4), rnd(0.5, 3), _t.z * rnd(1, 4)), size, 'rock');
    }
    this.notify?.('rockfall', count);
    return count;
  }

  /** Trees inside the crater go with it; a big impact flattens the ones around, away from the centre. */
  fellTrees(x, z, r, vel, blast) {
    let n = 0;
    const hit = [];
    this.world.forEachTreeNear(x, z, Math.max(r, blast), (tree) => { if (tree.alive) hit.push(tree); });
    for (const tree of hit) {
      const dx = tree.x - x, dz = tree.z - z, d = Math.hypot(dx, dz);
      if (d < r) _v.copy(vel).multiplyScalar(0.3).add(_p.set(dx, 0, dz).multiplyScalar(4 / (d + 0.5)));
      else if (d < blast) _v.set(dx, 0, dz).multiplyScalar(18 * (1 - d / blast) / d);
      else continue;
      this.world.breakTree(tree, _v);
      n++;
    }
    return n;
  }

  // ---------------------------------------------------------------- time
  update(dt) {
    for (let i = this.timers.length - 1; i >= 0; i--) { const t = this.timers[i]; if ((t.t -= dt) <= 0) { this.timers.splice(i, 1); t.fn(); } }
    this.avalanche.step(dt);
    const rep = this.report;
    if (rep && rep.t < 40) {
      rep.t += dt;
      let far = 0, pieces = 0;
      for (const b of this.debris.bodies) { if (b.ev !== rep.ev) continue; pieces++; far = Math.max(far, Math.hypot(b.pos.x - rep.at.x, b.pos.z - rep.at.z)); }
      rep.trail = far; rep.pieces = pieces;
    }
    if (this.scars.version !== this.savedVersion && (this.saveIn -= dt) <= 0) this.save();
  }

  // ---------------------------------------------------------------- memory
  save() {
    this.savedVersion = this.scars.version;
    this.saveIn = 3;
    try { localStorage.setItem(STORE, JSON.stringify({ seed: this.seed, ...this.scars.serialize() })); } catch { /* storage unavailable or full: the scars last for this session */ }
  }

  load() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE) ?? 'null');
      if (d && d.seed === this.seed) this.scars.load(d);
    } catch { /* nothing kept */ }
    this.savedVersion = this.scars.version;
  }

  /** Smooth everything over (settings). */
  clear() {
    this.scars.clear();
    this.recent.length = 0;
    this.save();
  }

  /** Snow scars melt with the snow they were made in. */
  melt() {
    const g = {};
    const gone = this.scars.removeWhere((s) => s.snow && this.terrain.groundAt(s.x, s.z, g).kind !== 'snow');
    if (gone) {
      this.recent = this.recent.filter((s) => this.scars.stamps.includes(s));
      if (!this.scars.stamps.some((s) => s.snow)) this.avalanche.past.length = 0;     // next winter's snow can slide again
    }
    return gone;
  }
}
