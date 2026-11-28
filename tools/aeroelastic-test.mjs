// Flutter / divergence / aileron-reversal speeds vs V_NE. `node tools/aeroelastic-test.mjs [ids…]`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { AIRCRAFT, byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -30000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -30000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const dt = 1 / 120, ids = process.argv.slice(2).length ? process.argv.slice(2) : AIRCRAFT.map((t) => t.id);
for (const id of ids) {
  const T = byId(id), vne = T.vne ?? T.trimSpeed * 2.4, out = [];
  let flutter = null, diverge = null, reversal = null;
  for (const k of [0.6, 0.8, 1.0, 1.15, 1.3, 1.5, 1.75, 2.0]) {
    const V = vne * k;
    // flutter/divergence: kick the tips, hands off, measure growth
    const fm = new FlightModel(w, {}, T); fm.reset(new Vector3(0, 1000, 0), 0, V, 0.5);
    fm.elastic.on = true; fm.fcs.setLaw('NORMAL');            // 1 g level: loads are what they would be in flight
    for (let t = 0; t < 1; t += dt) { fm.vel.setLength(V); fm.step(dt); }
    for (const s of fm.surfaces) if (s.el) s.el.hd = 0.05;
    let a1 = 0, a2 = 0, thMax = 0;
    const Tw = 3 / (T.aeroelastic?.fh ?? 4);                 // windows of ~3 bending periods
    for (let t = 0; t < 3 * Tw; t += dt) {
      fm.vel.setLength(V);                                   // hold the test speed (wind-tunnel style)
      fm.step(dt);
      // oscillation, not static set: watch the bending RATE, which is ~0 for a merely bent wing
      const hd = Math.max(...fm.surfaces.filter((x) => x.el).map((x) => Math.abs(x.el.hd)));
      if (t < Tw) a1 = Math.max(a1, hd); else if (t > 2 * Tw) a2 = Math.max(a2, hd);
      thMax = Math.max(thMax, Math.abs(fm.elastic.tip.th));
    }
    const growth = a2 / Math.max(1e-6, a1);
    // reversal: full right aileron at this speed, rigid vs elastic roll rate
    const roll = (el) => { const f = new FlightModel(w, {}, T); f.reset(new Vector3(0, 1000, 0), 0, V, 0.5); f.elastic.on = el; f.fcs.setLaw('DIRECT');
      let p = 0; for (let t = 0; t < 0.6; t += dt) { f.vel.setLength(V); f.input.roll = 1; f.step(dt); p = f.telemetry.p; } return p; };
    const pr = roll(false), pe = roll(true), eff = pe / (pr || 1e-9);
    out.push(`${k.toFixed(2)}·V_NE growth ${growth.toFixed(2)} θmax ${(thMax * 57.3).toFixed(1)}° roll eff ${(eff * 100).toFixed(0)}%`);
    if (flutter == null && growth > 1.3 && a2 > 0.05) flutter = k;
    if (diverge == null && thMax > 0.25) diverge = k;
    if (reversal == null && eff < 0) reversal = k;
  }
  console.log(`${id.padEnd(11)} f_h ${byId(id).aeroelastic?.fh ?? 4} Hz f_θ ${new FlightModel(w, {}, T).elastic.ft.toFixed(1)} Hz · flutter ${flutter ?? '>2'}·V_NE  divergence ${diverge ?? '>2'}·V_NE  reversal ${reversal ?? '>2'}·V_NE`);
  if (process.env.V) console.log('   ' + out.join('\n   '));
}
