// Takeoff from rest: seaplane on water, others on flat ground. `node tools/takeoff-test.mjs`
import { Vector3, Euler } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';

function run(id, onWater) {
  const w = { iceFactor: 0, groundHeight: () => (onWater ? -40 : 0), groundNormal: (x, z, o) => o.set(0, 1, 0),
    waterHeight: () => (onWater ? 0 : -100), forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
  const ev = { crash: () => console.log('   CRASH', fm.crashReason), partLost: (n) => console.log('   lost', n), touchdown: () => {} };
  const fm = new FlightModel(w, ev, byId(id));
  if (process.env.MODEL) fm.fcs.setModel(process.env.MODEL);
  // drop from 1 m and let it settle
  const minY = Math.min(...fm.probes.map((p) => p.pos.y));
  fm.reset(new Vector3(0, -minY + 0.3, 0), 0, 0, 0);
  const dt = 1 / 120;
  let t = 0, liftoff = null, settled = null;
  let line = '';
  while (t < 60 && fm.state !== 'crashed') {
    if (t < 4) fm.input.throttleDelta = 0;
    else fm.input.throttleDelta = 1;
    const V = fm.telemetry.airspeed;
    const rotate = byId(id).trimSpeed * 0.95;
    fm.input.pitch = V > rotate && fm.telemetry.agl < 20 ? 0.45 : 0;
    // an aircraft that starts in DIRECT has nobody but the pilot to keep it straight: at full power a
    // propeller pulls left (torque, P-factor, slipstream), so the test pilot holds wings level and heading
    if (fm.fcs.law === 'DIRECT') {
      fm.input.roll = Math.max(-1, Math.min(1, -2 * fm.telemetry.bank - 0.4 * fm.telemetry.p));
      fm.input.yaw = Math.max(-1, Math.min(1, -2.5 * fm.telemetry.r));
    }
    fm.step(dt); t += dt;
    if (t > 3.9 && settled == null) { const e = new Euler().setFromQuaternion(fm.quat, 'YXZ'); settled = `rest pitch ${(e.x * 57.3).toFixed(1)}° y ${fm.pos.y.toFixed(2)} onGround ${fm.telemetry.onGround} wet ${fm.telemetry.inWater}`; }
    if (liftoff == null && t > 4 && !fm.telemetry.onGround && !fm.telemetry.inWater && fm.telemetry.agl > 3) liftoff = { t: t - 4, v: V, dist: -fm.pos.z };
    if (Math.abs(t % 3) < dt) line += ` | t${t.toFixed(0)} V${V.toFixed(0)} agl${fm.telemetry.agl.toFixed(1)}`;
    if (liftoff && t - 4 > liftoff.t + 8) break;
  }
  console.log(id.padEnd(10), settled, '\n   ', liftoff ? `LIFTOFF after ${liftoff.t.toFixed(1)}s at ${(liftoff.v * 3.6).toFixed(0)} km/h, roll ${liftoff.dist.toFixed(0)} m` : 'no liftoff', '\n   ', line);
}
run('trainer', false);
run('aerobatic', false);
run('jet', false);
run('seaplane', true);
run('glider', false);
run('x29', false);
