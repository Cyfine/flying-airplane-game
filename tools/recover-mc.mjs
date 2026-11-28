// Monte Carlo departure recovery: random abuse in DIRECT/SAS, then NORMAL hands-off.
// `node tools/recover-mc.mjs [type] [runs]`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -20000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -20000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const id = process.argv[2] ?? 'x29', N = Number(process.argv[3] ?? 40);
let ok = 0, torn = 0; const times = [], losses = [], fails = [];
for (let n = 0; n < N; n++) {
  const fm = new FlightModel(w, {}, byId(id));
  if (process.env.MODEL) fm.fcs.setModel(process.env.MODEL);
  const V0 = fm.type.trimSpeed * (0.8 + rnd() * 0.8), thr = rnd();
  fm.reset(new Vector3(0, 3000, 0), 0, V0, thr);
  fm.fcs.setLaw(rnd() < 0.7 ? 'DIRECT' : 'SAS');
  const T = 0.5 + rnd() * 9.5, dt = 1 / 120;
  let t = 0, y0 = 0, rec = null; const st = { pitch: 0, roll: 0, yaw: 0 };
  for (; t < T + 30; t += dt) {
    if (t < T) {
      if (rnd() < 0.02) { st.pitch = Math.round(rnd() * 2 - 1); st.roll = Math.round(rnd() * 2 - 1); st.yaw = Math.round(rnd() * 2 - 1); }
      Object.assign(fm.input, st);
    } else if (fm.fcs.law !== 'NORMAL') { fm.fcs.setLaw('NORMAL'); fm.input.pitch = fm.input.roll = fm.input.yaw = 0; y0 = fm.pos.y; }
    if (process.env.CHUTE && t > T && fm.chute.state === 'stowed' && fm.telemetry.airspeed < 95) fm.toggleChute();
    fm.step(dt);
    const tm = fm.telemetry;
    if (t > T && rec == null && Math.abs(tm.aoa) < 0.3 && Math.hypot(tm.p, tm.q, tm.r) < 0.15 && Math.abs(tm.slip) < 0.1) rec = t - T;
  }
  if (fm.chute.state === 'torn') torn++;
  if (rec != null) { ok++; times.push(rec); losses.push(y0 - fm.pos.y); } else fails.push(`#${n} T=${T.toFixed(1)} thr=${thr.toFixed(2)} V0=${V0.toFixed(0)} end α=${(fm.telemetry.aoa * 57.3).toFixed(0)} ω=${(Math.hypot(fm.telemetry.p, fm.telemetry.q, fm.telemetry.r) * 57.3).toFixed(0)} p=${(fm.telemetry.p * 57.3).toFixed(0)} q=${(fm.telemetry.q * 57.3).toFixed(0)} r=${(fm.telemetry.r * 57.3).toFixed(0)} φ=${(fm.telemetry.bank * 57.3).toFixed(0)} θ=${(fm.telemetry.pitch * 57.3).toFixed(0)} V=${fm.telemetry.airspeed.toFixed(0)} rec=${fm.fcs.recovering} rock=${fm.fcs.rocking} lvl=${fm.fcs.levelWings} gh=${fm.fcs.gammaHold?.toFixed(2)}`);
}
const med = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? NaN;
const p90 = (a) => a.sort((x, y) => x - y)[Math.floor(a.length * 0.9)] ?? NaN;
if (process.env.CHUTE) console.log('chute torn in', torn, 'runs');
console.log(`${id}: recovered ${ok}/${N} · time median ${med(times).toFixed(1)}s p90 ${p90(times).toFixed(1)}s · height lost median ${med(losses).toFixed(0)} m p90 ${p90(losses).toFixed(0)} m`);
if (fails.length) console.log('  fails:', fails.join('\n         '));
