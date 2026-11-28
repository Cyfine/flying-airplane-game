import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => 0, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => 0, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const T = byId('gossamer'), dt = 1 / 120;
for (const [ael, law, agl] of [[false,'NORMAL',4],[true,'NORMAL',4],[true,'DIRECT',4],[true,'NORMAL',40],[true,'DIRECT',40]]) {
  const fm = new FlightModel(w, {}, T);
  fm.reset(new Vector3(0, agl, 0), 0, 6.5, 0.9); fm.elastic.on = ael; fm.fcs.setLaw(law); fm.controls.throttle = 0.9;
  let hmin = 1e9, hmax = -1e9, vmin = 99, vmax = 0, qmax = 0;
  for (let t = 0; t < 5; t += dt) { fm.step(dt); if (t > 0.5) { const e = fm.surfaces[0].el; hmin = Math.min(hmin, e.h); hmax = Math.max(hmax, e.h); vmin = Math.min(vmin, fm.telemetry.airspeed); vmax = Math.max(vmax, fm.telemetry.airspeed); qmax = Math.max(qmax, Math.abs(fm.telemetry.q)); } }
  console.log(`ael ${ael} ${law} agl0 ${agl} → h ${(hmin*100).toFixed(0)}..${(hmax*100).toFixed(0)} cm  V ${vmin.toFixed(1)}..${vmax.toFixed(1)}  |q|max ${(qmax*57.3).toFixed(0)}°/s  alt ${fm.pos.y.toFixed(1)} state ${fm.state}`);
}
