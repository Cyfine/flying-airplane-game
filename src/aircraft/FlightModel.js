import { Vector3, Quaternion, Matrix3 } from 'three';
import { PHYSICS } from '../config.js';
import { isa, RHO0 } from './atmosphere.js';
import { Structure } from './Structure.js';
import { Aeroelastic } from './Aeroelastic.js';
import { liftCoefficient, liftUnsteady, separation } from './lift.js';
import { FlightControl } from './FlightControl.js';
import { analyzeShortPeriod } from './Stability.js';

const FWD = new Vector3(0, 0, -1);
const UP = new Vector3(0, 1, 0);
const RIGHT = new Vector3(1, 0, 0);
const AXES = ['pitch', 'roll', 'yaw'];

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3();
const _n = new Vector3(), _r = new Vector3(), _vp = new Vector3(), _f = new Vector3(), _wind = new Vector3(), _vh = new Vector3(), _gv = new Vector3(), _e = new Vector3();
const _qInv = new Quaternion(), _qd = new Quaternion(), _qs = new Quaternion();
const ZERO = new Vector3();

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const approach = (x, target, rate, dt) => x + clamp(target - x, -rate * dt, rate * dt);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };


/**
 * Six-degree-of-freedom rigid body with per-surface (strip) aerodynamics, driven by an
 * aircraft "type" table (aircraft/types/*.js). State lives at the centre of gravity.
 *
 * Pilot stick  ->  FlightControl (NORMAL / SAS / DIRECT law)  ->  actuator commands
 *              ->  rate-limited actuators  ->  surface deflections  ->  aerodynamics
 */
export class FlightModel {
  constructor(world, events = {}, type = null) {
    this.world = world;
    this.events = events;
    this.pos = new Vector3();
    this.vel = new Vector3();
    this.quat = new Quaternion();
    this.angVel = new Vector3();
    this.cg = new Vector3();
    this.cgShift = 0;
    this.inertia = new Matrix3();
    this.invInertia = new Matrix3();
    this.input = { pitch: 0, roll: 0, yaw: 0, throttleDelta: 0, brake: false, override: false, analog: false, instant: false, throttleSet: null };
    this.controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0.75 };   // smoothed pilot stick
    this.cmd = { pitch: 0, roll: 0, yaw: 0 };                         // FCS output
    this.act = { pitch: 0, roll: 0, yaw: 0 };                         // actuator positions
    this.trim = 0;
    this.fuel = 100;
    this.rpm = 0;
    this.spool = 0;
    this.state = 'flying';
    this.time = 0;
    this.fcs = new FlightControl(this);
    this.structure = new Structure(this);
    this.elastic = new Aeroelastic(this);
    // Spin-recovery parachute (X-29 #2 carried one for the high-α programme)
    this.chute = { state: 'stowed', inflate: 0, pos: new Vector3(), dir: new Vector3(0, 0, 1), load: 0 };
    this.telemetry = {
      airspeed: 0, groundspeed: 0, aoa: 0, slip: 0, g: 1, stall: false, agl: 0, vs: 0, airmass: 0,
      onGround: false, rpm: 0, thrust: 0, drag: 0, ps: 0, gearLoad: 0, inWater: false, afterburner: false,
      mach: 0, rho: RHO0, pitch: 0, bank: 0, gamma: 0, p: 0, q: 0, r: 0, downwash: 0,
      authority: 1, gust: 0, propwash: 0, torque: 0,
    };
    this.stability = null;
    this.tab = 0;             // elevator trim tab position (manual controls)
    this.unsteady = true;     // dynamic stall: the separation on each surface is a state that lags (off = the static curve)
    this.gusty = true;        // sample the world's turbulence field at every surface
    this._h = 1 / 240;
    this._force = new Vector3();
    this._torque = new Vector3();
    this._aeroForce = new Vector3();
    if (type) this.setType(type);
  }

  get assist() { return this.fcs.law !== 'DIRECT'; }
  set assist(on) { this.fcs.setLaw(on ? 'NORMAL' : 'DIRECT'); }

  // ---------------------------------------------------------------- configuration

  setType(type) {
    this.type = type;
    this.partNames = Object.keys(type.parts);
    this.parts = {};
    for (const name of this.partNames) {
      const p = type.parts[name];
      this.parts[name] = { name, mass: p.mass, center: new Vector3(...p.center), half: new Vector3(...p.half), maxHealth: p.health, health: p.health, attached: true };
    }
    this.surfaces = type.surfaces.map((s) => {
      const normal = new Vector3(...s.normal).normalize();
      return {
        ...s, mix: s.mix ?? {}, pos: new Vector3(...s.pos), pos0: new Vector3(...s.pos), normal,
        chordEff: s.chord ?? Math.sqrt(s.area / s.aspect),
        span: new Vector3().crossVectors(normal, FWD).normalize(), force: new Vector3(), alpha: 0, stalled: false, cl: 0,
        sep: 0, aPrev: -1, gust: new Vector3(), wash: 0, washK: 0, washX: 0, washY: 0,
        isWing: s.name.startsWith('wing'),
      };
    });
    this.probes = type.probes.map((p) => ({ ...p, pos: new Vector3(...p.pos), contact: false, wet: false, compression: 0 }));
    this.engine = type.engine;
    this.bodyDrag = type.bodyDrag;
    this.configurePropeller();
    this.cgShift = 0;
    this._initialised = false;
    this.cg.set(0, 0, 0);
    this.recomputeMassProperties();
    this.tuneContacts();
    const y = this.pos.y;
    this.pos.y = 0;                    // design quantities are sea-level ones, wherever the type is switched in
    this.computePerformance();
    this.structure.configure();
    this.elastic.configure();
    this.fcs.configure(type);
    this.trim = this.trim0 = this.solveTrim(type.trimSpeed);      // trim0: where the designer left it; a start in the air sets its own
    this.rigPropeller();
    this.pos.y = y;
  }

  /** Move the CG fore/aft (m, + = aft) — the stability lab's slider. */
  setCgShift(m) {
    this.cgShift = m;
    this.recomputeMassProperties();
    const y = this.pos.y;
    this.pos.y = 0;
    this.trim = this.trim0 = this.solveTrim(this.type.trimSpeed);
    this.pos.y = y;
  }

  tuneContacts() {
    const W = this.mass * PHYSICS.gravity;
    const mains = this.probes.filter((p) => p.kind === 'gear').length;
    const aux = this.probes.filter((p) => p.kind === 'tail' || p.kind === 'nose').length;
    for (const p of this.probes) {
      if (p.kind === 'gear' || p.kind === 'tail' || p.kind === 'nose') {
        const share = p.kind === 'gear' ? 0.88 / Math.max(1, mains) : 0.12 / Math.max(1, aux);
        p.k = (W * share) / 0.22;
        p.c = 2 * Math.sqrt(p.k * this.mass * share) * 0.85;
      }
    }
    this.kHard = this.mass * 180;
    this.cHard = this.mass * 16;
  }

  /** Wing area, usable C_Lmax, induced-drag factor, zero-lift drag: for Vs / Vmd markers. */
  computePerformance() {
    const wings = this.surfaces.filter((s) => s.isWing);
    const S = wings.reduce((a, s) => a + s.area, 0);
    const alphaLim = this.type.fbw?.alphaMax ?? Infinity;
    const clmax = wings.reduce((a, s) => a + s.cla * Math.min(s.stall, alphaLim + s.incidence) * s.area, 0) / S;
    const k = wings.reduce((a, s) => a + s.area / (Math.PI * (s.oswald ?? 0.8) * s.aspect), 0) / S;
    const cd0 = this.surfaces.reduce((a, s) => a + s.cd0 * s.area, 0) / S + this.bodyDrag.forward / S;
    const ar = wings.reduce((a, s) => a + s.aspect * s.area, 0) / S;
    this.perf = { S, clmax, k, cd0, ar, span: this.type.wig?.span ?? Math.sqrt(ar * S) };
  }

  /** Stall speed at load factor n and min-drag speed, at the current altitude (m/s). */
  speeds(n = 1) {
    const { rho } = isa(this.pos.y);
    const W = this.mass * PHYSICS.gravity, p = this.perf;
    const mf = this.type.machStall ? 1 - 0.3 * smooth(0.45, 0.75, this.telemetry.mach ?? 0) : 1;   // C_Lmax falls with Mach
    return {
      vs: Math.sqrt((2 * W * Math.max(0.2, n)) / (rho * p.S * p.clmax * mf)),
      vmd: Math.sqrt((2 * W) / (rho * p.S)) * Math.pow(p.k / p.cd0, 0.25),
    };
  }

  recomputeMassProperties() {
    const oldCg = this.cg.clone();
    let m = 0;
    const cg = new Vector3();
    for (const p of Object.values(this.parts)) {
      if (!p.attached) continue;
      m += p.mass;
      cg.addScaledVector(p.center, p.mass);
    }
    cg.divideScalar(m);
    cg.z += this.cgShift;
    const I = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const p of Object.values(this.parts)) {
      if (!p.attached) continue;
      const { x: hx, y: hy, z: hz } = p.half;
      const k = p.mass / 3;
      const dx = p.center.x - cg.x, dy = p.center.y - cg.y, dz = p.center.z - cg.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      I[0] += k * (hy * hy + hz * hz) + p.mass * (d2 - dx * dx);
      I[4] += k * (hx * hx + hz * hz) + p.mass * (d2 - dy * dy);
      I[8] += k * (hx * hx + hy * hy) + p.mass * (d2 - dz * dz);
      I[1] -= p.mass * dx * dy; I[2] -= p.mass * dx * dz; I[5] -= p.mass * dy * dz;
    }
    I[3] = I[1]; I[6] = I[2]; I[7] = I[5];
    this.inertia.fromArray(I);
    this.invInertia.copy(this.inertia).invert();
    this.mass = m;
    if (this._initialised) this.pos.add(_a.subVectors(cg, oldCg).applyQuaternion(this.quat));
    this.cg.copy(cg);
    this._initialised = true;
  }

  // ---------------------------------------------------------------- aero evaluation helpers (FCS, trim, stability)

  /**
   * Aerodynamic force & torque in the BODY frame for given actuator positions, at the current
   * state (or with `calm` = no wind). Does not touch the integrator state.
   */
  aeroBody(act, outF, outT, calm = false, nominal = false) {
    const saved = [this.act.pitch, this.act.roll, this.act.yaw];
    this.act.pitch = act.pitch; this.act.roll = act.roll; this.act.yaw = act.yaw;
    this._force.set(0, 0, 0);
    this._torque.set(0, 0, 0);
    const c = this._calm;
    this._calm = calm || c;
    this._nominal = nominal;   // the undamaged design: what a flight computer was programmed with
    this.applyAerodynamics(true);
    this._nominal = false;
    this._calm = c;
    _qInv.copy(this.quat).invert();
    outF?.copy(this._force).applyQuaternion(_qInv);
    outT?.copy(this._torque).applyQuaternion(_qInv);
    this.act.pitch = saved[0]; this.act.roll = saved[1]; this.act.yaw = saved[2];
  }

  /** Evaluate in a canonical frame: wings level, flying -Z at speed V, AoA alpha, pitch rate q. */
  evalCanonical(alpha, V, q, act, trim = this.trim, agl = 1e4, thrust = 0) {
    const sQuat = this.quat.clone(), sVel = this.vel.clone(), sW = this.angVel.clone(), sTrim = this.trim, sAgl = this.telemetry.agl;
    this.quat.setFromAxisAngle(RIGHT, alpha);
    this.vel.set(0, 0, -V);
    this.angVel.set(q, 0, 0).applyQuaternion(this.quat);
    this.trim = trim;
    this.telemetry.agl = agl;               // far from the ground unless asked: ground effect is its own regime
    this._canon = true;                 // the airframe on its own: steady flow, no slipstream —
    const P = this.prop, w0 = P?.w, sw0 = P?.swirl;
    if (P && thrust > 0) {              // — unless a thrust is given: then the propeller blows on whatever sits behind it (actuator disc)
      P.w = 0.5 * (-V + Math.sqrt(V * V + 2 * thrust / (isa(this.pos.y).rho * P.A))); P.swirl = 0;
      this._canonWash = true;
    }
    if (this._elStatic && this.elastic.on) {
      // the wing in the shape this load bends and twists it into (what the first step of a flight settles to)
      this._record = true; this.aeroBody(act, _a, _b, true); this._record = false;
      this.elastic.settle();
    }
    this.aeroBody(act, _a, _b, true);
    this._canon = this._canonWash = false;
    if (P) { P.w = w0; P.swirl = sw0; }
    const F = _a.clone().applyQuaternion(this.quat);
    const out = { lift: F.y, drag: F.z, moment: _b.x };     // the air comes from −z: what pushes toward +z is drag
    this.quat.copy(sQuat); this.vel.copy(sVel); this.angVel.copy(sW); this.trim = sTrim; this.telemetry.agl = sAgl;
    return out;
  }

  /**
   * Elevator trim: find the stick offset where the pitching moment is zero AND lift equals
   * weight at speed V. Works for stable and unstable airframes (pure sign-based bisection).
   */
  /**
   * Trim: elevator setting and α where pitching moment = 0 and lift = weight.
   * Grid over trim × pre-stall α (moment roots by sign change, linearly interpolated), keep the
   * root whose lift is closest to W, then refine the trim by bisection on the lift error while
   * tracking the root nearest the previous α. Robust to unstable airframes (roots of either
   * slope) and to non-monotonic M(α) near the stall — the old nested bisection wasn't.
   */
  solveTrim(V) {
    const zero = { pitch: 0, roll: 0, yaw: 0 };
    const W = this.mass * PHYSICS.gravity;
    const wings = this.surfaces.filter((s) => s.isWing);
    const aMax = Math.min(0.4, Math.min(...wings.map((s) => s.stall - s.incidence)) * 0.95);
    const roots = (trim) => {
      const out = [];
      let aPrev = -0.12, mPrev = this.evalCanonical(aPrev, V, 0, zero, trim).moment;
      for (let a = -0.11; a <= aMax + 1e-9; a += 0.01) {
        const m = this.evalCanonical(a, V, 0, zero, trim).moment;
        if (m === 0 || Math.sign(m) !== Math.sign(mPrev)) out.push(aPrev + (a - aPrev) * mPrev / (mPrev - m));
        aPrev = a; mPrev = m;
      }
      return out;
    };
    const liftErr = (a, trim) => this.evalCanonical(a, V, 0, zero, trim).lift - W;
    let best = null;
    for (let tr = -1.5; tr <= 1.5001; tr += 0.1) {
      for (const a of roots(tr)) { const e = liftErr(a, tr); if (!best || Math.abs(e) < Math.abs(best.e)) best = { tr, a, e }; }
    }
    if (!best) { this.trimInfo = { trim: 0, alpha: 0, margin: 0 }; return 0; }
    // refine: walk to the neighbour whose lift error has the other sign, then bisect
    const near = (tr, a0) => { const r = roots(tr); return r.length ? r.reduce((x, y) => (Math.abs(y - a0) < Math.abs(x - a0) ? y : x)) : null; };
    for (const step of [0.1, -0.1]) {
      const tr2 = best.tr + step, a2 = near(tr2, best.a);
      if (a2 == null || Math.abs(tr2) > 1.5) continue;
      const e2 = liftErr(a2, tr2);
      if (Math.sign(e2) === Math.sign(best.e)) continue;
      let lo = { tr: best.tr, a: best.a, e: best.e }, hi = { tr: tr2, a: a2, e: e2 };
      for (let i = 0; i < 25; i++) {
        const tr = (lo.tr + hi.tr) / 2, a = near(tr, lo.a);
        if (a == null) break;
        const e = liftErr(a, tr);
        if (Math.sign(e) === Math.sign(lo.e)) lo = { tr, a, e }; else hi = { tr, a, e };
      }
      best = Math.abs(lo.e) < Math.abs(hi.e) ? lo : hi;
      break;
    }
    const m1 = this.evalCanonical(best.a + 0.01, V, 0, zero, best.tr), m0 = this.evalCanonical(best.a - 0.01, V, 0, zero, best.tr);
    this.trimInfo = { trim: best.tr, alpha: best.a, margin: -(m1.moment - m0.moment) / (m1.lift - m0.lift) };
    return best.tr;
  }

  /** Thrust of a healthy, spooled-up engine at a throttle setting (N). */
  thrustAt(thr, V, rho) {
    const e = this.engine;
    if (e.kind === 'prop') return this.propThrust(thr, V, rho);
    if (e.kind === 'human') return Math.min(e.staticThrust, e.eta * e.power * thr / Math.max(1, V));
    if (e.kind === 'jet') return this.jetThrust(Math.max(e.idle, thr), V, rho / RHO0).thrust;
    return 0;
  }

  /** A jet at spool fraction s: dry thrust up to 85 % (all of it on an engine without reheat), afterburner above; lapse with density, ram with speed. */
  jetThrust(s, V, sigma) {
    const e = this.engine, ab = !e.noAb && s > 0.85;
    const dry = (e.noAb ? s : Math.min(s, 0.85) / 0.85) * e.dryThrust;
    const reheat = ab ? (s - 0.85) / 0.15 * (e.abThrust - e.dryThrust) : 0;
    // ram: an afterburning fighter engine gains thrust with speed (ram recovery); a big-bypass
    // turbofan loses it (the fan's exit velocity is fixed, the intake velocity is not)
    return { thrust: (dry + reheat) * Math.pow(sigma, 0.7) * Math.max(0.3, 1 + Math.max(0, V) * (e.ram ?? 1 / 600)), ab };
  }

  /**
   * Steady flight at true airspeed V at the height the aircraft is at now (and `agl` above the surface, for
   * craft that fly in ground effect): where a pilot would have left the trim and the throttle.
   *   { trim, alpha, throttle, gamma, speed }
   *   gamma: 0 in level flight; the glide angle (negative) when there is not the power for it
   *   speed: V — except for a craft with nothing to trim with (a hang glider: the pilot's weight is the control),
   *          which flies hands-off at one angle of attack and so at one speed; then that speed
   * or null when it cannot carry its weight at that speed. For each angle of attack the trim that balances the
   * pitching moment is found; then the lowest angle of attack at which lift equals weight (past the stall, or past
   * the Mach buffet, there is a second one — nobody trims an aeroplane there). With elastic wings on, each
   * evaluation is of the wing in the shape its load gives it: a flexible wing washes out, and is trimmed as it flies.
   * For a reset, not for use in flight: it leaves the wing still.
   */
  levelState(V, agl = 1e4) {
    this.elastic.reset();                           // a still wing; each evaluation below finds the shape its load gives it
    this._elStatic = true;
    const out = this.levelSolve(V, agl);
    this._elStatic = false;
    return out;
  }

  levelSolve(V, agl) {
    const zero = { pitch: 0, roll: 0, yaw: 0 }, W = this.mass * PHYSICS.gravity, { rho } = isa(this.pos.y);
    const aMax = Math.min(0.4, Math.min(...this.surfaces.filter((x) => x.isWing).map((x) => x.stall - x.incidence)) * 0.95);
    let T = 0;                                     // the thrust it flies with: it blows on the tail and carries a little of the weight
    const ev = (a, tr) => this.evalCanonical(a, V, 0, zero, tr, agl, T);
    if (Math.abs(ev(0.05, 1).moment - ev(0.05, -1).moment) < 1e-6 * W) {
      // no trim: the angle of attack at which the moment vanishes (and restores), and the speed that carries the weight there
      let a0 = null, ap = -0.1, mp = ev(ap, 0).moment;
      for (let a = -0.09; a <= aMax + 1e-9 && a0 == null; a += 0.01) {
        const m = ev(a, 0).moment;
        if (mp > 0 && m <= 0) {
          let lo = ap, hi = a;
          for (let i = 0; i < 16; i++) { const c = (lo + hi) / 2; if (ev(c, 0).moment > 0) lo = c; else hi = c; }
          a0 = (lo + hi) / 2;
        }
        ap = a; mp = m;
      }
      const f = a0 == null ? null : ev(a0, 0);
      if (!f || f.lift <= 0 || this.engine.kind !== 'none') return null;
      const k = W / f.lift;                        // air loads go as V²
      return { trim: 0, alpha: a0, throttle: 0, gamma: -Math.asin(Math.min(0.5, f.drag * k / W)), speed: V * Math.sqrt(k) };
    }
    // the crossing nearest neutral: a tail or canard pushed far enough stalls, and the moment comes back
    const trimFor = (a) => {
      let br = null, tp = -1.5, mp = ev(a, tp).moment;
      for (let tr = -1.25; tr <= 1.5001; tr += 0.25) {
        const m = ev(a, tr).moment;
        if (Math.sign(m) !== Math.sign(mp) && (!br || Math.abs(tr - 0.125) < Math.abs(br.hi - 0.125))) br = { lo: tp, hi: tr, mlo: mp };
        tp = tr; mp = m;
      }
      if (!br) return null;
      let { lo, hi } = br;
      for (let i = 0; i < 12; i++) { const c = (lo + hi) / 2; if (Math.sign(ev(a, c).moment) === Math.sign(br.mlo)) lo = c; else hi = c; }
      return (lo + hi) / 2;
    };
    const at = (a) => { const tr = trimFor(a); return tr == null ? null : { a, tr, e: ev(a, tr).lift + T * Math.sin(a) - W }; };
    const most = this.thrustAt(1, V, rho);
    let sol = null, need = 0, from = -0.1;
    for (let pass = 0; pass < 3; pass++) {
      let prev = null;
      sol = null;
      for (let a = from; a <= aMax + 0.02 && !sol; a += 0.02) {
        const cur = at(Math.min(a, aMax));
        if (cur && prev && prev.e < 0 && cur.e >= 0) {
          let lo = prev, hi = cur;
          for (let i = 0; i < 11; i++) { const m = at((lo.a + hi.a) / 2); if (!m) break; if (m.e < 0) lo = m; else hi = m; }
          sol = Math.abs(lo.e) < Math.abs(hi.e) ? lo : hi;
        }
        prev = cur;
      }
      if (!sol || Math.abs(sol.e) > 0.03 * W) return null;
      need = ev(sol.a, sol.tr).drag / Math.cos(sol.a);
      const next = Math.min(need, most);
      if (Math.abs(next - T) < 0.002 * W) break;   // settled (a jet: nothing in its wake, one pass)
      T = next;
      from = Math.max(-0.1, sol.a - 0.05);          // the next pass moves it a little
    }
    if (most <= need) return { trim: sol.tr, alpha: sol.a, throttle: this.engine.kind === 'none' ? 0 : 1, gamma: -Math.asin(Math.min(0.5, (need - most) / W)), speed: V };
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (this.thrustAt(m, V, rho) < need) lo = m; else hi = m; }
    return { trim: sol.tr, alpha: sol.a, throttle: (lo + hi) / 2, gamma: 0, speed: V };
  }

  // ---------------------------------------------------------------- lifecycle

  /**
   * @param throttle leave it out for a start in the air and the aircraft begins in steady flight: trimmed for this
   *                 speed at this height, with the power that holds it level — or, without the power, in its glide
   *                 (levelState). Give one and it starts with the designer's trim.
   */
  reset(origin, heading, speed, throttle) {
    for (const p of Object.values(this.parts)) { p.attached = true; p.health = p.maxHealth; }
    this._initialised = false;
    this.cg.set(0, 0, 0);
    this.recomputeMassProperties();
    this.quat.setFromAxisAngle(UP, heading);
    this.pos.copy(origin);                                   // levelState needs the height
    const airborne = speed > this.type.trimSpeed * 0.6 && this.trimInfo;
    // height of the CG above the surface, as the ground effect sees it: a craft that starts low is trimmed for flying low
    const agl = origin.y + this.cg.y - Math.max(this.world.groundHeight(origin.x, origin.z), this.world.waterHeight(origin.x, origin.z));
    let level = throttle === undefined && airborne ? this.levelState(speed, agl) : null;
    if (throttle === undefined && airborne && !level) {
      // too thin up here for that speed (a type switched in at height): the dynamic pressure of its own start, short of its Mach limit
      const st = this.type.start, air = isa(origin.y);
      const v = Math.min(st.speed * Math.sqrt(isa(st.agl ?? 0).rho / air.rho), 0.9 * (this.type.mmo ?? 0.75) * air.a);
      if (v > speed) level = this.levelState(v, agl);
    }
    if (level) speed = level.speed;
    this.trim = level ? level.trim : this.trim0 ?? this.trim;
    throttle ??= level ? level.throttle : (airborne ? this.type.start?.throttle : null) ?? (this.engine.kind === 'jet' ? 0.7 : 0.75);
    const gamma = level ? level.gamma : 0;
    // airborne starts begin in trim: nose up by the trim α from the flight path,
    // so a hands-off aeroplane isn't kicked by a lift deficit in its first second
    if (airborne) this.quat.multiply(_qs.setFromAxisAngle(RIGHT, clamp(level ? level.alpha : this.trimInfo.alpha, -0.1, 0.25) + gamma));
    this.pos.copy(this.cg).applyQuaternion(this.quat).add(origin);
    this.vel.copy(FWD).applyQuaternion(_qs.setFromAxisAngle(UP, heading)).multiplyScalar(speed * Math.cos(gamma));
    this.vel.y = speed * Math.sin(gamma);
    // that speed is through the air: an aeroplane trimmed in a moving air mass moves with it (a gust is another matter: it comes later)
    if (level && this.world.windAt) { this.world.windAt(this.pos.x, this.pos.y, this.pos.z, _wind); this.vel.add(_wind); }
    this.angVel.set(0, 0, 0);
    for (const k of AXES) { this.controls[k] = 0; this.cmd[k] = 0; this.act[k] = 0; }
    this.tab = 0;
    this.controls.throttle = throttle;
    this.fuel = 100;
    this.spool = throttle;
    this.rpm = this.engine.kind === 'prop' ? this.engine.maxRpm * throttle : 0;
    this.state = 'flying';
    this.fcs.reset();
    this.structure.reset();
    this.elastic.reset();
    this.chute.state = 'stowed'; this.chute.inflate = 0; this.chute.load = 0;
    for (const s of this.surfaces) { s.sep = 0; s.aPrev = -1; s.gust.set(0, 0, 0); }
    if (this.prop) { this.prop.w = 0; this.prop.swirl = 0; this.prop.Q = 0; }
    for (const pr of this.probes) { pr.contact = false; pr.wet = false; pr.compression = 0; }
    this.updateTelemetry();
  }

  getOrigin(out) { return out.copy(this.cg).negate().applyQuaternion(this.quat).add(this.pos); }
  toWorld(bodyPoint, out) { return out.subVectors(bodyPoint, this.cg).applyQuaternion(this.quat).add(this.pos); }
  pointVelocity(worldPoint, out) {
    _r.subVectors(worldPoint, this.pos);
    return out.crossVectors(this.angVel, _r).add(this.vel);
  }

  get engineAlive() { return this.engine.kind !== 'none' && !!this.parts.engine?.attached && this.parts.engine.health > 0; }
  get engineRunning() { return this.engineAlive && this.fuel > 0; }

  // ---------------------------------------------------------------- damage

  damage(partName, amount, at) {
    const p = this.parts[partName];
    if (!p || !p.attached || this.state === 'crashed') return;
    p.health -= amount;
    if (p.health <= 0) {
      if (partName === 'fuselage') this.crash(at, 'structural failure');
      else this.detach(partName);
    }
  }

  detach(partName) {
    const p = this.parts[partName];
    if (!p?.attached) return;
    if (partName === 'fuselage') { this.crash(this.pos, 'fuselage destroyed'); return; }
    const worldCenter = this.toWorld(p.center, new Vector3());
    const v = this.pointVelocity(worldCenter, new Vector3());
    p.attached = false;
    this.recomputeMassProperties();
    this.events.partLost?.(partName, worldCenter, v, this.angVel.clone());
    const lost = this.partNames.filter((n) => !this.parts[n].attached).length;
    if (lost >= 4) this.crash(worldCenter, 'airframe breakup');
  }

  /** Become a copy of another aircraft of the same type at this instant (ghost aircraft, test bench). */
  copyStateFrom(o) {
    if (this.cgShift !== o.cgShift) this.setCgShift(o.cgShift);
    for (const p of Object.values(this.parts)) { p.attached = true; p.health = p.maxHealth; }
    this.pos.copy(o.pos); this.vel.copy(o.vel); this.quat.copy(o.quat); this.angVel.copy(o.angVel);
    for (const k of AXES) { this.controls[k] = o.controls[k]; this.cmd[k] = o.cmd[k]; this.act[k] = o.act[k]; }
    this.controls.throttle = o.controls.throttle;
    this.fuel = o.fuel; this.rpm = o.rpm; this.spool = o.spool; this.trim = o.trim; this.tab = o.tab;
    this.surfaces.forEach((s, i) => { s.sep = o.surfaces[i].sep; s.aPrev = o.surfaces[i].aPrev; });
    if (this.prop && o.prop) { this.prop.w = o.prop.w; this.prop.swirl = o.prop.swirl; this.prop.Q = o.prop.Q; }
    this.state = 'flying';
    this.fcs.reset();
    this.structure.reset();
    this.elastic.reset();
    this.chute.state = 'stowed'; this.chute.inflate = 0; this.chute.load = 0;
    this.updateTelemetry();
  }

  crash(at, reason = 'impact') {
    if (this.state === 'crashed') return;
    this.state = 'crashed';
    this.crashReason = reason;
    const overWater = this.world.waterHeight(this.pos.x, this.pos.z) > this.world.groundHeight(this.pos.x, this.pos.z) && this.world.iceFactor < 0.7;
    // velIn: what it had when it last flew free, if that was a moment ago (what the ground was hit with); vel: what is left of it now
    const velIn = this._velIn && this._velInAge < 0.3 ? this._velIn.clone() : this.vel.clone();
    this.events.crash?.({ at: at ? at.clone() : this.pos.clone(), vel: this.vel.clone(), velIn, angVel: this.angVel.clone(), overWater });
  }

  // ---------------------------------------------------------------- simulation

  step(dt) {
    if (this.state === 'crashed') return;
    if (this.world.windAt) this.world.windAt(this.pos.x, this.pos.y, this.pos.z, _wind); else _wind.set(0, 0, 0);
    this.sampleGusts();
    this.updatePilotInput(dt);
    this.fcs.update(dt);                       // writes this.cmd
    const h = dt / PHYSICS.substeps;
    const rate = (this.type.actuatorRate ?? 4) * this.fcs.design.plant.rate;  // full travel per second (normalized)
    this._h = h;
    const lim = this.authority();
    // what the pilot holds for seconds on end gets trimmed out (the elevator tab follows, slowly):
    // the force limit is on how far the stick can be moved away from that
    this.tab += (this.act.pitch - this.tab) * Math.min(1, dt / 2.5);
    for (let s = 0; s < PHYSICS.substeps; s++) {
      for (const k of AXES) {
        const c0 = k === 'pitch' ? this.tab : 0;
        this.act[k] = approach(this.act[k], lim < 1 ? clamp(this.cmd[k], c0 - lim, c0 + lim) : this.cmd[k], rate, h);
      }
      this._force.set(0, -PHYSICS.gravity * this.mass, 0);
      this._torque.set(0, 0, 0);
      this.applyAerodynamics();
      this.elastic.step(h);
      this.applyWeightShift();
      this.applyEngine(h);
      this.applyChute(h);
      this.applyContacts(s === 0);
      if (this.state === 'crashed') return;
      this.integrate(h);
    }
    this.checkTrees();
    this.structure.update(dt);
    this.time += dt;
    this.updateTelemetry();
  }

  /**
   * Hang glider: no control surfaces. The pilot hangs from the keel and shifts their body;
   * the system CG moves by d = Δ·m_pilot/m, so the aero force acting at the AC gets a new
   * moment arm about the CG: extra torque −d × F_aero.  Bar out (pitch up) = body back.
   */
  applyWeightShift() {
    const ws = this.type.weightShift;
    if (!ws) return;
    const k = ws.pilotMass / this.mass;
    _e.set(this.controls.roll * ws.roll * k, 0, this.controls.pitch * ws.pitch * k).applyQuaternion(this.quat);
    _c.copy(this._force).y += PHYSICS.gravity * this.mass;    // aero only (gravity was pre-loaded)
    this._torque.sub(_d.crossVectors(_e, _c));
  }

  /**
   * Raw input → stick position (the first stage of the control chain: fcs.design.shape).
   * A keyboard is binary, so it is ramped into a stick position; an analogue stick already is one
   * and is followed closely. Dead band and expo reshape the travel around the centre.
   */
  updatePilotInput(dt) {
    const inp = this.input, c = this.controls, sh = this.fcs.design.shape;
    for (const k of AXES) {
      let target = inp[k];
      const a = Math.abs(target);
      if (sh.deadband > 0) target = a <= sh.deadband ? 0 : (Math.sign(target) * (a - sh.deadband)) / (1 - sh.deadband);
      if (sh.expo > 0) target = (1 - sh.expo) * target + sh.expo * target * target * target;
      if (inp.instant) { c[k] = target; continue; }
      c[k] = approach(c[k], target, inp.analog ? 14 : (Math.abs(target) > Math.abs(c[k]) ? 4 : 6) * sh.smooth, dt);
    }
    c.throttle = inp.throttleSet != null ? approach(c.throttle, inp.throttleSet, 1.6, dt) : clamp(c.throttle + inp.throttleDelta * 0.6 * dt, 0, 1);
  }

  /**
   * Which surfaces sit in the propeller's slipstream, and how much of each: the overlap of the
   * part's box with the stream tube along the surface's span. washK is how far the slipstream has
   * developed there (w at the disc → 2w far behind: 1 + d/√(d² + R²)).
   */
  configurePropeller() {
    const e = this.engine;
    this.prop = null;
    for (const s of this.surfaces) s.wash = 0;
    if (e.kind !== 'prop' || !e.propD || !this.parts.engine) return;
    const ep = this.parts.engine, R = e.propD / 2;
    const at = new Vector3(ep.center.x, ep.center.y, ep.center.z - ep.half.z);
    // dir: +1 turns clockwise seen from the seat, 0 = a counter-rotating pair. fx scales the torque-born
    // effects: the toy types have about three times a real light aircraft's power, and get a real one's share.
    this.prop = { pos: at, R, A: Math.PI * R * R * (e.props ?? 1), dir: (e.propDir ?? 1) * (e.propFx ?? 1), washFx: Math.sqrt(e.propFx ?? 1), w: 0, Q: 0, swirl: 0 };   // (slipstream speed goes as √thrust)
    if (e.pusher) return;                                                   // nothing of the airframe behind the discs
    for (const s of this.surfaces) {
      const p = this.parts[s.part], d = s.pos0.z - at.z;
      if (d < 0.2) continue;                                                // level with the disc or ahead of it
      const vertical = Math.abs(s.normal.x) > 0.7;
      const c = vertical ? p.center.y - at.y : p.center.x - at.x, hw = vertical ? p.half.y : p.half.x;
      const off = vertical ? p.center.x - at.x : p.center.y - at.y;         // the surface's plane, off the axis
      const r = Math.sqrt(Math.max(0, R * R - off * off)) * 0.9;            // the tube contracts a little
      const lo = Math.max(c - hw, -r), hi = Math.min(c + hw, r);
      if (hi <= lo) continue;
      s.wash = (hi - lo) / (2 * hw);
      s.washK = 1 + d / Math.hypot(d, R);
      // the spiralling slipstream meets the fin from one side (clockwise from the seat: the top of the
      // stream goes right). Horizontal surfaces are left out: what a wing takes back from the swirl is
      // bounded by the swirl itself, and a strip model has no way to respect that bound.
      if (vertical) { const my = (lo + hi) / 2, m = Math.hypot(off, my) || 1; s.washX = my / m; s.washY = -off / m; } else { s.washX = 0; s.washY = 0; }
    }
  }

  /**
   * Propeller thrust at a throttle setting, airspeed and air density.
   * With a rated shaft power (engine.power) the propeller is an actuator disc: 85 % of the power
   * reaches the air, 0.85·P = T·(V + w) with w the induced velocity for that thrust — so thrust
   * falls roughly as 1/V at speed and is finite standing still. Power itself falls with altitude
   * faster than the air thins (unsupercharged piston engine, Gagg & Farrar: 1.132σ − 0.132).
   * Types without a rated power keep the older straight-line thrust lapse.
   */
  propThrust(thr, V, rho) {
    const e = this.engine, sigma = rho / RHO0;
    V = Math.max(0, V);
    if (!e.power || !this.prop) return thr * e.maxThrust * sigma * Math.max(0, 1 - V / e.vZeroThrust);
    const P = 0.85 * thr * e.power * Math.max(0, 1.132 * sigma - 0.132), k = 2 / (rho * this.prop.A);
    if (P <= 0) return 0;
    let T = P ** (2 / 3) / k ** (1 / 3);                                   // static: T^(3/2)·√(k/4)… start there
    for (let i = 0; i < 8; i++) T = P / (V + 0.5 * (-V + Math.sqrt(V * V + k * T)));
    return T;
  }

  /**
   * Rigging. A propeller aeroplane is built crooked on purpose — fin offset, a little aileron tab —
   * so that it flies straight at cruise power and cruise speed. Those are fixed surfaces: their
   * moments go with dynamic pressure, the propeller's with power. So it pulls left at full power
   * and low speed (take-off, climb) and right in a fast glide with the engine at idle.
   */
  rigPropeller() {
    const P = this.prop;
    this.rig = null;
    if (!P || !P.dir) return;
    const e = this.engine, V = this.type.trimSpeed, thr = 0.65, alpha = clamp(this.trimInfo?.alpha ?? 0, -0.1, 0.25);
    const T = this.propThrust(thr, V, RHO0), Om = (e.idleRpm + thr * (e.maxRpm - e.idleRpm)) * Math.PI / 30;
    const w = 0.5 * (-V + Math.sqrt(V * V + 2 * T / (RHO0 * P.A))), Q = T * (V + w) / 0.85 / Om;
    const pFactor = P.dir * T * clamp(3 * V * Math.sin(alpha) / Om, -0.5 * P.R, 0.5 * P.R);
    // the swirl on the fin: the same airframe with and without the slipstream
    const sQuat = this.quat.clone(), sVel = this.vel.clone(), sW = this.angVel.clone(), sAgl = this.telemetry.agl, zero = { pitch: 0, roll: 0, yaw: 0 };
    this.quat.setFromAxisAngle(RIGHT, alpha); this.vel.set(0, 0, -V); this.angVel.set(0, 0, 0); this.telemetry.agl = 1e4;
    P.w = w; P.swirl = P.dir * 0.5 * Q / (RHO0 * (V + w + 0.5) * (2 / 3) * Math.PI * P.R ** 3);
    this.aeroBody(zero, null, _a, true);
    P.w = 0; P.swirl = 0;
    this.aeroBody(zero, null, _b, true);
    this.quat.copy(sQuat); this.vel.copy(sVel); this.angVel.copy(sW); this.telemetry.agl = sAgl;
    this.rig = { roll: P.dir * Q, yaw: pFactor + (_a.y - _b.y), q: 0.5 * RHO0 * V * V };
  }

  /**
   * Turbulence: the gust at the CG joins the wind; each surface keeps how its own gust differs,
   * so a gust that is stronger under one wing rolls the aeroplane and one that reaches the tail
   * late pitches it — no extra derivatives needed.
   */
  sampleGusts() {
    this._gusts = false;
    if (!this.gusty || !this.world.gustField) { this.telemetry.gust = 0; return; }
    this.telemetry.gust = this.world.gustField();          // (set up for the point windAt() was just asked about)
    if (!(this.telemetry.gust > 0.02)) return;
    this.world.gustAt(this.pos.x, this.pos.y, this.pos.z, _gv);
    _wind.add(_gv);
    for (const s of this.surfaces) {
      _n.subVectors(s.pos0, this.cg).applyQuaternion(this.quat).add(this.pos);
      this.world.gustAt(_n.x, _n.y, _n.z, s.gust);
      s.gust.sub(_gv);
    }
    this._gusts = true;
  }

  /**
   * Hinge moments. On an aircraft with cables and no boost (type.manual) the pilot's arms set
   * the limit: the force for a given deflection grows with dynamic pressure, so beyond the speed
   * where full travel takes all their strength the available deflection falls as 1/q. Trim is a
   * tab, not muscle: the limit is on the stick's travel away from the trimmed position.
   */
  authority() {
    const m = this.type.manual;
    if (!m) return (this.telemetry.authority = 1);
    const q = 0.5 * this.telemetry.rho * this.telemetry.airspeed ** 2;
    return (this.telemetry.authority = Math.min(1, (0.5 * RHO0 * m.vFull * m.vFull) / Math.max(q, 1e-6)));
  }

  /** Control deflection of a surface: actuator positions mixed per axis (+ pitch trim). */
  deflection(s) {
    let d = 0;
    for (const axis of AXES) {
      const k = s.mix[axis];
      if (k) d += k * (this.act[axis] + (axis === 'pitch' ? this.trim : 0));
    }
    return d;
  }

  /**
   * Strip aerodynamics. Per surface: local airflow (v + ω×r − wind), AoA incl. downwash and
   * control deflection, compressible lift slope (Prandtl–Glauert), profile + induced + wave
   * + separated drag, and the aerodynamic centre sliding aft through the transonic range.
   */
  applyAerodynamics(evalOnly = false) {
    const { rho, a: sound } = isa(this.pos.y);
    _qInv.copy(this.quat).invert();
    const agl = this.telemetry.agl;
    const wind = this._calm ? ZERO : _wind;
    const airspeed = _f.copy(this.vel).sub(wind).length();
    const M = airspeed / sound;
    const pg = 1 / Math.sqrt(1 - Math.min(M, 0.92) ** 2);                 // Prandtl–Glauert
    const mcr = this.type.mcrit ?? 0.72;
    const wave = M > mcr ? Math.min(0.06, 20 * (M - mcr) ** 4) : 0;        // Lock's 4th-power drag rise
    const acShift = smooth(mcr, 1.15, M);                                 // AC: 25 % -> 50 % chord
    let wingCl = 0, wingArea = 0, downwash = 0;
    const steady = this._canon || this._nominal || !this.unsteady;       // the static lift curve
    const gusts = this._gusts && !this._calm && !this._nominal;
    const wash = this.prop && (!this._canon || this._canonWash) && this.prop.w > 0.05 ? this.prop : null;

    for (const s of this.surfaces) {
      s.force.set(0, 0, 0);
      if (!this.parts[s.part].attached && !this._nominal) continue;
      const loss = this._nominal ? 0 : s.loss;          // battle/structural damage: part of the surface gone
      if (s.downwash && wingArea > 0) downwash = (2 * (wingCl / wingArea)) / (Math.PI * this.perf.ar) * 0.9;
      // local flow first (at the quarter chord), then decide where the force acts
      _d.copy(s.pos0);
      if (loss) _d.x *= 1 - 0.5 * loss;                 // the remaining stub lifts closer to the root
      _r.subVectors(_d, this.cg).applyQuaternion(this.quat);
      _vp.crossVectors(this.angVel, _r).add(this.vel).sub(wind);
      if (gusts) _vp.sub(s.gust);                       // the gust here differs from the one at the CG
      const vb = _a.copy(_vp).applyQuaternion(_qInv);
      if (wash && s.wash > 0 && vb.z < 0) {
        // propeller slipstream over part of this surface: faster (the same dynamic pressure as the
        // blown and unblown strips together) and turning with the propeller
        const du = wash.w * s.washK * wash.washFx;
        vb.z = -Math.sqrt((1 - s.wash) * vb.z * vb.z + s.wash * (du - vb.z) ** 2);
        vb.x -= s.wash * wash.swirl * s.washX;
        vb.y -= s.wash * wash.swirl * s.washY;
      }
      vb.addScaledVector(s.span, -vb.dot(s.span));
      const ua = vb.dot(FWD), ub = vb.dot(s.normal);
      const v2 = ua * ua + ub * ub;
      if (v2 < 0.25) continue;
      const v = Math.sqrt(v2);
      const dEl = this._nominal ? 0 : this.elastic.dAlpha(s, v);       // wing bending/torsion (aeroelastic)
      const alpha = Math.atan2(-ub, ua) + s.incidence + (this._nominal ? 0 : s.twist) + dEl + this.deflection(s) - (s.downwash ? downwash : 0);
      // shock-induced separation: on machStall types the stall angle falls with Mach (and the
      // Prandtl–Glauert slope boost doesn't raise C_Lmax) — the other wall of the coffin corner
      const st = this.type.machStall ? s.stall / pg * (1 - 0.3 * smooth(0.45, 0.75, M)) : s.stall;
      // Centre of pressure: 25 % chord attached; slides to 50 % with compressibility and with
      // separation (a flat plate at 90° pushes at its mid-chord). In reversed flow the
      // trailing edge leads, so the CP heads for 75 % chord as the flow re-attaches near 180°.
      let shift;
      if (ua >= 0) shift = 0.25 * s.chordEff * Math.max(acShift, smooth(st, st + 0.5, Math.abs(alpha)));
      else shift = 0.25 * s.chordEff * (2 - smooth(st, st + 0.5, Math.PI - Math.abs(Math.atan2(-ub, ua))));
      if (shift !== 0) {
        _d.z += shift;
        _r.subVectors(_d, this.cg).applyQuaternion(this.quat);
      }
      // ground effect: lift up a little, induced drag down a lot. WIG craft use McCormick's
      // φ = (16h/b)² / (1 + (16h/b)²) on the induced drag, scaled by the real span.
      let ge = 1, geDrag = 1;
      if (s.isWing) {
        const x = ((this.type.wig?.k ?? 16) * Math.max(0.3, agl) / this.perf.span) ** 2;
        geDrag = x / (1 + x);
        ge = this.type.wig ? 1 + 0.35 * Math.exp(-agl / (0.35 * this.type.wig.chord)) : 1 + 0.1 * Math.exp(-agl / (0.25 * this.perf.span));
      }
      // with elastic wings the airframe gets the SAME (Wagner-lagged) elastic lift the wing
      // structure carries — not a quasi-steady copy of it, which would push the fuselage before
      // the wing feels it and pump energy into the bending mode (body-freedom flutter, from nowhere)
      const elDcl = dEl !== 0 && s.el ? s.el.dCl : null;
      // Dynamic stall (Goman–Khrabrov): the separation follows its static value x₀(α − τ₂α̇) with a lag
      // τ₁, both a few chord-passage times. Model evaluations (evalOnly) see the state, frozen.
      let sep = separation(alpha, st);
      if (!steady) {
        if (!evalOnly) {
          const tau = s.chordEff / Math.max(v, 4), a = Math.abs(alpha);
          const lead = s.aPrev < 0 ? 0 : clamp(4.5 * tau * (a - s.aPrev) / this._h, -0.2, 0.2);
          s.aPrev = a;
          s.sep += (smooth(st, st + 0.12, a - lead) - s.sep) * Math.min(1, this._h / (3 * tau));
        }
        sep = s.sep;
      }
      const cl = steady
        ? (elDcl !== null ? liftCoefficient(alpha - dEl, s.cla * pg, st) * ge + elDcl : liftCoefficient(alpha, s.cla * pg, st) * ge)
        : (elDcl !== null ? liftUnsteady(alpha - dEl, s.cla * pg, st, sep) * ge + elDcl : liftUnsteady(alpha, s.cla * pg, st, sep) * ge);
      if (!evalOnly) { s.alpha = alpha; s.stalled = Math.abs(alpha) > st; s.cl = cl; }
      if (s.isWing) { wingCl += cl * s.area; wingArea += s.area; }
      const sa = Math.sin(alpha);
      const cd = s.cd0 + wave + 0.08 * alpha * alpha + (cl * cl) / (Math.PI * (s.oswald ?? 0.8) * s.aspect * ge) * geDrag + 1.15 * sa * sa * sep;
      const q = 0.5 * rho * v2 * s.area * (1 - loss);
      if ((!evalOnly || this._record) && s.el && this.elastic.on) {
        const cls = (liftCoefficient(alpha + 0.01, s.cla * pg, st) - liftCoefficient(alpha - 0.01, s.cla * pg, st)) * 50 * ge;
        // transonic: the real lift slope peaks and falls; P-G (capped at M 0.92) would overstate it here
        this.elastic.record(s, q, cls * Math.min(1, 1.3 / pg), v, alpha - dEl, s.cla * pg, st, ge * Math.min(1, 1.3 / pg), this.deflection(s), acShift);
      }
      _b.copy(FWD).multiplyScalar(-ub).addScaledVector(s.normal, ua).multiplyScalar(cl * q / v);
      _c.copy(FWD).multiplyScalar(ua).addScaledVector(s.normal, ub).multiplyScalar(-cd * q / v);
      const F = _c.add(_b).applyQuaternion(this.quat);
      if (!evalOnly) s.force.copy(F);
      this._force.add(F);
      this._torque.add(_d.crossVectors(_r, F));
    }
    if (!evalOnly) this.telemetry.downwash = downwash;
    // Fuselage: axial drag at the CG; crossflow drag (side + vertical) at the body's planform
    // centroid, using the local flow there — at high α this is what decides whether the
    // nose comes down or the aeroplane tumbles, and it damps pitch/yaw rotation.
    const bd = this.bodyDrag, waveBody = 1 + wave * 25;
    _d.copy(this.cg); if (bd.cp) _d.z = bd.cp;
    _r.subVectors(_d, this.cg).applyQuaternion(this.quat);
    _vp.crossVectors(this.angVel, _r).add(this.vel).sub(wind);
    const vb = _a.copy(_vp).applyQuaternion(_qInv);
    _b.set(-0.5 * rho * bd.side * Math.abs(vb.x) * vb.x, -0.5 * rho * bd.vertical * Math.abs(vb.y) * vb.y, 0).applyQuaternion(this.quat);
    this._force.add(_b);
    this._torque.add(_c.crossVectors(_r, _b));
    const vz = _a.copy(this.vel).sub(wind).applyQuaternion(_qInv).z;
    _b.set(0, 0, -0.5 * rho * bd.forward * waveBody * Math.abs(vz) * vz).applyQuaternion(this.quat);
    this._force.add(_b);
    this._torque.addScaledVector(this.angVel, -0.045 * this.mass);
    // Thrust vectoring: nozzle deflection δ = act·tvc puts a side force T·δ at the nozzle.
    // Computed here (not in applyEngine) so the flight computer's B matrix includes it.
    const tv = this.type.tvc;
    if (tv && this.telemetry.thrust > 0) {
      const T = this.telemetry.thrust;
      _b.set(-T * tv.yaw * this.act.yaw, T * tv.pitch * this.act.pitch * -1, 0);   // side, normal (body)
      _d.set(0, 0, tv.arm).sub(_e.set(0, 0, this.cg.z)).applyQuaternion(this.quat);
      _b.applyQuaternion(this.quat);
      this._force.add(_b);
      this._torque.add(_c.crossVectors(_d, _b));
    }
    if (!evalOnly) {
      this.telemetry.mach = M;
      this.telemetry.rho = rho;
      this._aeroForce.copy(this._force).y += PHYSICS.gravity * this.mass;   // aero only (gravity was pre-loaded)
    }
  }

  applyEngine(h) {
    const e = this.engine;
    const fwd = _a.copy(FWD).applyQuaternion(this.quat);
    const vFwd = _b.copy(this.vel).sub(_wind).dot(fwd);
    const health = this.parts.engine ? clamp(this.parts.engine.health / this.parts.engine.maxHealth, 0.15, 1) : 0;
    const thr = this.controls.throttle;
    const sigma = this.telemetry.rho / RHO0;
    let thrust = 0;
    this.telemetry.afterburner = false;
    if (e.kind === 'prop') {
      let targetRpm = this.parts.engine?.attached ? Math.max(0, vFwd) * 16 : 0;
      if (this.engineRunning) {
        const sputter = health < 0.5 && Math.sin(this.time * 23) * Math.sin(this.time * 7.3) > 0.6 ? 0.2 : 1;
        thrust = this.propThrust(thr, vFwd, this.telemetry.rho) * health * sputter;
        targetRpm = Math.max(targetRpm, e.idleRpm + thr * (e.maxRpm - e.idleRpm) * health * sputter);
        this.fuel = Math.max(0, this.fuel - (e.burnIdle + thr * (e.burnFull - e.burnIdle)) * h);
      }
      this.rpm += (targetRpm - this.rpm) * Math.min(1, h * 2.5);
    } else if (e.kind === 'human') {
      // a person on pedals: ~300 W sustained. Thrust = ηP/V (capped at static thrust).
      // "fuel" is stamina: drains with effort, comes back when you coast.
      const effort = this.fuel > 0 ? thr : 0;
      thrust = Math.min(e.staticThrust, e.eta * e.power * effort / Math.max(1, vFwd));
      this.fuel = clamp(this.fuel - effort * 100 / e.endurance * h + (effort < 0.35 ? (0.35 - effort) * 12 * h : 0), 0, 100);
      this.rpm = effort * 90;
    } else if (e.kind === 'jet') {
      const target = this.engineRunning ? Math.max(e.idle, thr) : 0;
      this.spool += (target - this.spool) * Math.min(1, h / e.spool * (target > this.spool ? 1 : 1.8));
      if (this.engineRunning) {
        const j = this.jetThrust(this.spool, vFwd, sigma), ab = j.ab;
        thrust = j.thrust * health;
        this.telemetry.afterburner = ab;
        this.fuel = Math.max(0, this.fuel - (e.burnIdle + thr * (e.burnFull - e.burnIdle) + (ab ? e.burnAb : 0)) * h);
      }
      this.rpm = this.spool * 100;
    }
    this.telemetry.thrust = thrust;
    this._force.addScaledVector(fwd, thrust);
    const P = this.prop;
    if (P) {
      // Actuator disc: T = 2ρA(V + w)w gives the induced velocity w at the disc (2w far behind it).
      // The shaft torque is power / Ω, and the airframe gets the reaction; the same torque leaves
      // in the slipstream as swirl (Q = ∫ρ(V + w)·v_θ·r dA with v_θ uniform).
      const V = Math.max(0, vFwd), rho = this.telemetry.rho, Om = Math.max(12, this.rpm * Math.PI / 30);
      P.w = thrust > 0 ? 0.5 * (-V + Math.sqrt(V * V + 2 * thrust / (rho * P.A))) : 0;
      P.Q = thrust * (V + P.w) / 0.85 / Om;
      P.swirl = P.dir * 0.5 * P.Q / (rho * (V + P.w + 0.5) * (2 / 3) * Math.PI * P.R ** 3);     // 0.5: the fuselage straightens half of it
      this.telemetry.propwash = 2 * P.w * P.washFx;
      this.telemetry.torque = P.dir * P.Q;
      if (P.dir && thrust > 0) {
        this._torque.addScaledVector(fwd, -P.dir * P.Q);            // clockwise from the seat: the airframe rolls left
        // P-factor: with the disc at an angle to the airflow the down-going blade meets the air
        // faster and at a higher angle, so the thrust moves off-centre by about 3·V⊥/Ω
        // (the blade-speed asymmetry alone gives V⊥/Ω; the blade-angle change the rest)
        const vb = _c.copy(this.vel).sub(_wind).applyQuaternion(_qInv.copy(this.quat).invert());
        const k = 3 / Om, lim = 0.5 * P.R;
        _d.set(-P.dir * thrust * clamp(vb.x * k, -lim, lim), P.dir * thrust * clamp(-vb.y * k, -lim, lim), 0).applyQuaternion(this.quat);
        this._torque.add(_d);
      }
      if (this.rig) {
        const kq = Math.min(3, 0.5 * rho * this.telemetry.airspeed ** 2 / this.rig.q);     // fixed tabs: moments go with q
        this._torque.addScaledVector(fwd, this.rig.roll * kq);
        this._torque.add(_d.set(0, -this.rig.yaw * kq, 0).applyQuaternion(this.quat));
      }
    }
    if (e.rotary && this.engineAlive) {
      // A rotary engine spins its whole 140 kg crankcase with the prop: angular momentum h along
      // the nose. Euler: I·ω̇ + ω×(Iω + h) = τ  →  extra torque −ω×h (gyroscopic precession):
      // yaw right → nose drops, yaw left → nose rises. (The reaction torque comes with the propeller.)
      const Om = this.rpm * Math.PI / 30;
      _e.copy(FWD).applyQuaternion(this.quat).multiplyScalar(e.rotary * Om);
      this._torque.sub(_c.crossVectors(this.angVel, _e));
    }
  }

  /**
   * Contacts per probe kind:
   *  gear/tail/nose  spring-damper wheels, directional friction, steering, brakes
   *  float           buoyant hull: buoyancy, hump-then-planing drag, keel side force
   *  skid            scrapes and takes damage, never instantly fatal
   *  hard            stiff penalty spring; impact speed decides scrape / damage / crash
   */
  applyContacts(detectImpacts) {
    const w = this.world;
    const ice = w.iceFactor > 0.7;
    let gearLoad = 0, anyContact = false, wet = false;
    const fwdW = _f.copy(FWD).applyQuaternion(this.quat);
    const g = PHYSICS.gravity, rhoW = PHYSICS.rhoWater;

    for (const pr of this.probes) {
      if (!this.parts[pr.part].attached) { pr.contact = false; continue; }
      const p = this.toWorld(pr.pos, _a);
      const ground = w.groundHeight(p.x, p.z);
      const water = w.waterHeight(p.x, p.z);
      const solidWater = ice && water > ground;
      const surface = solidWater ? Math.max(ground, water) : ground;
      const pen = surface - p.y;
      const vp = this.pointVelocity(p, _vp);

      if (!solidWater && water > ground && p.y < water) {
        const depth = water - p.y;
        wet = true;
        if (!pr.wet && detectImpacts && this.state !== 'crashed') {
          const speed = vp.length();
          this.events.splash?.(p, speed);
          if (pr.kind === 'float') {
            if (-vp.y > 7.5 || speed > 55) { this.crash(p, `float dug in v=${speed.toFixed(0)}`); return; }
            if (-vp.y > 4.5) this.damage(pr.part, (-vp.y - 4.5) * 25, p);
          } else {
            const critical = pr.kind === 'hard' && (pr.part === 'fuselage' || pr.part === 'engine');
            if ((critical || pr.kind === 'gear' || pr.kind === 'nose') && (speed > 48 || -vp.y > 12)) { this.crash(p, `water entry ${pr.part} v=${speed.toFixed(0)}`); return; }
            if (pr.part.startsWith('wing') && speed > 26) { this.detach(pr.part); continue; }
          }
        }
        pr.wet = true;
        if (pr.kind === 'float') { this.floatForces(pr, p, vp, depth, fwdW); continue; }
        const share = (2.4 * this.mass) / rhoW / this.probes.length;
        _b.set(0, rhoW * g * share * Math.min(depth / 0.9, 1), 0);
        _b.addScaledVector(vp, -0.5 * rhoW * (pr.kind === 'hard' ? 0.03 : 0.006) * vp.length() * Math.min(1, this.mass / 1000));
        this.addForceAt(_b, p);
        continue;
      }
      pr.wet = false;

      if (pen <= 0) { pr.contact = false; pr.compression = 0; continue; }
      anyContact = true;
      if (solidWater && surface === water) _n.set(0, 1, 0); else w.groundNormal(p.x, p.z, _n);
      const vn = vp.dot(_n);
      const firstTouch = !pr.contact;
      pr.contact = pr.contact || detectImpacts;      // a touch on a later substep is still a first touch when impacts are next looked at

      if (pr.kind === 'gear' || pr.kind === 'tail' || pr.kind === 'nose') {
        if (firstTouch && detectImpacts) {
          this.events.touchdown?.(pr, -vn, p);
          if (-vn > 8.5 && pr.kind !== 'tail') {
            if (pr.part === 'fuselage') { this.crash(p, `hard landing vn=${(-vn).toFixed(1)}`); return; }
            this.detach(pr.part); continue;
          }
        }
        const fn = Math.max(0, pr.k * pen - pr.c * vn);
        pr.compression = pen;
        gearLoad += fn;
        _b.copy(_n).multiplyScalar(fn);
        _c.copy(vp).addScaledVector(_n, -vn);
        _d.copy(fwdW).addScaledVector(_n, -fwdW.dot(_n));
        if (_d.lengthSq() < 1e-6) _d.set(1, 0, 0); else _d.normalize();
        if (pr.steer) _d.applyQuaternion(_qs.setFromAxisAngle(_n, -pr.steer * this.controls.yaw));
        const vFwd = _c.dot(_d);
        const vSide = _r.copy(_c).addScaledVector(_d, -vFwd);
        const mu = (this.input.brake && pr.kind === 'gear' ? 0.45 : 0.03) * (solidWater ? 0.15 : 1);
        _b.addScaledVector(_d, -Math.sign(vFwd) * Math.min(mu * fn, Math.abs(vFwd) * pr.k * 0.4));
        const vs = vSide.length();
        if (vs > 1e-4) _b.addScaledVector(vSide, -Math.min((solidWater ? 0.12 : 0.8) * fn, vs * pr.k * 0.4) / vs);
        this.addForceAt(_b, p);
        continue;
      }

      if (firstTouch && detectImpacts && this.state !== 'crashed') {
        const speed = vp.length();
        const hit = Math.max(-vn, speed * 0.25);
        if (pr.kind === 'skid' || pr.kind === 'float') {
          if (hit > 6) this.damage(pr.part, hit * 4, p);
        } else if (pr.part === 'fuselage' || pr.part === 'engine') {
          if (-vn > 6 || speed > 38) { this.crash(p, `ground ${pr.part} vn=${(-vn).toFixed(1)} v=${speed.toFixed(0)}`); return; }
          if (pr.prop && speed > 6) this.damage('engine', 45, p);
        } else if (hit > 4) {
          this.damage(pr.part, hit * 9, p);
        }
        this.events.scrape?.(p, speed);
      }
      const fn = Math.max(0, this.kHard * pen - this.cHard * vn);
      _b.copy(_n).multiplyScalar(fn);
      _c.copy(vp).addScaledVector(_n, -vn);
      const vt = _c.length();
      const mu = solidWater ? 0.08 : pr.kind === 'float' ? 0.4 : 0.55;
      if (vt > 1e-4) _b.addScaledVector(_c, -Math.min(mu * fn, vt * this.kHard * 0.12) / vt);
      this.addForceAt(_b, p);
    }
    this.telemetry.gearLoad = gearLoad;
    this.telemetry.onGround = anyContact;
    this.telemetry.inWater = wet;
    // the velocity it arrived with: the gear and the belly take speed off in the few steps before a crash is called
    if (!anyContact && !wet) { (this._velIn ??= new Vector3()).copy(this.vel); this._velInAge = 0; } else this._velInAge = (this._velInAge ?? 1) + this._h;
  }

  floatForces(pr, p, vp, depth, fwdW) {
    const rhoW = PHYSICS.rhoWater, A = this.type.floatArea ?? 0.8;
    const d = Math.min(depth, 0.9);
    const dragScale = clamp(depth / 0.35, 0.3, 1.5);
    _b.set(0, rhoW * PHYSICS.gravity * A * d - 2 * Math.sqrt(rhoW * PHYSICS.gravity * A * this.mass / 4) * 0.6 * vp.y, 0);
    _d.copy(fwdW).setY(0);
    if (_d.lengthSq() < 1e-6) _d.set(0, 0, -1); else _d.normalize();
    if (pr.pos.z > 0) _d.applyQuaternion(_qs.setFromAxisAngle(UP, 0.25 * this.controls.yaw));
    const vf = vp.x * _d.x + vp.z * _d.z;
    const side = _c.set(vp.x - _d.x * vf, 0, vp.z - _d.z * vf);
    // planing lift: the hull climbs "onto the step" and the wetted area (and drag) shrinks
    const planing = 0.5 * rhoW * 0.02 * A * vf * vf * Math.min(1, depth / 0.15) * clamp((Math.abs(vf) - 6) / 8, 0, 1);
    _b.y += Math.min(planing, this.mass * PHYSICS.gravity * 0.3);
    const hump = 0.003 + 0.03 * Math.exp(-(((Math.abs(vf) - 9) / 5) ** 2));
    _b.addScaledVector(_d, -0.5 * rhoW * hump * Math.abs(vf) * vf * dragScale);
    _b.addScaledVector(side, -0.5 * rhoW * 0.3 * side.length() * dragScale);
    this.addForceAt(_b, p);
  }

  checkTrees() {
    if (this.state === 'crashed' || this.vel.length() < 3) return;
    this.world.forEachTreeNear(this.pos.x, this.pos.z, 16, (tree) => {
      if (!tree.alive) return;
      for (const pr of this.probes) {
        if ((pr.kind !== 'hard' && pr.kind !== 'skid') || !this.parts[pr.part].attached) continue;
        const p = this.toWorld(pr.pos, _a);
        const y = p.y - tree.y;
        if (y < 0 || y > tree.h) continue;
        const dx = p.x - tree.x, dz = p.z - tree.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        const trunk = d < tree.trunk;
        const canopyR = y < tree.h * 0.22 ? 0 : tree.canopy * (1 - (y - tree.h * 0.22) / (tree.h * 0.78)) ** 0.8;
        if (!trunk && d > canopyR) continue;
        this.events.treeHit?.(tree, p, this.vel);
        const isCore = pr.part === 'fuselage' || pr.part === 'engine';
        const heavy = this.mass > 3000;
        if (trunk) {
          if (isCore && !heavy) this.crash(p, 'tree trunk'); else if (!isCore) this.detach(pr.part); else this.damage(pr.part, 60, p);
        } else {
          this.damage(pr.part, heavy ? 12 : isCore ? 35 : 45, p);
          this.vel.multiplyScalar(heavy ? 0.99 : 0.93);
          this.angVel.x += (Math.random() - 0.5) * (heavy ? 0.1 : 0.6);
          this.angVel.y += (Math.random() - 0.5) * (heavy ? 0.1 : 0.6);
        }
        return;
      }
    });
  }

  /** G key: deploy, then jettison. Returns what happened, for the HUD. */
  toggleChute() {
    const c = this.chute, spec = this.type.spinChute;
    if (!spec || this.state !== 'flying') return 'none';
    if (c.state === 'stowed') { c.state = 'deployed'; c.inflate = 0; return 'deployed'; }
    if (c.state === 'deployed') { c.state = 'jettisoned'; return 'jettisoned'; }
    return c.state;   // 'torn' / 'jettisoned': it's gone
  }

  /**
   * Drag of a canopy trailing on a riser behind the tail: F = −½ρ|v|v·CdS at the attachment,
   * using the local airflow there. Far behind the CG it weathervanes the aeroplane nose-into-wind
   * whatever the attitude — the one control that does not depend on the wing being unstalled.
   * Above its design load it tears off.
   */
  applyChute(h) {
    const c = this.chute, spec = this.type.spinChute;
    if (c.state !== 'deployed' || !spec) return;
    c.inflate = Math.min(1, c.inflate + h / (spec.inflateTime ?? 0.8));
    this.toWorld(_c.set(...spec.pos), c.pos);
    const wind = this._calm ? ZERO : _wind;
    this.pointVelocity(c.pos, _vp).sub(wind);
    const v = _vp.length();
    if (v < 0.5) return;
    const { rho } = isa(c.pos.y);
    const drag = 0.5 * rho * v * v * spec.cds * c.inflate * c.inflate;
    c.load = drag;
    if (drag > spec.maxLoad) { c.state = 'torn'; this.events.chute?.('torn'); return; }
    c.dir.copy(_vp).divideScalar(v);                       // canopy streams downwind
    this.addForceAt(_b.copy(c.dir).multiplyScalar(-drag), c.pos);
  }

  /** A surface by role, for damage experiments: outer left wing, main pitch effector, main fin. */
  pickSurface(role) {
    const S = this.surfaces.filter((s) => this.parts[s.part].attached);
    if (role === 'wingtip') return S.filter((s) => s.isWing && s.pos.x < 0).sort((a, b) => a.pos.x - b.pos.x)[0];
    if (role === 'pitch') return S.filter((s) => !s.isWing && s.mix.pitch && s.pos.x <= 0).sort((a, b) => Math.abs(b.mix.pitch) - Math.abs(a.mix.pitch))[0];
    return S.filter((s) => !s.isWing && s.mix.yaw).sort((a, b) => Math.abs(b.mix.yaw) - Math.abs(a.mix.yaw))[0];
  }

  /** Shoot off a fraction of a surface (lab damage experiments). 0 = repair. */
  damageSurface(name, fraction) {
    const s = this.surfaces.find((x) => x.name === name);
    if (s) s.loss = fraction;
  }

  addForceAt(force, worldPoint) {
    this._force.add(force);
    _r.subVectors(worldPoint, this.pos);
    this._torque.add(_d.crossVectors(_r, force));
  }

  integrate(h) {
    this.vel.addScaledVector(this._force, h / this.mass);
    this.pos.addScaledVector(this.vel, h);
    _qInv.copy(this.quat).invert();
    const wb = _a.copy(this.angVel).applyQuaternion(_qInv);
    const tb = _b.copy(this._torque).applyQuaternion(_qInv);
    const Iw = _c.copy(wb).applyMatrix3(this.inertia);
    tb.sub(_d.crossVectors(wb, Iw));
    wb.addScaledVector(tb.applyMatrix3(this.invInertia), h);
    if (wb.lengthSq() > 144) wb.setLength(12);
    this.angVel.copy(wb).applyQuaternion(this.quat);
    const w = this.angVel;
    _qd.set(w.x, w.y, w.z, 0).multiply(this.quat);
    this.quat.x += 0.5 * h * _qd.x;
    this.quat.y += 0.5 * h * _qd.y;
    this.quat.z += 0.5 * h * _qd.z;
    this.quat.w += 0.5 * h * _qd.w;
    this.quat.normalize();
  }

  /** Body rates: p roll-right, q pitch-up, r yaw-right (rad/s). */
  bodyRates(out) {
    const wb = _a.copy(this.angVel).applyQuaternion(_qInv.copy(this.quat).invert());
    return out.set(-wb.z, wb.x, -wb.y);
  }

  updateTelemetry() {
    const t = this.telemetry;
    _qInv.copy(this.quat).invert();
    const air = _b.copy(this.vel).sub(_wind);
    const vb = _a.copy(air).applyQuaternion(_qInv);
    t.airspeed = air.length();
    t.groundspeed = Math.hypot(this.vel.x, this.vel.z);
    t.airmass = _wind.y;
    t.chute = this.chute.state;
    t.aoa = Math.atan2(-vb.y, -vb.z);
    t.slip = t.airspeed > 5 ? Math.atan2(vb.x, -vb.z) : 0;
    t.vs = this.vel.y;
    const fwd = _c.copy(FWD).applyQuaternion(this.quat), right = _d.copy(RIGHT).applyQuaternion(this.quat), up = _n.copy(UP).applyQuaternion(this.quat);
    t.pitch = Math.asin(clamp(fwd.y, -1, 1));
    t.bank = Math.atan2(-right.y, up.y);
    t.gamma = this.vel.length() > 1 ? Math.asin(clamp(this.vel.y / this.vel.length(), -1, 1)) : 0;
    t.heading = Math.atan2(-fwd.x, -fwd.z);
    const ground = Math.max(this.world.groundHeight(this.pos.x, this.pos.z), this.world.waterHeight(this.pos.x, this.pos.z));
    t.agl = this.pos.y - ground;
    t.stall = t.airspeed > 8 && !t.onGround && this.surfaces.some((s) => s.isWing && this.parts[s.part].attached && s.stalled);
    _vh.copy(air).normalize();
    _gv.copy(this._force).divideScalar(this.mass);
    _gv.y += PHYSICS.gravity;
    t.g = _gv.dot(up) / PHYSICS.gravity;
    const rates = this.bodyRates(_vp);
    t.p = rates.x; t.q = rates.y; t.r = rates.z;
    // Specific excess power Ps = (T − D)·V / W : the rate you can gain energy height (m/s)
    if (t.airspeed > 1) {
      const vhat = _vh;
      t.drag = -this._aeroForce.dot(vhat);
      const T = t.thrust * fwd.dot(vhat);
      t.ps = ((T - t.drag) * t.airspeed) / (this.mass * PHYSICS.gravity);
    }
    t.rpm = this.rpm;
  }

  /** Short-period analysis at the current flight condition (stick-fixed, airframe only). */
  analyze() {
    this.stability = analyzeShortPeriod(this);
    return this.stability;
  }
}
