// Hands-off trace: `node tools/trace.mjs id [secs] [throttle] [alt]`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -30000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -30000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const [id, secs = 8, thr = 0.8, alt = 1000] = [process.argv[2], ...process.argv.slice(3).map(Number)];
const T = byId(id), fm = new FlightModel(w, {}, T), D = 57.3;
if (process.env.PEDAL) fm.input.throttleDelta = 1;
fm.reset(new Vector3(0, alt, 0), 0, T.start.speed, thr);
for (let i = 0; i <= secs * 120; i++) {
  if (i % 60 === 0) { const t = fm.telemetry; console.log(`${(i / 120).toFixed(1)}s V ${t.airspeed.toFixed(1)} α ${(t.aoa * D).toFixed(1)} β ${(t.slip * D).toFixed(1)} φ ${(t.bank * D).toFixed(0)} θ ${(t.pitch * D).toFixed(0)} γ ${(t.gamma * D).toFixed(0)} p ${(t.p * D).toFixed(0)} q ${(t.q * D).toFixed(0)} r ${(t.r * D).toFixed(0)} thrust ${t.thrust.toFixed(0)} ${fm.state}`); }
  fm.step(1 / 120);
}
