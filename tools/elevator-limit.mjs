// Static check: with FULL aft stick, which AoA balances the pitching moment, and what level-flight speed does that allow?
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -5000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -6000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const X = new Vector3(1, 0, 0);
for (const id of ['trainer', 'glider', 'aerobatic', 'seaplane', 'jet']) {
  const fm = new FlightModel(w, {}, byId(id));
  const V = 60, W = fm.mass * 9.81;
  const ev = (a, stick) => {
    fm.quat.setFromAxisAngle(X, a); fm.vel.set(0, 0, -V); fm.angVel.set(0, 0, 0);
    fm.controls.pitch = stick; fm.controls.roll = fm.controls.yaw = 0; fm._calm = true; fm.telemetry.agl = 1e4;
    fm._force.set(0, 0, 0); fm._torque.set(0, 0, 0); fm.applyAerodynamics();
    return { M: fm._torque.x, L: fm._force.y };
  };
  let lo = -0.2, hi = 0.8;
  const s0 = Math.sign(ev(lo, 1).M);
  for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (Math.sign(ev(m, 1).M) === s0) lo = m; else hi = m; }
  const aMax = (lo + hi) / 2, L = ev(aMax, 1).L;
  const vMin = V * Math.sqrt(W / L);
  const stallA = fm.surfaces[0].stall - fm.surfaces[0].incidence;
  console.log(`${id.padEnd(10)} full-stick trimmed AoA ${(aMax * 57.3).toFixed(1).padStart(5)}°  wing stall AoA ${(stallA * 57.3).toFixed(1).padStart(5)}°  → slowest level flight ${(vMin * 3.6).toFixed(0)} km/h  ${aMax < stallA - 0.01 ? '(elevator-limited: can\'t reach stall)' : '(can reach stall)'}`);
}
