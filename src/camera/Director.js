/**
 * The camera when nobody is holding it: the cinematic view in flight, and everything after a crash.
 *
 * In flight it is a small set of shots that hold for a few seconds each and never cut on a whim:
 *   flyby   a tripod ahead and to the side, a long lens following the pass. How far to the side is set
 *           by the speed, so that the pan never has to be faster than about one radian a second
 *   track   a camera ship flying alongside, drifting slowly around the aircraft
 *   wing    bolted on off a wingtip, above and behind it: the aircraft holds still and the world rolls
 * A shot is only taken from somewhere that can see the aircraft, and is dropped when the ground gets in the way.
 *
 * After a crash the question is what there is to look at, and that changes by the second:
 *   witness   the moment itself, from a tripod off to one side, far enough back to see what is thrown
 *   fall      a break-up in the air: stay with the largest piece until it comes down
 *   slide     an avalanche the impact set off, watched from beside its path
 *   trail     from where the wreck stopped, back along what it left
 *   orbit     the place, slowly — and the one the player can take hold of
 *   overview  from high up: the scar, the scatter, the rings on the water
 * It runs through them on its own; a drag, the wheel or the camera key takes it over, and then it stays where it is put.
 */
import { Vector3, MathUtils } from 'three';

const DEG = Math.PI / 180;
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3();
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export const CRASH_SHOTS = { witness: '现场', fall: '坠落', slide: '雪崩', trail: '残骸带', orbit: '环绕', overview: '俯瞰' };
export const FLIGHT_SHOTS = { flyby: '掠过', track: '伴飞', wing: '翼尖' };

export class Director {
  /** @param sun unit vector toward the sun (kept up to date by the caller) */
  constructor(world, sun) {
    this.world = world;
    this.sun = sun;
    this.out = { pos: new Vector3(), look: new Vector3(), fov: 40, k: 4, cut: false, body: false, free: false, near: 2 };
    this.shot = null;      // in flight
    this.last = '';
    this.c = null;         // after a crash
    this.blocked = 0;
    this.fov = 40;
  }

  // ---------------------------------------------------------------- what the camera can see
  surface(x, z) { return Math.max(this.world.groundHeight(x, z), this.world.waterHeight(x, z)); }

  /** How far the line of sight clears the ground at its lowest (m; negative: something is in the way). Sampled every dozen metres. */
  clearance(from, to) {
    const d = from.distanceTo(to), n = Math.min(48, Math.max(3, Math.ceil(d / 12)));
    let least = 1e9;
    for (let i = 1; i < n; i++) {
      const t = i / n, x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t;
      least = Math.min(least, from.y + (to.y - from.y) * t - this.world.groundHeight(x, z));
    }
    return least;
  }

  clear(from, to) { return this.clearance(from, to) > 0.8; }

  /** Trees standing in the first third of the view (one right in front of the lens hides everything). */
  treesBefore(from, to) {
    let n = 0;
    for (const t of [0.03, 0.15, 0.3]) {
      const x = from.x + (to.x - from.x) * t, z = from.z + (to.z - from.z) * t, y = from.y + (to.y - from.y) * t;
      this.world.forEachTreeNear(x, z, 1, (tree) => { if (tree.alive && Math.hypot(tree.x - x, tree.z - z) < 6 && tree.y + tree.h > y - 1) n++; });
    }
    return n;
  }

  /** Field of view (degrees) that shows `size` metres at `dist`. */
  fit(dist, size, lo, hi) { return MathUtils.clamp(2 * Math.atan(size / (2 * Math.max(dist, 1))) / DEG, lo, hi); }

  /** Ease the lens instead of pumping it; a cut sets it outright. */
  lens(target, dt, rate = 2.5) {
    this.fov = this.out.cut ? target : this.fov + (target - this.fov) * (1 - Math.exp(-dt * rate));
    return this.fov;
  }

  // ================================================================ in flight
  /** A new shot: the kind depends on how fast and how low the aircraft is, and it is never the one just seen. */
  plan(plane, P) {
    const V = plane.fm.vel, v = V.length(), S = plane.type.camera.dist;
    const agl = P.y - this.surface(P.x, P.z);
    const fwd = _a.copy(V).setY(0);
    if (fwd.lengthSq() < 4) fwd.set(0, 0, -1).applyQuaternion(plane.renderQuat).setY(0);
    fwd.normalize();
    const kinds = [];
    if (v > 12) kinds.push('flyby', 'flyby');
    kinds.push('track');
    if (v > 160) kinds.push('track');                                   // a fast jet is easier to watch from alongside than from the ground
    if (plane.type.wingtips?.length && !plane.fm.telemetry.onGround) kinds.push('wing');
    let kind = pick(kinds.filter((k) => k !== this.last));
    kind ??= kinds[0];
    const s = { kind, t: 0, pos: new Vector3(), S };

    if (kind === 'flyby') {
      // where it will be in a few seconds, and far enough to the side that the pan stays watchable
      const lead = MathUtils.clamp(520 / Math.max(v, 20), 2.2, 4.5), side0 = Math.random() < 0.5 ? -1 : 1;
      const lateral = MathUtils.clamp(v / 1.1, 22, 300);
      const pass = _b.copy(P).addScaledVector(V, lead);
      let ok = false;
      for (const [side, lift] of [[side0, 0], [-side0, 0], [side0, 1], [-side0, 1], [side0, 2.5]]) {
        s.pos.copy(pass).add(_c.set(-fwd.z * side * lateral, 0, fwd.x * side * lateral));
        const g = this.surface(s.pos.x, s.pos.z);
        // low down it stands on the ground; high up it hangs in the air a little below the flight path
        s.pos.y = agl < 160 ? g + rnd(2, 5) + lift * 0.12 * lateral : Math.max(g + 4, pass.y - rnd(0.05, 0.3) * lateral + lift * 0.3 * lateral);
        if (this.clear(s.pos, P) && this.clear(s.pos, pass)) { ok = true; break; }
      }
      if (!ok) return this.plan2(plane, P, 'track', s, fwd);
      s.dur = lead + 2.4;                                               // it has gone by and is leaving: cut
      s.far = Math.max(700, v * 5);
      return s;
    }
    return this.plan2(plane, P, kind, s, fwd);
  }

  plan2(plane, P, kind, s, fwd) {
    s.kind = kind;
    if (kind === 'wing') {
      const tips = plane.type.wingtips, tip = tips[Math.random() < 0.5 ? 0 : tips.length - 1];
      s.mount = new Vector3(tip[0] * 1.15, tip[1] + 0.14 * s.S, tip[2] + 0.4 * s.S);   // off the wingtip, above and behind it: the whole aircraft in front, the horizon doing the rolling
      const eye = plane.type.eye;
      s.aim = new Vector3(0, eye[1] * 0.5, eye[2] - 0.1 * s.S);           // at the cockpit and a little beyond
      s.dur = rnd(5, 7);
      return s;
    }
    // the camera ship: somewhere on a circle around the aircraft, not straight behind (that is the chase view) and not in its path
    const sign = Math.random() < 0.5 ? -1 : 1;
    s.az = sign * rnd(35, 150) * DEG;                                  // 0 = dead astern, ±90° = abeam, ±180° = dead ahead
    s.drift = -sign * rnd(3, 7) * DEG;                                 // creeping toward the tail or the nose
    s.R = s.S * rnd(2.0, 3.2);
    s.h = rnd(-0.12, 0.32);
    s.dur = rnd(7, 9.5);
    s.fwd = fwd.clone();
    this.shipAt(s, P, s.pos);
    return s;
  }

  shipAt(s, P, out) {
    const f = s.fwd, sa = Math.sin(s.az), ca = Math.cos(s.az);
    out.set(P.x + (-f.z * sa - f.x * ca) * s.R, P.y + s.h * s.R, P.z + (f.x * sa - f.z * ca) * s.R);
    const g = this.surface(out.x, out.z) + 2.5;
    if (out.y < g) out.y = g;
    return out;
  }

  /** Cinematic view while flying. Returns { pos, look, fov, k, cut, body, free, near }. */
  flight(dt, plane, P) {
    const o = this.out, V = plane.fm.vel;
    let s = this.shot;
    o.cut = false;
    if (s) {
      s.t += dt;
      const see = s.kind === 'wing' || this.clear(s.kind === 'flyby' ? s.pos : o.pos, P);
      this.blocked = see ? 0 : this.blocked + dt;
      if (s.t > s.dur || this.blocked > 0.5 || (s.kind === 'flyby' && s.pos.distanceTo(P) > s.far) || (s.kind === 'wing' && plane.fm.telemetry.onGround)) s = null;
    }
    if (!s) { s = this.shot = this.plan(plane, P); this.last = s.kind; this.blocked = 0; o.cut = true; }
    o.body = false; o.free = false; o.near = 2;

    if (s.kind === 'flyby') {
      o.pos.copy(s.pos);
      o.look.copy(P).addScaledVector(V, 0.12);
      o.fov = this.lens(this.fit(s.pos.distanceTo(P), 3.3 * s.S, 6, 48), dt, 2.2);
      o.k = 1000;
    } else if (s.kind === 'wing') {
      const q = plane.renderQuat, cg = plane.fm.cg;
      o.pos.copy(s.mount).sub(cg).applyQuaternion(q).add(plane.renderPos);
      o.look.copy(s.aim).sub(cg).applyQuaternion(q).add(plane.renderPos);
      o.fov = this.lens(58, dt);
      o.k = 1000; o.body = true; o.free = true; o.near = 0.4;
    } else {
      // the ship holds its bearing from the flight path, not from the nose: the aircraft can roll and pull in front of it
      const f = _a.copy(V).setY(0);
      if (f.lengthSq() > 9) s.fwd.lerp(f.normalize(), 1 - Math.exp(-dt * 1.2)).normalize();
      s.az += s.drift * dt;
      this.shipAt(s, P, o.pos);
      // it keeps station exactly (a lag would leave a fast jet behind); the aim wanders a little, as a hand-held lens does
      o.look.copy(P).addScaledVector(s.fwd, Math.sin(s.t * 0.7) * 0.14 * s.S);
      o.look.y += Math.sin(s.t * 0.9 + 1) * 0.07 * s.S;
      o.fov = this.lens(this.fit(s.R, 3.4 * s.S, 24, 46), dt);
      o.k = 1000;
    }
    return o;
  }

  get flightShot() { return this.shot?.kind ?? null; }
  endFlight() { this.shot = null; this.blocked = 0; }

  // ================================================================ after a crash
  begin(plane, P) {
    const rep = plane.impact;
    const at = rep?.at ? rep.at.clone() : P.clone();
    const air = !rep || rep.ground === 'air';
    const v = plane.impactVel ?? plane.fm.vel;
    const dir = new Vector3(v.x, 0, v.z);
    if (dir.lengthSq() < 1) dir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    dir.normalize();
    const E = rep?.energy ?? 1e5, crater = rep?.crater;
    this.c = {
      t: 0, at, dir, E, air, water: !!rep?.water, ev: rep?.ev ?? 0,
      reach: crater ? crater.length * 0.5 : rep?.cavity ? Math.min(rep.cavity.R, 16) : Math.cbrt((rep?.mass ?? 800) / 250),
      shot: null, st: 0, manual: false, hold: 0, az: 0, el: 0.36, zoom: 1, tripod: new Vector3(), seen: new Set(), sawSlide: false, W: P.clone(),
    };
    this.go(air && at.y - this.surface(at.x, at.z) > 12 ? 'fall' : 'witness', plane, true);
  }

  end() { this.c = null; }

  /** The largest piece of the wreck, and how far the pieces of this crash lie from the impact. */
  wreck(plane, P) {
    const c = this.c;
    c.W.copy(P);
    let far = 0;
    const bodies = this.world.impacts?.debris.bodies;
    if (bodies) for (const b of bodies) { if (b.ev && b.ev === c.ev) far = Math.max(far, Math.hypot(b.pos.x - c.at.x, b.pos.z - c.at.z)); }
    c.spread = far;
    c.trail = Math.hypot(c.W.x - c.at.x, c.W.z - c.at.z);
    const wf = plane.wreckFocus;
    c.wreckSpeed = wf ? wf.vel.length() : 0;
    c.settled = !wf || wf.asleep || c.wreckSpeed < 1.5;
  }

  /** Shots that make sense now, in the order the camera key steps through them. */
  available() {
    const c = this.c, av = this.world.impacts?.avalanche, list = [];
    if (!c.air || c.landed) list.push('witness');
    if (c.air && !c.landed) list.push('fall');
    if (av?.active || c.sawSlide) list.push('slide');
    if (c.trail > 55 && c.settled) list.push('trail');
    list.push('orbit', 'overview');
    return list;
  }

  /**
   * Place a tripod about `D` from `target`: somewhere that sees it and the air above it, well clear of the ground
   * in between, with no tree in front of the lens and, other things equal, the sun behind the camera.
   */
  tripod(target, D, lift, angles, out) {
    const c = this.c, base = Math.atan2(c.dir.z, c.dir.x);
    let best = -1e9;
    for (const a of angles) {
      for (const side of [1, -1]) {
        for (const f of [1, 0.75, 1.3]) {
          for (const h of [1, 2.3]) {
            const ang = base + side * a * DEG;
            _a.set(target.x + Math.cos(ang) * D * f, 0, target.z + Math.sin(ang) * D * f);
            _a.y = Math.max(this.surface(_a.x, _a.z) + lift * h, target.y + lift * h * 0.4);
            _b.copy(target).y += 1.5;
            const gap = this.clearance(_a, _b);
            let score = gap > 0.8 ? Math.min(gap, 8) * 0.5 : -50;
            _b.y += 7;
            if (this.clear(_a, _b)) score += 3;
            score -= 4 * Math.min(3, this.treesBefore(_a, _b));
            if (this.sun) score += 3 * (Math.cos(ang) * this.sun.x + Math.sin(ang) * this.sun.z);
            score -= a * 0.01 + Math.abs(f - 1) * 2 + (h - 1) * 1.2 - Math.random() * 0.8;
            if (score > best) { best = score; out.copy(_a); }
          }
        }
      }
    }
    return out;
  }

  go(kind, plane, auto = false) {
    const c = this.c;
    c.shot = kind; c.st = 0;
    c.seen.add(kind);
    this.out.cut = true;
    this.blocked = 0;
    if (!auto) c.manual = true;
    const W = c.W, at = c.at;
    if (kind === 'witness') {
      const D = MathUtils.clamp(26 + 13 * Math.log10(1 + c.E / 1e5) + 2.5 * c.reach, 34, 150) * (c.water ? 1.15 : 1);
      this.tripod(at, D, c.water ? 3 : MathUtils.clamp(0.13 * D, 3, 12), [80, 105, 55, 135], c.tripod);
    } else if (kind === 'trail') {
      // beyond where it stopped, a little to one side, looking back along what it left
      const L = c.trail, side = Math.random() < 0.5 ? -1 : 1;
      _a.set(W.x - at.x, 0, W.z - at.z).normalize();
      c.tripod.set(W.x + _a.x * (14 + 0.1 * L) - _a.z * side * 8, 0, W.z + _a.z * (14 + 0.1 * L) + _a.x * side * 8);
      c.tripod.y = Math.max(this.surface(c.tripod.x, c.tripod.z) + 3.5 + 0.035 * L, W.y + 3);
    } else if (kind === 'slide') {
      const av = this.world.impacts.avalanche, A = av.active ?? av.last;
      const n = this.world.groundNormal(A.x, A.z, _b);
      const dx = n.x, dz = n.z, hl = Math.hypot(dx, dz) || 1;            // downhill
      c.slideDir = new Vector3(dx / hl, 0, dz / hl);
      let best = -1e9;
      for (const side of [1, -1]) {
        for (const [down, out] of [[110, 120], [60, 150], [170, 100]]) {
          _a.set(A.x + c.slideDir.x * down - c.slideDir.z * side * out, 0, A.z + c.slideDir.z * down + c.slideDir.x * side * out);
          _a.y = this.surface(_a.x, _a.z) + 26;
          _c.set(A.x, this.surface(A.x, A.z) + 2, A.z);
          const score = (this.clear(_a, _c) ? 0 : -50) + Math.random();
          if (score > best) { best = score; c.tripod.copy(_a); }
        }
      }
      c.sawSlide = true;
    } else if (kind === 'fall') {
      c.off = new Vector3(-c.dir.z * 55 - c.dir.x * 20, -6, c.dir.x * 55 - c.dir.z * 20);
    } else {
      // orbit and overview start from where the camera already is, so that taking hold of it does not throw the view around
      const centre = this.centre(_a);
      c.az = Math.atan2(this.out.pos.z - centre.z, this.out.pos.x - centre.x);
      if (kind === 'orbit') c.el = 0.36;
    }
  }

  /** What the settled scene is centred on, and how big it is. */
  centre(out) {
    const c = this.c;
    const w = c.trail > 2 * c.reach + 6 ? 0.42 : 0;
    out.copy(c.at).lerp(c.W, w);
    out.y = Math.max(out.y, this.surface(out.x, out.z));
    c.extent = Math.max(c.reach * 1.6, c.trail * 0.62, Math.min(c.spread ?? 0, 260) * 0.75, 6);
    return out;
  }

  /** After a crash. `P`: where the wreck is. */
  crash(dt, plane, P) {
    if (!this.c) this.begin(plane, P);
    const c = this.c, o = this.out, av = this.world.impacts?.avalanche;
    o.cut = false; o.body = false; o.free = false; o.near = 2;
    c.t += dt; c.st += dt;
    this.wreck(plane, P);
    if (c.hold > 0) c.hold -= dt;

    // ---- the running order, unless the player has taken the camera
    if (!c.manual) {
      const s = c.shot;
      let next = null;
      if (s === 'fall') {
        const agl = c.W.y - this.surface(c.W.x, c.W.z);
        if ((agl < 5 && c.wreckSpeed < 25) || c.settled || c.st > 40) { c.landed = true; c.at.copy(c.W); c.at.y = this.surface(c.W.x, c.W.z); next = 'witness'; }
      } else if (av?.active && s !== 'slide' && c.st > 2.5) next = 'slide';
      else if (s === 'witness') {
        // …until the wreck has stopped, or has gone further than one frame can hold together with where it hit
        if ((c.st > 3.8 && c.settled) || c.st > 8 || c.trail + 3.2 * c.reach + 14 > 1.15 * c.tripod.distanceTo(c.at) || this.blocked > 0.8) next = c.trail > 55 ? 'trail' : 'orbit';
      } else if (s === 'slide') { if (!av?.active && (c.slideEnd = (c.slideEnd ?? 0) + dt) > 3) next = c.trail > 55 && !c.seen.has('trail') ? 'trail' : 'overview'; }
      else if (s === 'trail') { if (c.st > 5.5 || this.blocked > 0.8) next = 'orbit'; }
      else if (s === 'orbit') { if (c.st > 12) next = c.trail > 55 && c.settled && !c.seen.has('trail') ? 'trail' : 'overview'; }
      else if (s === 'overview') { if (c.st > 9) next = 'orbit'; }
      if (next === 'trail' && !c.settled) next = 'orbit';                // not until it has stopped: there is no trail to look back along yet
      if (next) this.go(next, plane, true);
    }

    const s = c.shot, W = c.W, at = c.at;
    if (s === 'witness') {
      // both the place it hit and where the wreck has got to, as long as one frame holds them
      const w = MathUtils.clamp(c.trail / 30, 0, 0.5);
      o.pos.copy(c.tripod);
      o.look.copy(at).lerp(W, w);
      o.look.y += 1 + 0.25 * c.reach;
      const size = c.trail + 3.2 * c.reach + 14 + Math.min(40, c.st * 6);     // and room for what is still in the air
      o.fov = this.lens(this.fit(c.tripod.distanceTo(o.look), size, 20, 62), dt, 1.6);
      o.k = 1000;
      this.blocked = this.clear(c.tripod, _b.copy(W).setY(W.y + 1.5)) ? 0 : this.blocked + dt;
    } else if (s === 'fall') {
      o.pos.copy(W).add(c.off);
      const g = this.surface(o.pos.x, o.pos.z) + 3;
      if (o.pos.y < g) o.pos.y = g;
      o.look.copy(W);
      o.fov = this.lens(36, dt);
      o.k = o.cut ? 1000 : 3;
    } else if (s === 'trail') {
      o.pos.copy(c.tripod);
      o.look.copy(at).lerp(W, 0.55);                                    // the wreck in the foreground, what it left running away behind it
      o.look.y += 1;
      o.fov = this.lens(this.fit(c.tripod.distanceTo(o.look), c.trail * 0.9 + 24, 30, 62), dt);
      o.k = 1000;
      this.blocked = this.clear(c.tripod, _b.copy(at).setY(at.y + 2)) ? 0 : this.blocked + dt;
    } else if (s === 'slide') {
      // the moving snow: its middle and how far it is spread
      let n = 0, sx = 0, sz = 0, r = 0;
      for (const p of av.parcels) { if (p.on) { sx += p.x; sz += p.z; n++; } }
      if (n) { c.slideAt = (c.slideAt ?? new Vector3()).set(sx / n, 0, sz / n); for (const p of av.parcels) if (p.on) r = Math.max(r, Math.hypot(p.x - c.slideAt.x, p.z - c.slideAt.z)); c.slideR = r; }
      const m = c.slideAt ?? _b.copy(at);
      o.pos.copy(c.tripod);
      o.look.set(m.x, this.surface(m.x, m.z) + 3, m.z);
      o.fov = this.lens(this.fit(c.tripod.distanceTo(o.look), 2.2 * (c.slideR ?? 40) + 50, 22, 62), dt, 1.5);
      o.k = 1000;
    } else {
      const over = s === 'overview', centre = this.centre(_c);
      if (over && c.sawSlide && av) {
        // the avalanche belongs in the picture from above
        const A = av.active ?? av.last;
        if (A) { const d = Math.hypot(A.x - centre.x, A.z - centre.z) + (A.run ?? 0); c.extent = Math.max(c.extent, Math.min(d, 420) * 0.6); if (c.slideAt) centre.lerp(_b.set(c.slideAt.x, centre.y, c.slideAt.z), 0.4); }
      }
      if (c.water && over) c.extent = Math.max(c.extent, 30 + Math.min(c.t, 20) * 2.2);                     // the rings keep spreading
      const r = (over ? MathUtils.clamp(1.3 * c.extent + 45, 70, 520) : MathUtils.clamp(1.25 * c.extent + 22, 26, 260)) * c.zoom;
      const el = over ? MathUtils.clamp(1.02 + (c.el - 0.36), 0.5, 1.45) : MathUtils.clamp(c.el, 0.06, 1.45);
      if (c.hold <= 0) c.az += dt * (over ? Math.min(0.07, 6 / r) : Math.min(0.25, 9 / r));
      o.pos.set(centre.x + Math.cos(c.az) * Math.cos(el) * r, centre.y + Math.sin(el) * r, centre.z + Math.sin(c.az) * Math.cos(el) * r);
      o.look.copy(centre);
      o.look.y += over ? 0 : 1 + 0.2 * c.reach;
      o.fov = this.lens(over ? 44 : 50, dt);
      o.k = o.cut ? 1000 : c.hold > 0 ? 14 : 2.5;
    }
    return o;
  }

  get crashShot() { return this.c?.shot ?? null; }

  /** The camera key after a crash: the next shot that makes sense. */
  next(plane) {
    const c = this.c;
    if (!c) return null;
    const list = this.available(), i = list.indexOf(c.shot);
    this.go(list[(i + 1) % list.length], plane);
    return c.shot;
  }

  /** The player takes the camera: from a tripod it becomes the orbit, from there on it turns and tilts with the drag. */
  drag(dx, dy, plane) {
    const c = this.c;
    if (!c) return false;
    if (c.shot !== 'orbit' && c.shot !== 'overview') this.go('orbit', plane);
    c.manual = true;
    c.hold = 3;
    c.az += dx * 0.005;
    c.el = MathUtils.clamp(c.el + dy * 0.004, 0.06, 1.45);
    return true;
  }

  zoom(steps, plane) {
    const c = this.c;
    if (!c || !steps) return false;
    if (c.shot !== 'orbit' && c.shot !== 'overview') this.go('orbit', plane);
    c.manual = true;
    c.zoom = MathUtils.clamp(c.zoom * 1.13 ** steps, 0.3, 3.5);
    return true;
  }
}
