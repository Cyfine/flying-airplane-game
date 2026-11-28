// Wing strips alone: freeze the rigid body each step. `node tools/ael-frozen.mjs id V [secs]`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -1e4, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -1e4, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const T = byId(process.argv[2]), V = Number(process.argv[3]), secs = Number(process.argv[4] ?? 4), dt = 1 / 120;
const fm = new FlightModel(w, {}, T);
fm.reset(new Vector3(0, 500, 0), 0, V, 0.5); fm.elastic.on = true; fm.fcs.setLaw('DIRECT');
const p0 = fm.pos.clone(), v0 = fm.vel.clone(), q0 = fm.quat.clone();
const e = fm.surfaces[0].el; let env = 0; const line = [];
for (let t = 0, n = 0; t < secs; t += dt, n++) {
  fm.pos.copy(p0); fm.vel.copy(v0); fm.quat.copy(q0); fm.angVel.set(0, 0, 0);
  fm.step(dt);
  if (n === 120) for (const s of fm.surfaces) if (s.el) s.el.hd += 0.3;
  env = Math.max(env, Math.abs(e.hd)); if (n % 120 === 119) { line.push((env * 100).toFixed(0)); env = 0; }
  if (process.env.V && n % 12 === 0) console.log(`t ${t.toFixed(1)} h ${(e.h * 100).toFixed(1)} ḣ ${(e.hd * 100).toFixed(0)} θ ${(e.th * 57.3).toFixed(2)}° Lr ${e.Lr.toFixed(0)} lag ${e.lag.toFixed(0)} α_r ${(e.alphaR*57.3).toFixed(1)}`);
}
console.log(`${process.argv[2]} V ${V} (${(V / T.vne).toFixed(2)}·V_NE) frozen body, ḣ env/s cm/s: ${line.join(' ')}`);
