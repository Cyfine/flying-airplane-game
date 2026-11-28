import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -5000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -6000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
for (const id of ['trainer', 'jet', 'x29']) {
  const fm = new FlightModel(w, {}, byId(id)); fm.reset(new Vector3(0, 500, 0), 0, fm.type.trimSpeed * 1.3, 1.0);
  let he0; for (let i = 0; i < 600; i++) { fm.step(1 / 120); if (i === 239) he0 = fm.pos.y + fm.telemetry.airspeed ** 2 / 19.62; }
  const he1 = fm.pos.y + fm.telemetry.airspeed ** 2 / 19.62;
  console.log(id, 'Ps telemetry', fm.telemetry.ps.toFixed(1), 'm/s · measured dHe/dt', ((he1 - he0) / 3).toFixed(1), 'm/s · thrust', (fm.telemetry.thrust / 1000).toFixed(1), 'kN drag', (fm.telemetry.drag / 1000).toFixed(1), 'kN');
}
