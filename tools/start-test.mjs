/**
 * Every aircraft, from the state the game starts it in, hands off for a minute:  node tools/start-test.mjs [id]
 *
 * An aeroplane that has been in the air a while is in trim. So (1) the start is an equilibrium: for the first two
 * seconds speed, flight path and load factor stay where they were; and (2) under the flight controls the real
 * aircraft has, it stays inside its envelope by itself — unless the real one would not have either, which is
 * written down below and reported, not failed. Cables where the real one has cables: what is measured then is
 * the airframe's own stability, not a computer's.
 */
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { AIRCRAFT } from '../src/aircraft/types/index.js';

/** Aircraft that will not fly a minute hands-off, and should not. */
const OWN = {
  camel: 'tail-heavy, with a rotary engine for a gyroscope: the pilot never let go',
  wright: 'unstable in pitch: the canard has to be flown all the time',
  aerobatic: 'no spiral stability to speak of: propeller torque rolls it off',
};
const only = process.argv[2], D = 180 / Math.PI, RHO0 = 1.225;
let bad = 0;
console.log('aircraft    law     start                         throttle   first 2 s: speed  path   g      60 s: speed  height   worst: EAS/V_NE  M/M_MO  V/V_stall  bank');
for (const type of AIRCRAFT) {
  if (only && type.id !== only) continue;
  const st = type.start;
  if (st.onWater) { console.log(`${type.id.padEnd(11)} starts at rest on the water (tools/takeoff-test.mjs)`); continue; }
  const sea = st.overWater ? 0 : -6000;
  const w = { iceFactor: 0, groundHeight: () => (st.overWater ? -40 : 0), groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => sea, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
  const fm = new FlightModel(w, {}, type);
  fm.events.crash = () => {};
  fm.elastic.on = process.env.RIGID !== '1';                        // as the game has it by default: the wings bend and twist
  fm.reset(new Vector3(0, st.agl, 0), 0, st.speed);                 // as main.js places it
  const thr0 = fm.controls.throttle, v0 = fm.vel.length(), h0 = fm.pos.y, g0 = Math.asin(fm.vel.y / v0), law = fm.fcs.law;
  let eas = 0, mach = 0, slow = 9, bank = 0, dv2 = 0, dg2 = 0, gLo = 9, gHi = -9;
  const why = [];
  for (let i = 0; i < 60 * 120 && fm.state !== 'crashed'; i++) {
    fm.step(1 / 120);
    const T = fm.telemetry;
    if (i >= 30 && i < 240) { gLo = Math.min(gLo, T.g); gHi = Math.max(gHi, T.g); }
    if (i === 239) { dv2 = T.airspeed / v0 - 1; dg2 = (T.gamma - g0) * D; }
    if (i > 240) {
      eas = Math.max(eas, T.airspeed * Math.sqrt(T.rho / RHO0) / fm.structure.vne);
      mach = Math.max(mach, T.mach / (type.mmo ?? 99));
      slow = Math.min(slow, T.airspeed / fm.speeds(1).vs);
    }
    bank = T.bank * D;
  }
  const T = fm.telemetry, dv = T.airspeed / v0 - 1, dh = fm.pos.y - h0, powered = fm.engine.kind !== 'none';
  if (Math.abs(dv2) > 0.02 || Math.abs(dg2) > 1.5 || gLo < 0.93 || gHi > 1.07) why.push('not in trim at the start');
  if (!OWN[type.id]) {
    if (fm.state === 'crashed') why.push('crashed: ' + fm.crashReason);
    else if (eas > 1) why.push('past V_NE');
    else if (mach > 1) why.push('past the Mach limit');
    else if (slow < 1.02) why.push('stalled');
    else if (Math.abs(dv) > 0.08 || (powered && Math.abs(dh) > Math.max(40, 0.01 * st.agl))) why.push('does not hold its speed and height');
  }
  if (why.length) bad++;
  const pc = (x) => (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(1).padStart(4) + ' %';
  console.log(`${type.id.padEnd(11)} ${law.padEnd(7)} ${String(Math.round(v0 * 3.6)).padStart(4)} km/h at ${String(st.agl).padStart(5)} m ${st.overWater ? 'over water' : '          '}  ${(thr0 * 100).toFixed(0).padStart(3)} %          ${pc(dv2)}  ${(dg2 >= 0 ? '+' : '−') + Math.abs(dg2).toFixed(1)}°  ${gLo.toFixed(2)}–${gHi.toFixed(2)}   ${pc(dv)}  ${(dh >= 0 ? '+' : '−') + Math.abs(dh).toFixed(0).padStart(4)} m          ${eas.toFixed(2)}     ${type.mmo ? mach.toFixed(2) : '  — '}     ${slow.toFixed(2)}   ${bank.toFixed(0).padStart(4)}°   ${why.length ? '✗ ' + why.join('; ') : OWN[type.id] ? '(' + OWN[type.id] + ')' : ''}`);
}
console.log(bad ? `\n${bad} aircraft do not start in a state they can stay in` : '\nevery aircraft starts in trim, and stays in its envelope unless the real one would not');
process.exit(bad ? 1 : 0);
