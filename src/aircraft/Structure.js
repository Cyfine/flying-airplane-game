import { Vector3 } from 'three';
import { PHYSICS } from '../config.js';

/**
 * Structural loads on every lifting surface, read off the V-n diagram:
 *
 *   allowable pressure  p_lim = n_limit · W / S_wing    (the wing at limit load)
 *   surface limit load  L_i   = p_lim · A_i · k         (k = 1.15 wings, 1.6 tails/canards)
 *   load ratio          r_i   = |F_i| / L_i
 *
 *   r < 1          elastic — only fatigue accumulates above 25 % (Palmgren–Miner, S-N slope m = 3)
 *   1 ≤ r < 1.5    yield: permanent set. The surface keeps a washout twist ∝ the worst overload,
 *                  so a wing bent in one rolling pull flies crooked for the rest of the flight
 *   r ≥ 1.5        ultimate load (FAR 25.303 safety factor 1.5): the part fails
 *   V > V_NE       flutter: aero-elastic oscillation grows until a tail surface lets go
 *
 * Fatigue cracks lower the strength of a surface (up to −55 %), so a tired wing yields and
 * fails at loads it used to shrug off. Modes: 'off' (loads shown only), 'real', 'fatigue'.
 */
const _f = new Vector3(), _n = new Vector3();
const FATIGUE_LIFE = 45;    // s spent AT limit load to reach Miner's D = 1 (game-compressed)

export class Structure {
  constructor(fm) {
    this.fm = fm;
    this.mode = 'off';
    this.flutter = 0;
    this.worst = { r: 0, name: '' };
  }

  configure() {
    const fm = this.fm, type = fm.type;
    const W = fm.mass * PHYSICS.gravity;
    const pLim = (type.maxG ?? 5) * W / fm.perf.S * (type.structure?.factor ?? 1);
    for (const s of fm.surfaces) s.limit = pLim * s.area * (s.isWing ? 1.15 : 1.6);
    this.vne = type.vne ?? type.trimSpeed * 2.4;
    this.reset();
  }

  reset() {
    for (const s of this.fm.surfaces) { s.twist = 0; s.yield = 0; s.fatigue = 0; s.loss = 0; s.load = 0; }
    this.flutter = 0;
    this.worst = { r: 0, name: '' };
    this.maxFatigue = 0;
  }

  /** Strength left after fatigue cracking (1 = new). */
  strength(s) { return 1 - 0.55 * Math.min(1, s.fatigue); }

  update(dt) {
    const fm = this.fm;
    if (fm.state === 'crashed') return;
    const live = this.mode !== 'off', ev = fm.events;
    let worst = 0, worstName = '', maxD = 0;
    for (const s of fm.surfaces) {
      if (!fm.parts[s.part].attached) { s.load = 0; continue; }
      const F = _f.copy(s.force).length();
      const k = this.strength(s);
      const r = F / s.limit;
      s.load = r / k;                                   // fraction of what this surface can take now
      if (s.load > worst) { worst = s.load; worstName = s.name; }
      if (this.mode === 'fatigue') s.fatigue += dt * Math.pow(Math.max(0, r - 0.25) / 0.75, 3) / FATIGUE_LIFE;   // S-N slope m = 3 (game), endurance limit 25 %
      maxD = Math.max(maxD, s.fatigue);
      if (!live) continue;
      if (s.load >= 1.5) {                              // ultimate: it goes
        ev.structure?.('fail', s.part, s.name);
        fm.detach(s.part);
        continue;
      }
      if (s.load > 1 && s.load - 1 > s.yield) {         // yield: permanent set, never springs back
        const first = s.yield === 0;
        s.yield = s.load - 1;
        const sign = Math.sign(_n.copy(s.normal).applyQuaternion(fm.quat).dot(s.force)) || 1;
        s.twist = -sign * 0.12 * s.yield;               // bent up under load → washout (and vice versa)
        if (first) ev.structure?.('yield', s.part, s.name);
      }
    }
    this.worst = { r: worst, name: worstName };
    this.maxFatigue = maxD;

    // flutter above V_NE: energy builds with the overspeed, bleeds off below it
    const eas = fm.telemetry.airspeed * Math.sqrt(fm.telemetry.rho / 1.225);   // flutter scales with dynamic pressure
    this.eas = eas;
    const over = eas / this.vne - 1;
    if (live && over > 0 && !fm.telemetry.onGround && !fm.elastic.on) {   // with aeroelastics on, flutter is the real thing
      const was = this.flutter;
      this.flutter += over * dt * 9;
      if (was === 0) ev.structure?.('flutter');
      const a = Math.min(1, this.flutter) * (0.6 + over * 4);
      fm.angVel.x += (Math.random() - 0.5) * a * 0.6;  // buzz you can feel
      fm.angVel.z += (Math.random() - 0.5) * a * 0.6;
      if (this.flutter > 1) {
        const tail = fm.surfaces.filter((s) => !s.isWing && fm.parts[s.part].attached && s.part !== 'fuselage');
        const victim = tail.length ? tail[Math.floor(Math.random() * tail.length)] : fm.surfaces.find((s) => fm.parts[s.part].attached && s.part !== 'fuselage');
        if (victim) { ev.structure?.('fail', victim.part, victim.name); fm.detach(victim.part); }
        this.flutter = 0.35;
      }
    } else this.flutter = Math.max(0, this.flutter - dt * 0.6);
  }
}
