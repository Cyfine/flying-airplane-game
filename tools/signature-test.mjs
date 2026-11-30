// Each new aeroplane's signature physics, measured. `node tools/signature-test.mjs`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
import { isa } from '../src/aircraft/atmosphere.js';
const sky = { iceFactor: 0, groundHeight: () => -30000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -30000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const sea = { ...sky, groundHeight: () => -40, waterHeight: () => 0 };
const D = 57.3, dt = 1 / 120;
const make = (id, world = sky, alt = 1000, V = null, thr = 0.8) => { const fm = new FlightModel(world, {}, byId(id)); fm.reset(new Vector3(0, alt, 0), 0, V ?? fm.type.start.speed, thr); return fm; };
const fly = (fm, secs, input = {}, each = null) => { for (let t = 0; t < secs; t += dt) { Object.assign(fm.input, typeof input === 'function' ? input(t) : input); fm.step(dt); each?.(fm, t); } };

// Camel: gyroscopic precession — rudder kicks, compare pitch rate response
for (const [dir, yaw] of [['right', 1], ['left', -1]]) {
  const fm = make('camel', sky, 800, 40, 1); fly(fm, 1);
  let qSum = 0; fly(fm, 1.2, { yaw }, (f) => { qSum += f.telemetry.q * dt; });
  console.log(`Camel full throttle, ${dir} rudder 1.2 s: Δpitch from rates ${(qSum * D).toFixed(1)}°  (gyro: right → nose down, left → nose up)`);
}
{ const fm = make('camel', sky, 800, 40, 1); fm.type.engine.rotary = 0; fly(fm, 1); let q = 0; fly(fm, 1.2, { yaw: 1 }, (f) => { q += f.telemetry.q * dt; }); fm.type.engine.rotary = 20; console.log(`Camel, rotary inertia removed, right rudder: Δpitch ${(q * D).toFixed(1)}°`); }

// Flanker: Cobra in DIRECT
for (const tvc of [false, true]) {
  const fm = make('flanker', sky, 2000, 115, 0.6); const saved = fm.type.tvc; if (!tvc) fm.type.tvc = null;
  fm.fcs.setLaw('DIRECT'); fly(fm, 0.5);
  let aMax = 0, tPeak = 0, back = null;
  fly(fm, 6, (t) => ({ pitch: t < 1.6 ? 1 : 0 }), (f, t) => { const a = f.telemetry.aoa * D; if (a > aMax) { aMax = a; tPeak = t; } if (t > 2 && back == null && Math.abs(a) < 20) back = t; });
  fm.type.tvc = saved;
  console.log(`Flanker Cobra (DIRECT, ${tvc ? 'with' : 'no'} TVC): peak α ${aMax.toFixed(0)}° at ${tPeak.toFixed(1)} s, back under 20° at ${back?.toFixed(1) ?? 'never'} s, V end ${(fm.telemetry.airspeed * 3.6).toFixed(0)} km/h, |ω| ${(Math.hypot(fm.telemetry.p, fm.telemetry.q, fm.telemetry.r) * D).toFixed(0)}°/s`);
}

// U-2: the coffin corner at 19 km
{ const fm = make('u2', sky, 19000, 190, 0.9); fm.fcs.setLaw('NORMAL'); fly(fm, 3); const { a } = isa(19000);
  for (const n of [1, 1.15, 1.3, 1.45]) { fm.telemetry.mach = 0.68; const vs = fm.speeds(n).vs; console.log(`U-2 at 19 km, ${n.toFixed(2)} g: stall ${(vs * 3.6).toFixed(0)} km/h TAS … Mach ${fm.type.mmo} ${(fm.type.mmo * a * 3.6).toFixed(0)} km/h → window ${((fm.type.mmo * a - vs) * 3.6).toFixed(0)} km/h`); } }

// Ekranoplan: drag in vs out of ground effect, level flight at the same speed
for (const alt of [4.5, 200]) {
  const fm = make('ekranoplan', sea, alt, 120, 0.85); let D0 = 0, n = 0; const h0 = fm.pos.y;
  fm.fcs.setLaw('NORMAL');            // a computer to hold it level while the drag is measured (the real one had dampers, not this)
  fly(fm, 8, {}, (f, t) => { if (t > 4) { D0 += f.telemetry.drag; n++; } });
  console.log(`Ekranoplan at ${alt} m: drag ${(D0 / n / 1000).toFixed(0)} kN, L/D ${(fm.mass * 9.81 / (D0 / n)).toFixed(1)}, height after 8 s ${(fm.pos.y).toFixed(1)} m (started ${h0.toFixed(1)})`);
}

// Hang glider: weight shift
{ const fm = make('hangglider', sky, 800, 11); fly(fm, 4); const v0 = fm.telemetry.airspeed;
  fly(fm, 4, { pitch: -1 }); const vFast = fm.telemetry.airspeed; fly(fm, 4, { pitch: 1 }); const vSlow = fm.telemetry.airspeed;
  fly(fm, 3); let pMax = 0; fly(fm, 1.5, { roll: 1 }, (f) => { pMax = Math.max(pMax, f.telemetry.p); });
  console.log(`Hang glider: hands-off ${(v0 * 3.6).toFixed(0)} km/h, body forward ${(vFast * 3.6).toFixed(0)} km/h, body back ${(vSlow * 3.6).toFixed(0)} km/h, shift right → roll ${(pMax * D).toFixed(0)}°/s, bank ${(fm.telemetry.bank * D).toFixed(0)}°`); }

// Gossamer: pedalling over water
for (const alt of [3, 60]) {
  const fm = make('gossamer', sea, alt, 6.5, 1); const h0 = fm.pos.y;
  fm.fcs.setLaw('NORMAL');            // a computer to hold it level: what is measured is thrust against drag
  fly(fm, 15, { throttleDelta: 1 });
  console.log(`Albatross full pedal at ${alt} m: after 15 s V ${(fm.telemetry.airspeed * 3.6).toFixed(0)} km/h, Δh ${(fm.pos.y - h0).toFixed(1)} m, stamina ${fm.fuel.toFixed(0)}%, thrust ${fm.telemetry.thrust.toFixed(0)} N, drag ${fm.telemetry.drag.toFixed(0)} N`);
}
