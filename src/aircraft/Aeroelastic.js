/**
 * Aeroelasticity: every wing strip is a "typical section" with two degrees of freedom —
 * plunge/bending h (m, up) and torsion θ (rad, nose-up) about the elastic axis (EA).
 *
 *   [ m   −S ] [ḧ]   [c_h  0 ] [ḣ]   [k_h  0 ] [h]   [ L                    ]
 *   [ −S  I_θ] [θ̈] + [ 0  c_θ] [θ̇] + [ 0  k_θ] [θ] = [ L_α·a − L_δ·d          ]
 *
 *   S = m·x_θ  (section CG x_θ behind the EA: inertial bend–twist coupling)
 *   a          aerodynamic centre AHEAD of the EA  → lift twists the nose up (divergence)
 *   d          control-surface lift acts BEHIND it → aileron twists the wing the other way
 *              (above the reversal speed, the aileron's own twist cancels it: aileron reversal)
 *
 * Aero coupling into the strip's angle of attack:   Δα = θ − ḣ/V − κ·tanΛ·h/y
 * (last term: on a swept wing, bending changes the streamwise incidence — forward sweep (Λ<0)
 * makes bending-up increase α: the X-29's divergence problem, solved with composite tailoring).
 * Unsteady aerodynamics (two-term Wagner): half the elastic lift appears at once, half lags with
 * τ ≈ 1.7·c/V, plus Theodorsen's non-circulatory torsion damping. That phase lag is what lets
 * bending and torsion trade energy with the airflow: flutter.
 *
 * The rigid-body aero runs at 240 Hz; the strips sub-step 6× (1440 Hz) on the aero linearised
 * about the last full evaluation — wing torsion modes at 10–25 Hz need it.
 */
import { Vector3, Quaternion } from 'three';
import { liftCoefficient } from './lift.js';

const _qi = new Quaternion();
const _n = new Vector3(), _r = new Vector3(), _t = new Vector3(), _f = new Vector3(), _ab = new Vector3(), _wd = new Vector3();

const SUB = 6;

export class Aeroelastic {
  constructor(fm) {
    this.fm = fm;
    this._on = false;
  }

  get on() { return this._on; }
  set on(v) { if (v && !this._on) this._settle = true; this._on = v; }   // switched on mid-flight: start from the static shape

  configure() {
    const fm = this.fm, cfg = fm.type.aeroelastic ?? {};
    this.fh = cfg.fh ?? 4;            // first bending frequency (Hz)
    this.kappa0 = cfg.kappa ?? 0.6;   // sweep bend–twist coupling (composite tailoring lowers it)
    this.kappa = this.kappa0;
    // Torsional stiffness is designed, not guessed: put the static divergence speed (EAS) at
    // vdRatio × V_NE.  Divergence when q·A·C_Lα·a = k_θ  →  k_θ = q_D·A·C_Lα·a.
    const vne = fm.type.vne ?? fm.type.trimSpeed * 2.4;
    this.qD = 0.5 * 1.225 * ((cfg.vdRatio ?? 1.7) * vne) ** 2;
    const wingArea = {};
    for (const s of fm.surfaces) if (s.isWing) wingArea[s.part] = (wingArea[s.part] ?? 0) + s.area;
    const totalWing = Object.values(wingArea).reduce((a, b) => a + b, 0);
    for (const s of fm.surfaces) {
      if (!s.isWing) { s.el = null; continue; }
      const c = s.chordEff;
      const m = Math.max(1, fm.type.parts[s.part].mass * s.area / wingArea[s.part]);
      const xth = (cfg.xth ?? 0.08) * c, rth = 0.28 * c;   // section CG behind the EA (mass balance moves it forward)
      const I = m * rth * rth, wh = 2 * Math.PI * this.fh, a = 0.12 * c;
      const kt = this.qD * s.area * s.cla * a, wt = Math.sqrt(kt / I);
      const kh = m * wh * wh, y = Math.max(0.5, Math.abs(s.pos.x));
      // A soft wing (Gossamer: 1.2 Hz) bends a lot just carrying 1 g. Runaway means the wing went
      // well past where a limit-load pull would put it, not merely "far": scale it by that.
      const L1g = fm.mass * 9.81 * s.area / totalWing;
      s.el = {
        m, S: m * xth, I, a, d: 0.1 * c, c,
        kh, kt, ch: 2 * 0.02 * m * wh, ct: 2 * 0.02 * I * wt, ft: wt / (2 * Math.PI),
        y, side: Math.sign(s.pos.x) || 1,
        hRun: Math.max(0.25 * y, 1.6 * (fm.type.maxG ?? 6) * L1g / kh),
        sweep: s.sweep ?? cfg.sweep ?? 0,
        h: 0, hd: 0, th: 0, thd: 0, lag: 0,
        qS: 0, cls: 0, v: 1, Lr: 0, Ld: 0, alphaR: 0, claP: s.cla, st: s.stall, ge: 1,
      };
    }
    this.designJig();
    this.ft = Math.max(...fm.surfaces.filter((s) => s.el).map((s) => s.el.ft));
    this.reset();
  }

  /**
   * Jig shape. Real wings are BUILT pre-twisted so that at the design point (1 g, trim speed)
   * the loaded wing twists/bends into the shape the aerodynamicists drew. Without it every type
   * would start with ~1–2° of extra lift twist and fly out of trim (Gossamer: +38 % lift → ditch).
   */
  designJig() {
    const fm = this.fm, V = fm.type.trimSpeed, g = 9.81;
    let total = 0;
    for (const s of fm.surfaces) if (s.el) total += s.area;
    for (const s of fm.surfaces) {
      const e = s.el;
      if (!e) continue;
      e.jig = 0;
      const qS = 0.5 * 1.225 * V * V * s.area, Lr = fm.mass * g * s.area / total;
      let th = 0, hh = 0;
      for (let i = 0; i < 60; i++) {
        const twist = th - this.kappa0 * Math.tan(e.sweep) * hh / e.y, L = Lr + qS * s.cla * twist;
        th += 0.5 * ((L * e.a + e.S * g) / e.kt - th); hh += 0.5 * ((L - e.m * g) / e.kh - hh);
      }
      e.jig = -(th - this.kappa0 * Math.tan(e.sweep) * hh / e.y);
    }
  }

  /** Lab switch: composite aeroelastic tailoring on/off (only matters on swept wings). */
  setTailoring(on) { this.kappa = on ? this.kappa0 : 0.6; }

  reset() {
    for (const s of this.fm.surfaces) if (s.el) Object.assign(s.el, { h: 0, hd: 0, th: 0, thd: 0, lag: 0, Lr: 0, Ld: 0, dCl: 0 });
    this.tip = { h: 0, th: 0 };
    this._settle = true;   // first step: start from the static 1 g shape, not a flat wing dropped into the air
  }

  /** Elastic lift increment for Δα — through the real (stalling) lift curve, not its tangent. */
  dLift(e, da) {
    return e.qS * e.ge * (liftCoefficient(e.alphaR + da, e.claP, e.st) - liftCoefficient(e.alphaR, e.claP, e.st));
  }

  settle() {
    for (const s of this.fm.surfaces) {
      const e = s.el;
      if (!e || !(e.qS > 0)) continue;
      for (let i = 0; i < 40; i++) {   // fixed point; contracts below the divergence speed
        const da = e.jig + e.th - this.kappa * Math.tan(e.sweep) * e.h / e.y, Le = this.dLift(e, da), L = e.Lr + Le;
        const M = (L - e.Ld) * (e.aEff ?? e.a) - e.Ld * e.d;
        const n = 9.81;                  // starts are 1 g trim: inertia relief m·g
        e.th += 0.5 * ((M + e.S * n) / e.kt - e.th); e.h += 0.5 * ((L - e.m * n) / e.kh - e.h);
        e.lag = 0.5 * Le; e.dCl = e.qS > 0 ? Le / e.qS : 0;
      }
      e.th = Math.max(-0.3, Math.min(0.3, e.th)); e.h = Math.max(-e.hRun, Math.min(e.hRun, e.h));
    }
  }

  /** Elastic contribution to a strip's angle of attack (used by the aero model). */
  dAlpha(s, v) {
    const e = s.el;
    // the flight computer has no sensor for wing twist: its models see a rigid wing, and the
    // elastic effects reach it only through the gyros (and their notch filters)
    if (!this.on || !e || this.fm._fcsEval) return 0;
    return e.jig + e.th - e.hd / Math.max(1, v) - this.kappa * Math.tan(e.sweep) * e.h / e.y;
  }

  /** Called by the aero model (full evaluations only): the linearisation point for sub-stepping. */
  record(s, qS, cls, v, alphaR, claP, st, ge, deflection, acShift = 0) {
    const e = s.el;
    if (!e) return;
    e.qS = qS; e.cls = cls; e.v = Math.max(1, v);
    e.aEff = e.a - 0.25 * e.c * acShift;   // transonic: the AC slides aft past the EA — divergence goes away
    e.alphaR = alphaR; e.claP = claP; e.st = st; e.ge = ge;
    // rigid-wing lift, evaluated directly (subtracting a tangent-line elastic part blows up past
    // the stall: Lr ran away to 10× the weight on the Gossamer's first plunge)
    e.Lr = liftCoefficient(alphaR, claP, st) * ge * qS;
    e.Ld = cls * deflection * qS;        // the part made by the control surface
  }

  step(h) {
    if (!this.on) return;
    const fm = this.fm, dt = h / SUB;
    if (this._settle) { this._settle = false; this.settle(); }
    let tipH = 0, tipT = 0;
    // The strips live on an accelerating, rotating airframe: each section also feels the body's
    // specific force at its station (aero/M, plus ω̇×r) — inertia relief. A wing that doesn't
    // feel the fuselage heave is a separate object, and couples to the rigid body unphysically.
    _f.copy(fm._force).y += 9.81 * fm.mass; _f.divideScalar(fm.mass);           // world, aero + thrust so far
    _ab.copy(fm._torque).applyQuaternion(_qi.copy(fm.quat).invert()).applyMatrix3(fm.invInertia);   // body ω̇ (gyroscopic terms ignored)
    for (const s of fm.surfaces) {
      const e = s.el;
      if (!e || !fm.parts[s.part].attached) continue;
      const tau = Math.max(dt, 1.7 * e.c / e.v);                     // Wagner: half the lift at once, half with τ ≈ 1.7c/V
      const ctAero = 0.6 * e.qS * e.c * e.c / e.v;                    // non-circulatory torsion damping (Theodorsen: πρb³V(½−a)θ̇)
      const hd0 = e.hd, thd0 = e.thd;
      _n.copy(s.normal).applyQuaternion(fm.quat);
      const aN = e.aN = _f.dot(_n) + _wd.crossVectors(_ab, _r.subVectors(s.pos0, fm.cg)).dot(s.normal);   // station specific force along the wing normal
      for (let k = 0; k < SUB; k++) {
        const da = e.jig + e.th - e.hd / e.v - this.kappa * Math.tan(e.sweep) * e.h / e.y;
        const Lqs = this.dLift(e, da);
        e.lag += (0.5 * Lqs - e.lag) * (dt / tau);                    // the lagging half
        const L = e.Lr + 0.5 * Lqs + e.lag;
        if (k === SUB - 1) e.dCl = e.qS > 0 ? (0.5 * Lqs + e.lag) / e.qS : 0;   // the airframe gets this one
        const M = (L - e.Ld) * (e.aEff ?? e.a) - e.Ld * e.d - ctAero * e.thd;
        // solve the 2×2 mass matrix for the accelerations
        const fh = L - e.m * aN - e.ch * e.hd - e.kh * e.h, ft = M + e.S * aN - e.ct * e.thd - e.kt * e.th;
        const det = e.m * e.I - e.S * e.S;
        const hdd = (e.I * fh + e.S * ft) / det, tdd = (e.S * fh + e.m * ft) / det;
        e.hd += hdd * dt; e.thd += tdd * dt;                         // semi-implicit Euler
        e.h += e.hd * dt; e.th += e.thd * dt;
      }
      // Newton's third law: the airframe carries the aero load minus what the wing spends
      // accelerating itself. The body already got the full aero lift, so hand it back −(mḧ − Sθ̈)
      // at the strip (and the twist inertia about the span). Without this a heavy, soft wing
      // (Gossamer: 22 of 100 kg, 1.2 Hz) pumps energy into the rigid body out of nowhere.
      {
        const hdd = (e.hd - hd0) / h, tdd = (e.thd - thd0) / h;
        const Fi = e.m * hdd - e.S * tdd, Mi = e.I * tdd - e.S * hdd;
        _n.copy(s.normal).applyQuaternion(fm.quat).multiplyScalar(-Fi);
        _r.subVectors(s.pos0, fm.cg).applyQuaternion(fm.quat);
        fm._force.add(_n);
        fm._torque.add(_t.crossVectors(_r, _n));
        fm._torque.addScaledVector(_t.copy(s.span).applyQuaternion(fm.quat), Mi);   // span = n×fwd points left: +Mi there is nose-down on the body
      }
      // runaway (divergence / flutter): the strip breaks
      if (Math.abs(e.th) > 0.3 || Math.abs(e.h) > e.hRun) {
        if (fm.structure.mode !== 'off') { fm.events.structure?.('fail', s.part, s.name); fm.detach(s.part); }
        e.th = Math.max(-0.3, Math.min(0.3, e.th)); e.h = Math.max(-e.hRun, Math.min(e.hRun, e.h)); e.hd *= 0.5; e.thd *= 0.5;
      }
      if (Math.abs(e.h) > Math.abs(tipH)) tipH = e.h;
      if (Math.abs(e.th) > Math.abs(tipT)) tipT = e.th;
    }
    this.tip = { h: tipH, th: tipT };
  }
}
