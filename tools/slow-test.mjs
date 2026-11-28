// Slow-flight comparison: hold altitude with elevator while decelerating at idle; log AoA, required C_L, sink.
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -5000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -6000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
for (const id of ['trainer', 'glider', 'jet']) {
  const fm = new FlightModel(w, {}, byId(id));
  const S = fm.surfaces.filter((s) => s.name.startsWith('wing') || s.name.startsWith('elevon')).reduce((a, s) => a + s.area, 0);
  fm.reset(new Vector3(0, 3000, 0), 0, fm.type.trimSpeed * 1.1, 0);
  fm.assist = false;
  let t = 0, stallV = null; const out = [];
  while (t < 90) {
    const q = fm.angVel.clone().applyQuaternion(fm.quat.clone().invert()).x;
    fm.input.throttleDelta = -1;
    fm.input.pitch = Math.max(-1, Math.min(1, (0 - fm.vel.y) * 0.15 - q * 1.2 + (fm.input.pitch ?? 0) * 0.9));
    fm.step(1 / 120); t += 1 / 120;
    const tm = fm.telemetry;
    if (Math.abs(t % 3) < 1 / 120) out.push(`V${(tm.airspeed * 3.6).toFixed(0)} α${(tm.aoa * 57.3).toFixed(0)}° sink${(-tm.vs).toFixed(1)} stick${fm.controls.pitch.toFixed(2)}`);
    if (!stallV && tm.stall) { stallV = tm.airspeed; break; }
    if (fm.controls.pitch > 0.98 && tm.vs < -3 && !stallV) { stallV = -tm.airspeed; break; }
  }
  console.log(id, `W/S=${(fm.mass * 9.81 / S).toFixed(0)} N/m²`, stallV > 0 ? `STALL at ${(stallV * 3.6).toFixed(0)} km/h` : stallV < 0 ? `out of elevator at ${(-stallV * 3.6).toFixed(0)} km/h (sinking, no stall)` : 'none', '\n  ', out.slice(-6).join(' | '));
}
