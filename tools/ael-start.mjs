// Start a type with aeroelastic on and trace the wing states: `node tools/ael-start.mjs id [secs]`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => 0, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => 0, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const T = byId(process.argv[2]), secs = Number(process.argv[3] ?? 3), dt = 1 / 120;
const fm = new FlightModel(w, {}, T);
fm.structure.mode = process.env.STRUCT ?? 'real';
const st = T.start;
fm.reset(new Vector3(0, st.agl, 0), 0, st.speed, st.throttle ?? 0.5); fm.elastic.on = process.env.AEL !== '0'; fm.elastic.reset?.(); fm.events.structure = (...a) => console.log('STRUCT', ...a);
const wings = fm.surfaces.filter((s) => s.el);
for (const s of wings) { const e = s.el; console.log(s.name, `m ${e.m.toFixed(2)} I ${e.I.toExponential(2)} kt ${e.kt.toFixed(1)} kh ${e.kh.toFixed(1)} ft ${e.ft.toFixed(1)}Hz a ${e.a.toFixed(3)} xth ${(e.S / e.m).toFixed(3)} y ${e.y}`); }
for (let t = 0, n = 0; t < secs; t += dt, n++) {
  fm.step(dt);
  if (n % 6 === 0) { const e = wings[0].el; console.log(`t ${t.toFixed(2)} V ${fm.telemetry.airspeed.toFixed(1)} agl ${fm.pos.y.toFixed(1)} st ${fm.state} worst ${fm.structure.worst.r.toFixed(2)} h ${(e.h * 100).toFixed(1)}cm θ ${(e.th * 57.3).toFixed(2)}° L ${(e.Lr ?? 0).toFixed(0)} broken ${fm.structure.failed?.size ?? JSON.stringify(Object.keys(fm.structure.broken ?? {}))}`); }
}
