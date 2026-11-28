// Which knob makes the oscillation? `node tools/osc-diag.mjs id k`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -30000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -30000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const [id, k] = [process.argv[2], Number(process.argv[3] ?? 0.9)], T0 = byId(id), dt = 1 / 120, D = 57.3;
for (const law of ['NORMAL', 'DIRECT']) for (const gyro of [true, false]) for (const ael of [true, false]) {
  const T = gyro ? T0 : { ...T0, engine: { ...T0.engine, rotary: 0, torque: 0 } };
  const fm = new FlightModel(w, {}, T), V = T.vne * k;
  fm.reset(new Vector3(0, 1000, 0), 0, V, 0.5); fm.elastic.on = ael; fm.fcs.setLaw(law);
  let hdMax = 0, pMax = 0, qMax = 0, cross = 0, prev = 0, cmdAct = 0;
  const pc = { ...fm.cmd };
  for (let t = 0; t < 4; t += dt) {
    fm.vel.setLength(V); fm.step(dt);
    if (t > 2) {
      const e = fm.surfaces.find((s) => s.el)?.el;
      hdMax = Math.max(hdMax, Math.abs(e?.hd ?? 0)); pMax = Math.max(pMax, Math.abs(fm.telemetry.p)); qMax = Math.max(qMax, Math.abs(fm.telemetry.q));
      const sig = fm.telemetry.q; if (Math.sign(sig) !== Math.sign(prev)) cross++; prev = sig;
      cmdAct += Math.abs(fm.cmd.pitch - pc.pitch) + Math.abs(fm.cmd.roll - pc.roll);
    }
    Object.assign(pc, fm.cmd);
  }
  console.log(`${law.padEnd(6)} gyro ${gyro ? 'on ' : 'off'} ael ${ael ? 'on ' : 'off'} · wing ḣ ${(hdMax * 100).toFixed(0).padStart(4)} cm/s · |p| ${(pMax * D).toFixed(1).padStart(5)} |q| ${(qMax * D).toFixed(1).padStart(5)} °/s · q osc ${(cross / 2 / 2).toFixed(1)} Hz · cmd activity ${cmdAct.toFixed(2)}`);
}
