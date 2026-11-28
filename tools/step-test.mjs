// Pitch step response (assist OFF): short-period character at low and high speed.
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -5000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -6000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
for (const id of ['trainer', 'aerobatic', 'jet']) {
  for (const k of [1.0, 2.0]) {
    const fm = new FlightModel(w, {}, byId(id));
    const V = fm.type.trimSpeed * k;
    fm.reset(new Vector3(0, 3000, 0), 0, V, 0.5); fm.assist = false;
    const qs = [], gs = [];
    for (let i = 0; i < 120 * 3; i++) {
      fm.input.pitch = 0.15;
      fm.step(1 / 120);
      qs.push(fm.angVel.clone().applyQuaternion(fm.quat.clone().invert()).x * 57.3); gs.push(fm.telemetry.g);
    }
    const peak = Math.max(...qs), tPeak = qs.indexOf(peak) / 120, fin = qs[qs.length - 1];
    const t63 = qs.findIndex((q) => q > 0.63 * fin) / 120;
    console.log(`${id.padEnd(9)} V=${(V * 3.6).toFixed(0).padStart(4)}km/h  stick 0.15 → peak q ${peak.toFixed(1).padStart(5)}°/s at ${tPeak.toFixed(2)}s, steady ${fin.toFixed(1).padStart(5)}°/s, overshoot ${(peak / Math.max(0.01, fin)).toFixed(2)}, t63 ${t63.toFixed(2)}s, peak G ${Math.max(...gs).toFixed(1)}`);
  }
}
