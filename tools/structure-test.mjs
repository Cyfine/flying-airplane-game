// Structural limits: who breaks what, when. `node tools/structure-test.mjs [type]`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -9000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -9500, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const dt = 1 / 120, id = process.argv[2] ?? 'trainer';
function run(label, { law = 'NORMAL', mode = 'real', speed = 1.6, stick = {}, secs = 6, dive = false }) {
  const log = [];
  const fm = new FlightModel(w, { structure: (k, p, s) => log.push(`${k}:${s ?? ''}`) }, byId(id));
  fm.structure.mode = mode;
  fm.reset(new Vector3(0, 4000, 0), 0, fm.type.trimSpeed * speed, dive ? 1 : 0.8);
  fm.fcs.setLaw(law);
  if (dive) fm.quat.setFromAxisAngle(new Vector3(1, 0, 0), -0.9);
  if (dive) fm.vel.set(0, 0, -fm.type.trimSpeed * speed).applyQuaternion(fm.quat);
  let maxG = 0, maxR = 0;
  for (let t = 0; t < secs && fm.state !== 'crashed'; t += dt) {
    Object.assign(fm.input, typeof stick === 'function' ? stick(t) : stick);
    fm.step(dt);
    maxG = Math.max(maxG, fm.telemetry.g); maxR = Math.max(maxR, fm.structure.worst.r);
  }
  const lost = fm.partNames.filter((n) => !fm.parts[n].attached);
  console.log(`${label.padEnd(34)} max G ${maxG.toFixed(1).padStart(4)}  max load ${(maxR * 100).toFixed(0).padStart(4)}%  fatigue ${(fm.structure.maxFatigue * 100).toFixed(0).padStart(3)}%  ${[...new Set(log)].join(' ') || '—'}${lost.length ? '  LOST ' + lost.join(',') : ''}${fm.state === 'crashed' ? '  CRASHED' : ''}`);
}
console.log(`${id}: maxG ${byId(id).maxG}, V_NE ${((byId(id).vne ?? byId(id).trimSpeed * 2.4) * 3.6).toFixed(0)} km/h`);
run('NORMAL full pull', { stick: { pitch: 1 } });
run('NORMAL rolling pull', { stick: { pitch: 1, roll: 1 } });
run('DIRECT full pull', { law: 'DIRECT', stick: { pitch: 1 } });
run('DIRECT half pull', { law: 'DIRECT', stick: { pitch: 0.5 } });
run('dive past V_NE', { dive: true, speed: 2.2, secs: 12, law: 'DIRECT', stick: { pitch: -0.1 } });
run('fatigue: 75% G turns, 60 s', { mode: 'fatigue', secs: 60, stick: (t) => ({ pitch: 0.75, roll: Math.sin(t * 0.7) > 0 ? 0.4 : -0.4 }) });
