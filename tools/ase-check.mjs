// Aeroservoelastic check: same speed, computer on vs off. `node tools/ase-check.mjs id k`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -30000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -30000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const [id, k = 0.6] = [process.argv[2], Number(process.argv[3] ?? 0.6)], T = byId(id), dt = 1 / 120;
for (const law of ['DIRECT', 'NORMAL']) for (const notch of [false, true]) for (const noise of [false, true]) {
  if (law === 'DIRECT' && (notch || noise)) continue;
  const fm = new FlightModel(w, {}, T); const V = (T.vne ?? 100) * k;
  fm.reset(new Vector3(0, 1000, 0), 0, V, 0.5); fm.elastic.on = true; fm.fcs.setLaw(law); fm.fcs.sensor.notch = notch; fm.fcs.sensor.noise = noise; if (process.env.MODEL) fm.fcs.setModel(process.env.MODEL);
  for (const s of fm.surfaces) if (s.el) s.el.hd = 0.05;
  let a = 0, act = 0, n = 0, prev = { ...fm.cmd }, hd = 0;
  for (let t = 0; t < 3; t += dt) {
    fm.vel.setLength(V); fm.step(dt);
    if (t > 1.5) {
      a = Math.max(a, Math.abs(fm.elastic.tip.h)); hd = Math.max(hd, ...fm.surfaces.filter((x) => x.el).map((x) => Math.abs(x.el.hd)));
      act += Math.abs(fm.cmd.pitch - prev.pitch) + Math.abs(fm.cmd.roll - prev.roll); n++;
    }
    prev = { ...fm.cmd };
  }
  console.log(`${id} ${k}·V_NE ${law.padEnd(6)} notch ${notch ? 'on ' : 'off'} noise ${noise ? 'on ' : 'off'}  wing |ḣ| ${(hd * 100).toFixed(1)} cm/s  |h| ${(a * 100).toFixed(1)} cm  surface chatter ${(act / Math.max(1, n) * 1000).toFixed(1)} ‰/step`);
}
