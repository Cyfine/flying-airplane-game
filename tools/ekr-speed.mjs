// Ekranoplan performance: max level speed in ground effect (height pinned) and out of it; climb.
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const id = process.argv[2] ?? 'ekranoplan', T = byId(id), dt = 1 / 120;
const w = { iceFactor: 0, groundHeight: () => -50, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => 0, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
function level(h, secs = 120) {
  const fm = new FlightModel(w, {}, T); fm.reset(new Vector3(0, h, 0), 0, 120, 1); fm.fcs.setLaw('NORMAL');
  for (let t = 0; t < secs; t += dt) { fm.controls.throttle = 1; fm.step(dt); fm.pos.y = h; fm.vel.y = 0; }
  return fm;
}
for (const h of [5, 8, 15, 30, 300]) { const fm = level(h); console.log(`pinned at ${String(h).padStart(3)} m: V ${fm.telemetry.airspeed.toFixed(0)} m/s (${(fm.telemetry.airspeed * 3.6).toFixed(0)} km/h)  thrust ${(fm.telemetry.thrust / 1e3).toFixed(0)} kN  fuel left ${fm.fuel.toFixed(0)}%`); }
const fm = new FlightModel(w, {}, T); fm.reset(new Vector3(0, 300, 0), 0, 110, 1); fm.fcs.setLaw('NORMAL');
const tAlt = [];
for (let t = 0, n = 0; t < 240; t += dt, n++) { fm.controls.throttle = 1; fm.input.pitch = fm.telemetry.airspeed > 100 ? 0.3 : (fm.telemetry.airspeed < 90 ? -0.3 : 0); fm.step(dt); if (n % 3600 === 0) tAlt.push(`${(t).toFixed(0)}s:${fm.pos.y.toFixed(0)}m@${fm.telemetry.airspeed.toFixed(0)}`); }
console.log('full-power climb from 300 m (≈100 m/s):', tAlt.join('  '), ` end ${fm.pos.y.toFixed(0)} m, fuel ${fm.fuel.toFixed(0)}%`);
