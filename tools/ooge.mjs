// Out-of-ground-effect performance: level flight at altitude, full throttle. `node tools/ooge.mjs id alt`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -1e4, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -1e4, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const T = byId(process.argv[2]), alt = Number(process.argv[3] ?? 500);
const fm = new FlightModel(w, {}, T);
fm.groundHeight = () => -1e4;
fm.reset(new Vector3(0, alt, 0), 0, T.trimSpeed, 1); fm.controls.throttle = 1; fm.input = { ...fm.input, throttle: 1 };
const p = fm.perf;
console.log(`${T.id}: m ${fm.mass.toFixed(0)} kg  S ${p.S.toFixed(0)} m²  AR ${p.ar.toFixed(2)}  span ${p.span.toFixed(0)}  CD0 ${p.cd0.toFixed(4)}  k ${p.k.toFixed(3)}  (L/D)max ${(0.5 / Math.sqrt(p.k * p.cd0)).toFixed(1)}`);
console.log('perf', JSON.stringify(fm.perf).slice(0, 400));
for (let t = 0; t < 60; t += 1 / 120) { fm.controls.throttle = 1; fm.step(1 / 120); }
console.log(`after 60 s full throttle from ${alt} m: alt ${fm.pos.y.toFixed(0)} m V ${fm.telemetry.airspeed.toFixed(0)} m/s  vs ${fm.vel.y.toFixed(1)} m/s`);
