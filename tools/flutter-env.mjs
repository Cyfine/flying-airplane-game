// Bending-rate envelope after a kick, speed held. `node tools/flutter-env.mjs id k [law] [secs]`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -1e4, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -1e4, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const T = byId(process.argv[2]), k = Number(process.argv[3]), V = T.vne * k, dt = 1 / 120, secs = Number(process.argv[5] ?? 10);
const fm = new FlightModel(w, {}, T); fm.reset(new Vector3(0, 1000, 0), 0, V, 0.5); fm.elastic.on = true; fm.fcs.setLaw(process.argv[4] ?? 'NORMAL');
for (let t = 0; t < 1; t += dt) { fm.vel.setLength(V); fm.step(dt); }
for (const s of fm.surfaces) if (s.el) s.el.hd = 0.05;
let env = 0; const line = [];
for (let t = 0, n = 1; t < secs; t += dt, n++) {
  fm.vel.setLength(V); fm.step(dt);
  env = Math.max(env, ...fm.surfaces.filter((x) => x.el).map((x) => Math.abs(x.el.hd)));
  if (n % 120 === 0) { line.push((env * 100).toFixed(1)); env = 0; }
}
console.log(`${T.id} ${k}·V_NE ${process.argv[4] ?? 'NORMAL'}: ḣ envelope per s (cm/s): ${line.join(' ')} | q ${(fm.telemetry.q * 57.3).toFixed(1)}`);
