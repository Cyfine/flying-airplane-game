// Headless flight-model test bench. `node tools/flight-test.mjs [typeId|all] [verbose]`
import { Vector3, Euler } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { AIRCRAFT } from '../src/aircraft/types/index.js';

const which = process.argv[2] || 'all';
const verbose = process.argv[3] === 'v';

function world({ ground = -5000, water = -6000, wind = null } = {}) {
  return {
    iceFactor: 0,
    groundHeight: () => ground,
    groundNormal: (x, z, out) => out.set(0, 1, 0),
    waterHeight: () => water,
    forEachTreeNear: () => {},
    windAt: (x, y, z, out) => (wind ? wind(x, y, z, out) : out.set(0, 0, 0)),
  };
}
const deg = (r) => (r * 180 / Math.PI);
const att = (fm) => { const e = new Euler().setFromQuaternion(fm.quat, 'YXZ'); return { pitch: deg(e.x), bank: -deg(e.z), hdg: deg(e.y) }; };

/** The pilot's one job in the glide and stall tests: wings level (a propeller aeroplane away from its rigging speed and power won't stay there by itself). */
const wingsLevel = (f) => { f.input.roll = Math.max(-1, Math.min(1, -2 * f.telemetry.bank - 0.4 * f.telemetry.p)); };

function sim(type, w, setup, seconds, input, sample) {
  const events = { crash: () => { if (verbose) console.log('   crash', fm.crashReason); } };
  const fm = new FlightModel(w, events, type);
  setup(fm);
  const dt = 1 / 120;
  let t = 0;
  while (t < seconds && fm.state !== 'crashed') { input?.(fm, t); fm.step(dt); t += dt; sample?.(fm, t); }
  return fm;
}

for (const type of AIRCRAFT) {
  if (which !== 'all' && which !== type.id) continue;
  const fm0 = new FlightModel(world(), {}, type);
  const ti = fm0.trimInfo;
  const r = { id: type.id, mass: fm0.mass.toFixed(0), trim: ti.trim.toFixed(3), trimAoA: deg(ti.alpha).toFixed(1), margin: ti.margin.toFixed(2) + 'm' };
  const V = type.trimSpeed;

  // 1) hands-off, assist OFF, at trim speed with "level-flight" throttle found by search
  let thrLevel = 0;
  if (type.engine.kind !== 'none') {
    let lo = 0, hi = 1;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      const fm = sim(type, world(), (f) => { f.reset(new Vector3(0, 2000, 0), 0, V, mid); f.assist = false; }, 25);
      if (fm.vel.length() < V) lo = mid; else hi = mid;
    }
    thrLevel = (lo + hi) / 2;
  }
  let maxBank = 0, minV = 1e9, maxV = 0;
  const handsOff = sim(type, world(), (f) => { f.reset(new Vector3(0, 2000, 0), 0, V, thrLevel); f.assist = false; }, 40, null,
    (f) => { maxBank = Math.max(maxBank, Math.abs(att(f).bank)); const v = f.vel.length(); minV = Math.min(minV, v); maxV = Math.max(maxV, v); });
  r.handsOff = `V ${minV.toFixed(0)}-${maxV.toFixed(0)} bank<${maxBank.toFixed(0)}° alt ${(handsOff.pos.y - 2000).toFixed(0)}m`;
  r.thrLevel = thrLevel.toFixed(2);

  // 2) glide ratio: engine off, assist off, trimmed, wings held level; measure the steady part
  {
    let x0, y0;
    const fm = sim(type, world(), (f) => { f.reset(new Vector3(0, 3000, 0), 0, V, 0); f.assist = false; f.fuel = 0; }, 70, (f, t) => {
      if (t > 25 && x0 == null) { x0 = f.pos.z; y0 = f.pos.y; }
      wingsLevel(f);
    });
    r.glide = (Math.abs(fm.pos.z - x0) / Math.max(0.1, y0 - fm.pos.y)).toFixed(1) + ':1';
    r.sink = (-fm.vel.y).toFixed(2) + 'm/s';
  }
  // 3) roll rate: full aileron from wings level, assist off
  {
    let peak = 0;
    sim(type, world(), (f) => { f.reset(new Vector3(0, 2000, 0), 0, V * 1.2, thrLevel); f.assist = false; }, 1.5, (f) => { f.input.roll = 1; },
      (f) => { const wb = f.angVel.clone().applyQuaternion(f.quat.clone().invert()); peak = Math.max(peak, -wb.z); });
    r.roll = deg(peak).toFixed(0) + '°/s';
  }
  // 4) full pull at 1.3 × trim speed: peak G
  {
    let g = 0;
    sim(type, world(), (f) => { f.reset(new Vector3(0, 2000, 0), 0, V * 1.3, thrLevel); f.assist = false; }, 2, (f) => { f.input.pitch = 1; }, (f) => { g = Math.max(g, f.telemetry.g); });
    r.pullG = g.toFixed(1);
  }
  // 5) stall speed: idle, slowly raise the nose until a wing stalls
  {
    let vStall = null;
    sim(type, world(), (f) => { f.reset(new Vector3(0, 2000, 0), 0, V, 0); f.assist = false; }, 40, (f, _t) => {
      f.input.throttleDelta = -1;
      wingsLevel(f);
      const q = f.angVel.clone().applyQuaternion(f.quat.clone().invert()).x;
      const target = -0.5;                                       // hold ~level by pitching up as we slow
      f.input.pitch = Math.max(-1, Math.min(1, (target - f.vel.y) * 0.08 - q * 0.8 + 0.1));
    }, (f) => { if (vStall == null && f.telemetry.stall) vStall = f.telemetry.airspeed; });
    r.stall = vStall ? (vStall * 3.6).toFixed(0) + 'km/h' : '—';
  }
  // 6) top speed: full throttle, assist holding level
  if (type.engine.kind !== 'none') {
    const fm = sim(type, world(), (f) => { f.reset(new Vector3(0, 2000, 0), 0, V * 1.5, 1); f.fcs.setLaw('NORMAL'); }, 90, (f) => { f.input.throttleDelta = 1; });
    r.top = (fm.vel.length() * 3.6).toFixed(0) + 'km/h';
  }
  console.log(JSON.stringify(r));
}
