import { Vector3 } from 'three';
import { PHYSICS } from '../config.js';
import { makeDesign } from './fcsDesigns.js';
import { RHO0 } from './atmosphere.js';

export const LAWS = ['NORMAL', 'SAS', 'DIRECT'];
/**
 * Which model of the aeroplane the computer inverts. They only differ once it is damaged:
 *   oracle    the simulator itself — knows about every missing panel instantly (a cheat)
 *   nominal   A: the undamaged design it was programmed with — model mismatch, robustness test
 *   adaptive  B: nominal + an online RLS estimate of the torque residual and of ΔB
 *   indi      C: incremental NDI — nominal B, but the torque comes from the measured ω̇
 * All four are the same NDI with τ_m(u) = τ_nom(u) + correction(u).
 */
export const MODELS = ['oracle', 'nominal', 'adaptive', 'indi'];
const DEG = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const _w = new Vector3(), _wd = new Vector3(), _Iw = new Vector3(), _req = new Vector3(), _t0 = new Vector3(), _ti = new Vector3();
const _wb = new Vector3(), _tn = new Vector3(), _req0 = new Vector3(), _gy = new Vector3();
const AX = ['pitch', 'roll', 'yaw'];
const ROW = ['x', 'y', 'z'];

/** Solve (BᵀB + λ²I)·x = Bᵀ·e for a 3×3 B (columns = control axes). Damped least squares. */
function dls(B, e) {
  const BtB = [0, 0, 0, 0, 0, 0, 0, 0, 0], Bte = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += B[k][i] * B[k][j];
      BtB[i * 3 + j] = s;
    }
    let s = 0;
    for (let k = 0; k < 3; k++) s += B[k][i] * e[k];
    Bte[i] = s;
  }
  const lam = 1e-3 * Math.max(BtB[0], BtB[4], BtB[8]) + 1e-6;
  BtB[0] += lam; BtB[4] += lam; BtB[8] += lam;
  // 3×3 solve by Cramer's rule
  const [a, b, c, d, f, g, h, i, j] = BtB;
  const det = a * (f * j - g * i) - b * (d * j - g * h) + c * (d * i - f * h);
  if (Math.abs(det) < 1e-12) return [0, 0, 0];
  const x = [
    (Bte[0] * (f * j - g * i) - b * (Bte[1] * j - g * Bte[2]) + c * (Bte[1] * i - f * Bte[2])) / det,
    (a * (Bte[1] * j - g * Bte[2]) - Bte[0] * (d * j - g * h) + c * (d * Bte[2] - Bte[1] * h)) / det,
    (a * (f * Bte[2] - Bte[1] * i) - b * (d * Bte[2] - Bte[1] * h) + Bte[0] * (d * i - f * h)) / det,
  ];
  return x;
}

/**
 * Fly-by-wire with three control laws (the Airbus-style degradation ladder):
 *
 *  NORMAL  stick = command. Pitch: load factor Nz (neutral = hold flight path),
 *          roll: roll RATE (neutral = hold bank, spiral back above 33°),
 *          yaw: automatic turn coordination. Protections: α-limit, G-limit, bank 67°.
 *          Inner loop = Nonlinear Dynamic Inversion (NDI): pick the surface positions
 *          whose torque produces the wanted angular acceleration, using the aircraft's own
 *          aero model differentiated numerically every tick (F-35-style control law;
 *          the same idea as computed-torque control for robot arms).
 *  SAS     stick = surface (like DIRECT) + rate dampers. Damps oscillations, but does NOT
 *          fix static instability — an X-29 still diverges, just more slowly.
 *  DIRECT  stick = surface. Aircraft alone.
 */
export class FlightControl {
  constructor(fm) {
    this.fm = fm;
    this.law = 'NORMAL';
    this.design = makeDesign();
    this.protect = { alpha: false, g: false, bank: false, att: false, spd: false, floor: false, ovr: false };
    this.recovering = false;   // departure-recovery sub-mode of NORMAL
    this.levelWings = false;   // after a recovery: roll wings level, then hand back
    this.cmdRates = { p: 0, q: 0, r: 0 };
    this.nzCmd = 1;
    this.B = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    this.model = 'oracle';
    // sensor chain: gyros (+ optional noise) → structural notch → the control laws
    this.sensor = { noise: false, notch: true, sigma: 0.004 };   // every real FBW carries structural notches
    this.rates = { p: 0, q: 0, r: 0 };
    this._t = {};
    this.reset();
  }

  /**
   * Structural notch: a biquad (RBJ cookbook) centred on the first wing-bending mode, so the
   * computer stops "correcting" the wing's own vibration. Price: phase lag below the notch,
   * which eats into the rigid-body stability margins — the classic aeroservoelastic trade-off.
   */
  designNotch(f0, f1, fs, Q = 1.4) {
    // two biquads in series: first bending and first torsion mode
    this.notches = [f0, f1].map((f) => {
      const w0 = 2 * Math.PI * Math.min(f, 0.45 * fs) / fs, al = Math.sin(w0) / (2 * Q), c = Math.cos(w0), a0 = 1 + al;
      return { b: [1 / a0, -2 * c / a0, 1 / a0], a: [-2 * c / a0, (1 - al) / a0], z: { p: [0, 0], q: [0, 0], r: [0, 0] } };
    });
    this._nf = [f0, f1, fs];
  }

  sensed(raw, dt) {
    const out = this.rates, sn = this.sensor;
    const f0 = this.fm.elastic?.fh ?? 4, f1 = this.fm.elastic?.ft ?? 14, fs = 1 / Math.max(1e-3, dt);
    if (!this._nf || this._nf[0] !== f0 || this._nf[1] !== f1 || Math.abs(this._nf[2] - fs) > 1) this.designNotch(f0, f1, fs);
    for (const k of ['p', 'q', 'r']) {
      let x = raw[k];
      if (sn.noise) x += sn.sigma * (Math.random() + Math.random() + Math.random() - 1.5) * 2;   // ≈ Gaussian
      if (sn.notch) for (const n of this.notches) {   // direct form II transposed
        const z = n.z[k], y = n.b[0] * x + z[0];
        z[0] = n.b[1] * x - n.a[0] * y + z[1];
        z[1] = n.b[2] * x - n.a[1] * y;
        x = y;
      }
      out[k] = x;
    }
    return out;
  }

  setModel(m) { this.model = m; this.resetEstimator(); }

  resetEstimator() {
    this._wPrev = null;
    this.wdot = new Vector3();          // measured body angular acceleration (filtered)
    this.tauMeas = new Vector3();       // I·ω̇ + ω×Iω, body frame
    this.resid = new Vector3();         // τ_meas − τ_nom(act): what the model is missing
    this._actF = { pitch: 0, roll: 0, yaw: 0 };
    // RLS per torque row:  r_row ≈ θ·[1, u_pitch, u_roll, u_yaw],  forgetting λ
    this.theta = [0, 1, 2].map(() => [0, 0, 0, 0]);
    this.P = [0, 1, 2].map(() => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1].map((x) => x * 1e8));
  }

  /** Sensors: ω̇ by differentiating the gyros, filtered; actuator positions filtered the same way. */
  measure(dt) {
    const fm = this.fm, t = fm.telemetry;
    const r = this.sensed(t, dt);
    _wb.set(r.q, -r.r, -r.p);
    if (this._wPrev && dt > 0) {
      const k = 1 - Math.exp(-dt / 0.02);
      this.wdot.lerp(_ti.subVectors(_wb, this._wPrev).divideScalar(dt), k);
      for (const a of ['pitch', 'roll', 'yaw']) this._actF[a] += (fm.act[a] - this._actF[a]) * k;
    } else { this._wPrev = new Vector3(); Object.assign(this._actF, fm.act); }
    this._wPrev.copy(_wb);
    _Iw.copy(_wb).applyMatrix3(fm.inertia);
    this.tauMeas.copy(this.wdot).applyMatrix3(fm.inertia).add(_ti.crossVectors(_wb, _Iw));
    if (this.model === 'oracle' || this.model === 'nominal') return;
    if (t.onGround || t.inWater || fm.state !== 'flying') return;   // contact torques aren't aero
    fm.aeroBody(this._actF, null, _tn, false, true);
    this.resid.subVectors(this.tauMeas, _tn);
    if (this.model === 'adaptive') this.rls(this.resid, this._actF);
  }

  rls(r, u) {
    const phi = [1, u.pitch, u.roll, u.yaw], lam = 0.995;
    for (let row = 0; row < 3; row++) {
      const P = this.P[row], th = this.theta[row];
      const Pphi = [0, 1, 2, 3].map((i) => P[i * 4] * phi[0] + P[i * 4 + 1] * phi[1] + P[i * 4 + 2] * phi[2] + P[i * 4 + 3] * phi[3]);
      const den = lam + phi.reduce((a, x, i) => a + x * Pphi[i], 0);
      const err = r[ROW[row]] - th.reduce((a, x, i) => a + x * phi[i], 0);
      for (let i = 0; i < 4; i++) th[i] += (Pphi[i] / den) * err;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) P[i * 4 + j] = Math.min(1e9, (P[i * 4 + j] - (Pphi[i] * Pphi[j]) / den) / lam);
      // without excitation the slope terms wander: leak them back to the nominal B
      for (let i = 1; i < 4; i++) th[i] *= 0.9995;
    }
  }

  /** τ_m(u) in the body frame, per model. */
  modelTorque(u, out) {
    const fm = this.fm;
    if (this.model === 'oracle') { fm.aeroBody(u, null, out); return out; }
    fm.aeroBody(u, null, out, false, true);
    if (this.model === 'adaptive') {
      const phi = [1, u.pitch, u.roll, u.yaw];
      for (let row = 0; row < 3; row++) out[ROW[row]] += this.theta[row].reduce((a, x, i) => a + x * phi[i], 0);
    } else if (this.model === 'indi') out.add(this.resid);
    return out;
  }

  configure(type) {
    this.type = type;
    const f = type.fbw ?? {};
    const wings = type.surfaces.filter((s) => s.name.startsWith('wing'));
    const wingAlpha = Math.min(...wings.map((s) => s.stall - s.incidence));
    this.wing = wings.find((s) => s.stall - s.incidence === wingAlpha);       // the wing that sets the limit (its stall angle falls with Mach on some types)
    this.alphaMax0 = f.alphaMax ?? wingAlpha - 0.035;
    this.pMax0 = f.pMax ?? 1.8;
    this.takeoffMode = !!f.takeoff;   // unstable airframes need the computer on the runway too
    this.maxG = type.maxG;
    // speed scales: below vMin the computer hands over (no authority); vFloor guards g/V terms
    this.vMin = Math.min(12, 0.55 * type.trimSpeed);
    this.vFloor = Math.min(25, 0.8 * type.trimSpeed);
    this.vDesign = 1.5 * type.trimSpeed;      // where C* is all load factor, and where fixed PID gains are right
    this.depOn = f.recovery !== false;        // at walking pace a gust is a 'sideslip': no departure logic
    this.law = type.law ?? 'DIRECT';          // what the real aircraft has between stick and surface; the player can switch (L)
    this.applyDesign();
    this.reset();
  }

  /** Swap the whole design (see fcsDesigns.js). Missing fields fall back to the default design. */
  setDesign(design) {
    this.design = makeDesign(design);
    this.applyDesign();
    this.reset();
  }

  /** Resolve the design's "null = the aeroplane's own number" against this airframe. */
  applyDesign() {
    if (!this.type) return;
    const d = this.design, f = this.type.fbw ?? {}, P = d.protect;
    this.alphaMax = this.alphaLow = P.alphaMax ?? this.alphaMax0;
    this.pMax = d.roll.pMax ?? this.pMax0;
    this.gPos = P.gPos ?? this.maxG;
    this.gNeg = P.gNeg ?? -0.4 * this.maxG;
    this.gains = { kp: d.inner.kp ?? f.kp ?? 6, kq: d.inner.kq ?? f.kq ?? 5, kr: d.inner.kr ?? f.kr ?? 2.5, damp: f.damp ?? [3, 3, 2] };
    this.recoveryOn = this.depOn && P.departure === 'recover';
    this.sensor.noise = d.plant.noise;
    this.sensor.notch = d.plant.notch;
  }

  setLaw(law) { this.law = law; this.reset(); }
  cycle() { this.setLaw(LAWS[(LAWS.indexOf(this.law) + 1) % LAWS.length]); return this.law; }

  /** Out of the envelope, or a sensor it cannot trust: the computer steps down and says so. */
  degrade(reason) {
    if (this.law !== 'NORMAL') return;
    this.law = 'SAS';
    this.degraded = reason;
    this.recovering = false;
    this.gammaHold = this.phiHold = this.thetaHold = null;
    this.nzI = 0;
    this.fm.events?.fcs?.('degraded', reason);
  }

  /** C*U: "trim" tells the computer which speed you want to hold hands-off. */
  setTrim() {
    this.vTrim = Math.max(this.fm.telemetry.airspeed, this.vMin);
    this.fm.events?.fcs?.('trim', this.vTrim);
  }

  reset() {
    this.resetEstimator?.();
    this.recovering = false;
    this.rocking = false;
    this._stuckT = 0;
    this.levelWings = false;
    this._recT = 0;
    this.gammaHold = null;
    this.phiHold = null;
    this.thetaHold = null;
    this.nzI = 0;
    this.active = false;
    this.degraded = null;
    this.vTrim = null;
    this._force = 0;          // how long the stick has been held on the stop (soft limits give way to it)
    this._floorT = 0;
    this._faultT = 0;
    this._disagree = 0;
    this._uI = null;          // PID integrators (surface units)
    this._buf = [];           // output delay line
  }

  update(dt) {
    this.fm._fcsEval = true;
    try { this._update(dt); } finally { this.fm._fcsEval = false; }
  }

  _update(dt) {
    const fm = this.fm, st = fm.controls, cmd = fm.cmd;
    const D = this.design, P = D.protect, pr = this.protect;
    this.measure(dt);
    const t = Object.assign(this._t, fm.telemetry, this.rates);   // the laws see what the gyros (and filters) report
    this.faults(t, dt);
    if (this.type.machStall && this.wing) {
      // shocks separate the flow earlier the faster it goes: the stall angle falls with Mach (FlightModel.aeroBody), and a
      // computer is programmed with that — its limit keeps the same share of what the wing has left
      const M = Math.min(t.mach, 0.92), w = this.wing, k = (1 - 0.3 * smooth(0.45, 0.75, M)) * Math.sqrt(1 - M * M);
      this.alphaMax = this.alphaLow * Math.max(0.2, (w.stall * k - w.incidence) / (w.stall - w.incidence));
    }
    pr.alpha = pr.g = pr.bank = pr.att = pr.spd = pr.floor = pr.ovr = false;
    const ground = t.onGround || t.inWater;
    // Takeoff/landing mode (NORMAL only): on the wheels the stick commands pitch ATTITUDE
    // (θ_c = stick·14°) through the same NDI loop. An unstable airframe cannot be left in
    // DIRECT on the runway: the nose would dig in or over-rotate.
    this.groundMode = this.takeoffMode && this.law === 'NORMAL' && ground && t.airspeed > 20;
    if (this.law === 'DIRECT' || (ground && !this.groundMode) || t.airspeed < this.vMin) {
      cmd.pitch = st.pitch; cmd.roll = st.roll; cmd.yaw = st.yaw;
      // On the ground and on the water NORMAL law still does two things a pilot would (and the
      // propeller makes necessary): it keeps the aeroplane straight — full power pulls the nose left
      // and nobody is on the rudder — and it will not let the nose dig in. In the slipstream the tail
      // flies long before the wing does; a float-plane ploughing up to its hump, or a taildragger
      // given full power, goes over on its nose unless the stick is held back.
      if (this.law === 'NORMAL' && ground) {
        cmd.yaw = clamp(st.yaw - 2.5 * t.r, -1, 1);
        const floor = -0.15;                                                // 9° below the horizon
        if (t.pitch < floor) cmd.pitch = clamp(st.pitch + 12 * (floor - t.pitch) - 1.5 * Math.min(0, t.q), -1, 1);
      }
      this.gammaHold = this.phiHold = this.thetaHold = null;
      this.nzI = 0;
      this.active = false;
      this._uI = null;
      this._buf.length = 0;
      this.cmdRates = { p: t.p, q: t.q, r: t.r };
      return;
    }
    this.active = true;
    const g = PHYSICS.gravity, V = Math.max(t.airspeed, this.vFloor);
    const { kp, kq, kr, damp } = this.gains;
    let pd, qd, rd;   // desired angular accelerations (roll-right, pitch-up, yaw-right)
    let base;
    let dirP = false, dirR = false, dirY = false;     // axes where the stick drives the surface itself
    // the paddle switch (F-16 MPO, Su-27 direct link): while held, the pitch limiter is out of the loop
    const ovr = P.override && !!fm.input.override && this.law === 'NORMAL' && !ground;
    pr.ovr = ovr;

    // ---- departure detection: outside the envelope the small-α law (Nz, γ-hold, bank hold)
    // is meaningless — at α = 120° "pull for more G" has the wrong sign. Switch goals to
    // "nose into the relative wind, kill the rotation", then pull out to level flight.
    if (this.law === 'NORMAL' && !this.groundMode && this.depOn && P.departure !== 'off' && !ovr) {
      const om = Math.hypot(t.p, t.q, t.r);
      const wild = Math.hypot(t.q, t.r) > 1.4 || Math.abs(t.p) > this.pMax + 1;   // commanded rolls are fast; pitch/yaw this fast is not
      const aOut = this.alphaMax + 0.17 + (P.alpha === 'soft' ? 0.4 : P.alpha === 'off' ? 9 : 0);     // a soft limit was let go on purpose
      if (!this.recovering && (Math.abs(t.aoa) > aOut || Math.abs(t.slip) > 0.35 || wild)) {
        if (P.departure === 'degrade') this.degrade('envelope'); else { this.recovering = true; this._recT = 0; }
      }
      if (this.recovering) {
        const ok = Math.abs(t.aoa) < this.alphaMax && Math.abs(t.slip) < 0.12 && om < 0.35;
        this._recT = ok ? this._recT + dt : 0;
        if (this._recT > 0.4) {
          this.recovering = false; this.rocking = false; this._stuckT = 0;
          this.levelWings = true;
          this.gammaHold = clamp(t.gamma, -0.08, 0);   // pull out to level (or a shallow descent): energy is low after a departure
          this.phiHold = null; this.nzI = 0;
          if (this.fm.chute?.state === 'deployed') { this.fm.chute.state = 'jettisoned'; this.fm.events?.chute?.('auto'); }
          this.fm.events?.recovered?.();
        }
      }
    } else this.recovering = false;

    if (this.recovering) {
      // Far outside (|α| or |β| large) mostly kill the rotation, with only a gentle pointing
      // goal: chasing an angle that is tumbling past pumps energy in, but pure damping can
      // park the aeroplane in a deep-stall equilibrium. Inside ±35° point firmly: α → small, β → 0.
      const wa = 1 - smooth(0.6, 0.9, Math.abs(t.aoa)), wb = 1 - smooth(0.6, 0.9, Math.abs(t.slip));
      const w = wa * wb;
      let qc = clamp(-(0.7 + 1.8 * w) * Math.sin(t.aoa - 0.06), -1.2, 1.2);
      // Deep-stall trap: α large, the nose not moving, the surfaces can't win statically.
      // Rock it (the F-16's "manual pitch override"): push WITH the pitch motion every swing
      // — resonant pumping, like a playground swing — until α swings into authority range.
      const stuck = Math.abs(t.aoa) > 0.6 && Math.abs(t.q) < 0.35;
      this._stuckT = stuck ? (this._stuckT ?? 0) + dt : this.rocking ? this._stuckT : 0;
      if (!this.rocking && this._stuckT > 1.5 && Math.abs(t.aoa) < 1.4) {
        this.rocking = true; this._rockA0 = Math.abs(t.aoa); this._rockDir = -Math.sign(t.aoa) || 1;
      }
      if (this.rocking) {
        if (Math.abs(t.aoa) < 0.45 || Math.abs(t.aoa) > 1.4) { this.rocking = false; this._stuckT = 0; } else {
          const toward = -Math.sign(t.aoa);                     // the way out of the trap
          if (Math.abs(t.q) > 0.08) this._rockDir = Math.sign(t.q);
          // swing outward only within a window, then push back: amplitude grows each cycle
          if (this._rockDir !== toward && Math.abs(t.aoa) > this._rockA0 + 0.3) this._rockDir = toward;
          qc = 2.5 * this._rockDir;
        }
      }
      const rc = clamp((0.7 + 1.8 * w) * Math.sin(t.slip), -1, 1);
      this.nzCmd = t.g;
      this.cmdRates = { p: 0, q: qc, r: rc };
      pd = -kp * t.p; qd = kq * (qc - t.q); rd = kr * (rc - t.r);
      base = fm.act;
    } else if (this.groundMode) {
      const thc = Math.max(0, st.pitch) * 14 * DEG;
      const qc = clamp(1.5 * (thc - t.pitch), -0.12, 0.14);
      this.gammaHold = this.phiHold = null;
      this.nzI = 0;
      this.nzCmd = 1;
      this.cmdRates = { p: t.p, q: qc, r: t.r };
      qd = kq * (qc - t.q); pd = 0; rd = 0;
      base = { pitch: fm.act.pitch, roll: st.roll, yaw: st.yaw };
    } else if (this.law === 'NORMAL') {
      const Dp = D.pitch, Dr = D.roll, Dy = D.yaw;
      const phi = t.bank, gam = t.gamma, cphi = Math.cos(phi);
      const cComp = Math.max(Math.cos(Dp.turnComp * DEG), cphi);        // how much of a turn the computer carries for you
      // a "soft" limit gives way to a pilot who means it: the stick held on the stop
      this._force = clamp(this._force + (Math.abs(st.pitch) > 0.9 ? dt / 1.2 : -dt / 0.5), 0, 1);
      const soft = this._force;
      let qc;
      dirP = Dp.mode === 'direct' || ovr;
      if (dirP) {
        qc = t.q; this.nzCmd = t.g; this.nzI = 0; this.gammaHold = this.thetaHold = null;
      } else {
        // ---- pitch: what the stick means, as a load factor
        const neutral = Math.abs(st.pitch) < 0.05;
        const level = Math.cos(gam) / cComp;                             // the load factor of unaccelerated flight
        let nz;
        if (Dp.mode === 'gamma') {
          this.gammaHold = null;
          nz = level + (V * 1.2 * (st.pitch * Dp.gammaMax * DEG - gam)) / g;
        } else if (Dp.mode === 'rate') {
          let q0;
          if (neutral) { if (this.thetaHold == null) this.thetaHold = t.pitch; q0 = 1.5 * (this.thetaHold - t.pitch); } else { this.thetaHold = null; q0 = st.pitch * Dp.qMax; }
          nz = Math.cos(gam) * cphi + (q0 * V) / g;                      // the load factor that pitch rate amounts to
        } else if (neutral) {
          if (Dp.neutral === 'gamma') {
            if (this.gammaHold == null) this.gammaHold = gam;
            nz = level + (V * 1.2 * (this.gammaHold - gam)) / g;
          } else nz = Dp.neutral === 'g1' ? 1 : level;
        } else {
          this.gammaHold = null;
          let dn = st.pitch > 0 ? st.pitch * (this.gPos - 1) : st.pitch * (1 - this.gNeg);
          // C*: below the crossover speed a given stick is a pitch rate, so it buys less g the slower you fly
          if (Dp.mode === 'cstar') dn *= Math.min(1, (1 + Dp.vco / this.vDesign) / (1 + Dp.vco / V));
          nz = (Dp.neutral === 'level' ? level : 1) + dn;
        }
        // C*U: speed stability. Off the trimmed speed the nose wants to go back to it, as in a cable-and-pulley aeroplane
        if (Dp.speedStab) {
          if (this.vTrim == null) this.vTrim = Math.max(t.airspeed, this.vMin);
          nz += clamp((Dp.speedStab * (t.airspeed - this.vTrim)) / this.vTrim, -0.6, 0.6);
        }
        if (P.overspeed !== 'off') {
          // the structure's limit is a dynamic pressure (equivalent airspeed), the buffet limit a Mach number: at height it is Mach that comes first
          const over = Math.max(t.airspeed * Math.sqrt(t.rho / RHO0) / (0.9 * fm.structure.vne), t.mach / (fm.type.mmo ?? 99)) - 1;
          if (over > 0) { const up = Math.min(1.5, 8 * over); nz = P.overspeed === 'hard' ? Math.max(nz, 1 + up) : nz + up; pr.spd = true; }
        }
        if (P.flare && t.agl < 15 && t.vs < -0.3) nz -= 0.15 * smooth(15, 4, t.agl);      // the last metres: it noses over, you flare
        // ---- load-factor limits
        if (P.g !== 'off') {
          const give = P.g === 'soft' ? 1 + 0.6 * soft : 1;
          // rolling pull: the up-going wing carries more than its share → lower G limit while rolling
          let gLim = this.gPos * (P.rollingG ? 1 - 0.3 * Math.min(1, Math.abs(t.p) / this.pMax) : 1) * give;
          if (P.gTaper) gLim = Math.min(gLim, 1 + (this.gPos - 1) * (1 - smooth(0.6 * this.alphaMax, this.alphaMax, t.aoa)) * give);
          if (nz > gLim) { nz = gLim; pr.g = st.pitch > 0.05; }
          if (nz < this.gNeg * give) { nz = this.gNeg * give; pr.g = true; }
        }
        this.nzCmd = nz;
        this.nzI = clamp(this.nzI + (nz - t.g) * dt, -1.5, 1.5);
        qc = (g / V) * (nz - Math.cos(gam) * cphi + 0.8 * (nz - t.g) + 0.6 * this.nzI);
        // α protection acts on α̇ = q − γ̇: allow the flight path to keep turning, stop α growing.
        const gdot = (g / V) * (t.g - Math.cos(gam) * cphi);
        if (P.alpha !== 'off') {
          const aMax = this.alphaMax + (P.alpha === 'soft' ? 0.4 * soft : 0);
          const alphaDot = t.q - gdot;
          const qa = gdot + 3.5 * (aMax - t.aoa - 0.35 * Math.max(0, alphaDot));   // lead: act before the overshoot
          if (qc > qa) { qc = qa; if (t.aoa > aMax - 0.07) pr.alpha = true; this.nzI = Math.min(this.nzI, 0); }
          qc = Math.max(qc, gdot + 3 * (-0.25 - t.aoa));
        }
        if (P.attitude) {
          const hi = 2 * (30 * DEG - t.pitch), lo = 2 * (-15 * DEG - t.pitch);
          if (qc > hi) { qc = hi; pr.att = true; this.nzI = Math.min(this.nzI, 0); }
          if (qc < lo) { qc = lo; pr.att = true; this.nzI = Math.max(this.nzI, 0); }
        }
        // α-floor: close to the limit the engines go to full power by themselves
        if (P.floor && t.aoa > this.alphaMax - 0.05 && fm.engine.kind !== 'none') { if (this._floorT <= 0) fm.events?.fcs?.('floor'); this._floorT = 3; }
      }
      if (this._floorT > 0) { this._floorT -= dt; st.throttle = 1; pr.floor = true; }

      // ---- roll: stick -> roll rate (or a bank angle); neutral -> hold bank, or come back inside the limit
      let pc;
      const SOFT = P.bankSoft * DEG, HARD = P.bankHard * DEG, idle = Math.abs(st.roll) < 0.05;
      const back = P.bank !== 'off' && idle && Math.abs(phi) > SOFT;        // hands off beyond the soft limit: come back
      const backTo = Math.sign(phi) * (P.bank === 'soft' ? SOFT - 5 * DEG : SOFT);
      dirR = Dr.mode === 'direct';
      if (this.levelWings && (!idle || Math.abs(phi) < 3 * DEG)) this.levelWings = false;
      if (dirR) {
        pc = t.p; this.phiHold = null;
      } else if (this.levelWings) {
        pc = clamp(1.5 * -phi, -this.pMax, this.pMax);
      } else if (Dr.mode === 'bank') {
        this.phiHold = null;
        pc = clamp(2.5 * (st.roll * Dr.phiMax * DEG - phi), -this.pMax, this.pMax);
      } else if (idle) {
        if (back) { pc = 1.0 * (backTo - phi); this.phiHold = null; } else if (Dr.hold) {
          if (this.phiHold == null) this.phiHold = phi;
          pc = 2.5 * (this.phiHold - phi);
        } else pc = 0;
      } else {
        this.phiHold = null;
        pc = st.roll * this.pMax;
        if (P.bank === 'hard' && Math.abs(phi) > HARD && Math.sign(pc) === Math.sign(phi)) { pc = 2 * (Math.sign(phi) * HARD - phi); pr.bank = true; }
      }
      // ---- yaw: coordinated turn rate + sideslip suppression + pedal
      const rTurn = (g / V) * Math.sin(phi) * Math.cos(t.pitch);
      dirY = Dy.mode !== 'coord';
      const rc = dirY ? t.r : rTurn + 2.5 * t.slip + st.yaw * 0.6;
      this.cmdRates = { p: pc, q: qc, r: rc };
      pd = dirR ? -Dr.damp * t.p : kp * (pc - t.p);
      qd = dirP ? 0 : kq * (qc - t.q);
      rd = dirY ? (Dy.mode === 'damper' ? -Dy.damp * (t.r - rTurn) : 0) : kr * (rc - t.r);
      base = {
        pitch: dirP ? st.pitch : fm.act.pitch,
        roll: dirR ? clamp(st.roll + (back ? 1.2 * (backTo - phi) : 0), -1, 1) : fm.act.roll,
        yaw: dirY ? st.yaw : fm.act.yaw,
      };
    } else {
      // SAS: stick drives the surfaces; add pure rate damping on top
      pd = -damp[0] * t.p; qd = -damp[1] * t.q; rd = -damp[2] * t.r;
      base = { pitch: st.pitch, roll: st.roll, yaw: st.yaw };
      dirP = dirR = dirY = true;
      this.cmdRates = { p: t.p, q: t.q, r: t.r };
    }

    // ---- inner loop: required body torque  τ = I·ω̇_des + ω × Iω
    _w.set(t.q, -t.r, -t.p);
    _wd.set(qd, -rd, -pd);
    _Iw.copy(_w).applyMatrix3(fm.inertia);
    _req0.copy(_wd).applyMatrix3(fm.inertia);                 // what the wanted angular acceleration costs
    _gy.copy(_w).cross(_Iw);                                  // gyroscopic coupling
    _req.copy(_req0).add(_gy);

    // control effectiveness ∂τ/∂u by finite differences of the real aero model
    const u0 = { pitch: base.pitch, roll: base.roll, yaw: base.yaw };
    this.modelTorque(u0, _t0);
    for (let i = 0; i < 3; i++) {
      const k = AX[i], h = u0[k] > 0.9 ? -0.05 : 0.05;
      const u = { ...u0, [k]: u0[k] + h };
      this.modelTorque(u, _ti);
      this.B[0][i] = (_ti.x - _t0.x) / h;
      this.B[1][i] = (_ti.y - _t0.y) / h;
      this.B[2][i] = (_ti.z - _t0.z) / h;
    }
    if (this.groundMode) {
      // pitch only: SISO inversion on the pitch column; roll/yaw stay with the pilot (wheels)
      const b = this.B[0][0];
      this.emit(clamp(u0.pitch + (Math.abs(b) > 1e-6 ? (_req.x - _t0.x) / b : 0), -1, 1), st.roll, st.yaw, dt);
      return;
    }
    const dirs = [dirP, dirR, dirY];
    const pid = D.inner.kind === 'pid' && this.law === 'NORMAL' && !this.recovering;
    if (pid) {
      // Classical: one rate loop per axis, proportional + integral. The gain I/B is right at one
      // dynamic pressure only; "scheduling" rescales it with q̄, a fixed gain is too hot fast and too lazy slow.
      const sched = D.inner.sched ? 1 : (t.airspeed * t.airspeed) / (this.vDesign * this.vDesign);
      if (!this._uI) this._uI = { pitch: fm.act.pitch, roll: fm.act.roll, yaw: fm.act.yaw };
      const need = [_req0.x, _req0.z, _req0.y], eff = [this.B[0][0], this.B[2][1], this.B[1][2]];
      const out = [0, 0, 0];
      for (let i = 0; i < 3; i++) {
        const k = AX[i], b = Math.abs(eff[i]) > 1e-6 ? eff[i] : 1e-6 * (Math.sign(eff[i]) || 1);
        const du = clamp((sched * need[i]) / b, -2, 2);
        if (dirs[i]) { out[i] = clamp(u0[k] + du, -1, 1); this._uI[k] = fm.act[k]; continue; }
        const raw = this._uI[k] + du;
        out[i] = clamp(raw, -1, 1);
        if (raw === out[i] || Math.sign(du) !== Math.sign(raw)) this._uI[k] = clamp(this._uI[k] + D.inner.ki * du * dt, -1, 1);     // anti-windup
      }
      this.emit(out[0], out[1], out[2], dt);
      return;
    }
    this._uI = null;
    // NDI: solve B·Δu = e. A closed axis wants its torque to BE the requirement; a direct axis only adds its damping.
    const e = [
      dirP ? _req0.x : _req.x - _t0.x,
      dirY ? _req0.y : _req.y - _t0.y,
      dirR ? _req0.z : _req.z - _t0.z,
    ];
    const du = dls(this.B, e);
    const u = { pitch: clamp(u0.pitch + du[0], -1, 1), roll: clamp(u0.roll + du[1], -1, 1), yaw: clamp(u0.yaw + du[2], -1, 1) };
    // Constrained allocation: the linear B is only valid near u0. When an axis saturates —
    // or the surface is past its own stall, where more deflection gives LESS moment
    // (control reversal) — search that axis of the real model for the deflection whose
    // moment comes closest to the requirement: a 1-D constrained optimisation per tick.
    const want = [_req.x, _req.z, _req.y];       // required torque on the row each axis drives
    for (let i = 0; i < 3; i++) {
      const k = AX[i];
      if (dirs[i] || Math.abs(u[k]) < 0.97) continue;
      const row = i === 0 ? 'x' : i === 1 ? 'z' : 'y';
      let best = u[k], bestErr = Infinity;
      for (let j = 0; j <= 10; j++) {
        const trial = { ...u, [k]: -1 + j * 0.2 };
        this.modelTorque(trial, _ti);
        const err = Math.abs(want[i] - _ti[row]);
        if (err < bestErr) { bestErr = err; best = trial[k]; }
      }
      u[k] = best;
    }
    this.emit(u.pitch, u.roll, u.yaw, dt);
  }

  /** The computer's output on its way to the actuators: an optional transport delay. */
  emit(pitch, roll, yaw, dt) {
    const cmd = this.fm.cmd, n = Math.round(this.design.plant.delay / Math.max(dt, 1e-4));
    if (n <= 0) { cmd.pitch = pitch; cmd.roll = roll; cmd.yaw = yaw; this._buf.length = 0; return; }
    this._buf.push(pitch, roll, yaw);
    while (this._buf.length > 3 * (n + 1)) this._buf.splice(0, 3);
    cmd.pitch = this._buf[0]; cmd.roll = this._buf[1]; cmd.yaw = this._buf[2];
  }

  /**
   * Sensor failures the laws cannot see for themselves. With `monitor` a second source is compared
   * and the computer steps down when they disagree; without it, it believes the broken one.
   */
  faults(t, dt) {
    const pl = this.design.plant;
    this.sensedAirspeed = null;
    if (pl.fault === 'none') { this._faultT = 0; this._disagree = 0; return; }
    this._faultT += dt;
    let bad = false;
    if (pl.fault === 'alpha') {                 // the vane is stuck near the stall reading
      const stuck = this.alphaMax0 + 0.1;
      bad = Math.abs(stuck - t.aoa) > 0.09;
      t.aoa = stuck;
    } else if (pl.fault === 'pitot') {          // icing: the indicated speed bleeds away
      const k = Math.max(0.3, 1 - this._faultT / 6);
      bad = k < 0.85;
      t.airspeed *= k;
      this.sensedAirspeed = t.airspeed;
    }
    this._disagree = bad && pl.monitor ? this._disagree + dt : 0;
    if (this._disagree > 0.6) this.degrade('sensor');
  }
}
