// Quick tuning readout per type: CG, static margin, trim at trim speed. `node tools/quick.mjs id...`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -30000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -30000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
for (const id of process.argv.slice(2)) {
  const T = byId(id), fm = new FlightModel(w, {}, T);
  const alt = id === 'u2' ? 19000 : 1000, V = id === 'u2' ? 190 : T.trimSpeed;
  fm.reset(new Vector3(0, alt, 0), 0, V, 0.7);
  fm.trim = fm.solveTrim(V);
  fm.analyze();
  const st = fm.stability;
  // fly 6 s hands-off in the type's default law
  const a0 = fm.telemetry.aoa; let maxR = 0;
  for (let t = 0; t < 6; t += 1 / 120) { fm.step(1 / 120); maxR = Math.max(maxR, Math.hypot(fm.telemetry.p, fm.telemetry.q, fm.telemetry.r)); }
  console.log(`${id.padEnd(11)} cg.z ${fm.cg.z.toFixed(2)}  margin ${(st.margin).toFixed(2)} m (${(st.marginMac * 100).toFixed(0)}% MAC)  ${st.unstable ? 'T2 ' + st.t2.toFixed(2) + 's' : 'zeta ' + (st.zeta ?? 0).toFixed(2)}  trim ${fm.trim.toFixed(2)}  α0 ${(a0 * 57.3).toFixed(1)}°  after 6s: V ${fm.telemetry.airspeed.toFixed(0)} α ${(fm.telemetry.aoa * 57.3).toFixed(1)}° γ ${(fm.telemetry.gamma * 57.3).toFixed(0)}° |ω|max ${(maxR * 57.3).toFixed(0)}  law ${fm.fcs.law}`);
}
