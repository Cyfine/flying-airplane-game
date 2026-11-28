// Coupled rigid + elastic trace. `node tools/ael-trace.mjs id [secs] [law]`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -1e4, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -1e4, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const T = byId(process.argv[2]), secs = Number(process.argv[3] ?? 3), dt = 1 / 120;
const fm = new FlightModel(w, {}, T);
fm.reset(new Vector3(0, Math.max(30, T.start.agl), 0), 0, T.start.speed, T.start.throttle ?? 0.5); fm.elastic.on = process.env.AEL !== '0'; fm.fcs.setLaw(process.argv[4] ?? 'DIRECT');
const [eL, eR] = fm.surfaces.filter((s) => s.el).map((s) => s.el);
for (let t = 0, n = 0; t < secs; t += dt, n++) {
  const p0 = fm.pos.clone(), v0 = fm.vel.clone(), q0 = fm.quat.clone();
  fm.step(dt);
  if (process.env.HOLD && t < Number(process.env.HOLD)) { fm.quat.copy(q0); fm.angVel.set(0, 0, 0); fm.vel.copy(v0); fm.pos.copy(p0); }
  if (process.env.FREEZE === 'rot') { fm.quat.copy(q0); fm.angVel.set(0, 0, 0); }
  if (process.env.FREEZE === 'trans') { fm.vel.copy(v0); fm.pos.copy(p0).addScaledVector(v0, dt); }
  const T_ = fm.telemetry;
  if (n % 6 === 0) console.log(`t ${t.toFixed(2)} hL ${(eL.h * 100).toFixed(0).padStart(5)} hR ${(eR.h * 100).toFixed(0).padStart(5)} θL ${(eL.th * 57.3).toFixed(1).padStart(5)} q ${(T_.q * 57.3).toFixed(0).padStart(4)} p ${(T_.p * 57.3).toFixed(0).padStart(4)} α ${(T_.alpha * 57.3).toFixed(1).padStart(5)} V ${T_.airspeed.toFixed(1)} nz ${T_.g.toFixed(2)} Lr ${eL.Lr.toFixed(0)} lag ${eL.lag.toFixed(0)} aN ${eL.aN?.toFixed(1)} ḣ ${eL.hd.toFixed(2)} vy ${fm.vel.y.toFixed(2)}`);
}
