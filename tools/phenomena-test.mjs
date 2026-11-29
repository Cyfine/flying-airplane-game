/**
 * The four effects added in 3.4, each provoked on its own:  node tools/phenomena-test.mjs
 *   dynamic stall   a quick pull holds the lift past the static stall; coming back, it stays separated
 *   propeller       torque, P-factor and slipstream: what a propeller aeroplane does hands-off at full power
 *   hinge moments   roll rate against speed on an aircraft with cables
 *   turbulence      what a given gust intensity does to the load factor of a light and a heavy wing loading
 */
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
import { liftCoefficient, liftUnsteady, separation } from '../src/aircraft/lift.js';
import { createNoise3D } from '../src/math/noise.js';

const DEG = 180 / Math.PI, DT = 1 / 120;
const world = (extra = {}) => ({ iceFactor: 0, groundHeight: () => 0, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => 0, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0), ...extra });
const make = (id, w = world()) => { const fm = new FlightModel(w, {}, byId(id)); fm.structure.mode = 'off'; fm.events.fcs = () => {}; return fm; };
const run = (fm, T, each) => { for (let t = 0; t < T && fm.state !== 'crashed'; t += DT) { each?.(t); fm.step(DT); } };

// ---------------------------------------------------------------- dynamic stall
{
  console.log('dynamic stall — the lift curve of one wing section pitched 0° → 30° → 0° (c = 1.5 m, V = 30 m/s, static stall 15°)');
  const cla = 5, st = 15 / DEG, tau = 1.5 / 30, h = 1 / 240;
  for (const rate of [5, 30, 90]) {
    let sep = 0, aPrev = 0, clMax = 0, aAtMax = 0, clDown10 = 0;
    const T = 30 / rate;
    for (let t = 0; t < 2 * T; t += h) {
      const a = (t < T ? t / T : 2 - t / T) * 30 / DEG;
      const lead = Math.max(-0.2, Math.min(0.2, 4.5 * tau * (a - aPrev) / h)); aPrev = a;   // the same clamp as FlightModel
      sep += ((separation(a - lead, st)) - sep) * Math.min(1, h / (3 * tau));
      const cl = liftUnsteady(a, cla, st, sep);
      if (cl > clMax) { clMax = cl; aAtMax = a; }
      if (t > T && Math.abs(a * DEG - 10) < rate * h / 2 + 1e-9) clDown10 = cl;
    }
    console.log(`  ${String(rate).padStart(2)}°/s: C_Lmax ${clMax.toFixed(2)} at ${(aAtMax * DEG).toFixed(1)}° (static ${(cla * st).toFixed(2)} at 15.0°) · on the way back at 10°: ${clDown10.toFixed(2)} (static ${liftCoefficient(10 / DEG, cla, st).toFixed(2)})`);
  }
  for (const id of ['trainer', 'aerobatic', 'flanker']) {
    const out = [];
    for (const unsteady of [false, true]) {
      const fm = make(id); fm.unsteady = unsteady;
      const V = fm.speeds(1).vs * 1.6;
      fm.reset(new Vector3(0, 1500, 0), 0, V, 0.6); fm.fcs.setLaw('DIRECT');
      run(fm, 1.5);
      let gMax = 0, aMax = 0;
      run(fm, 2.5, () => { fm.input.pitch = 1; fm.input.instant = true; gMax = Math.max(gMax, fm.telemetry.g); aMax = Math.max(aMax, fm.telemetry.aoa); });
      out.push(`${unsteady ? 'unsteady' : 'static'} g ${gMax.toFixed(2)} α ${(aMax * DEG).toFixed(0)}°`);
    }
    console.log(`  ${id.padEnd(10)} snap pull at 1.6 Vs, DIRECT: ${out.join('  |  ')}`);
  }
}

// ---------------------------------------------------------------- propeller
{
  console.log('\npropeller — full power, hands off, DIRECT law (roll + = right wing down, yaw + = nose right)');
  for (const id of ['trainer', 'aerobatic', 'camel', 'seaplane']) {
    const fm = make(id);
    const vs = fm.speeds(1).vs;
    for (const [label, V, thr] of [['slow', 1.25 * vs, 1], ['cruise', fm.type.trimSpeed, 1], ['cruise, idle', fm.type.trimSpeed, 0]]) {
      fm.reset(new Vector3(0, 1500, 0), 0, V, thr); fm.fcs.setLaw('DIRECT');
      fm.controls.throttle = thr;
      run(fm, 1.0, () => { fm.input.throttleSet = thr; });
      const tl = fm.telemetry, wash = fm.surfaces.filter((s) => s.wash > 0).map((s) => `${s.name} ${(s.wash * 100).toFixed(0)}%`).join(' ');
      console.log(`  ${id.padEnd(9)} ${label.padEnd(12)} V ${(V * 3.6).toFixed(0).padStart(3)} km/h  T ${(tl.thrust / 1000).toFixed(1)} kN  slipstream +${tl.propwash.toFixed(0)} m/s  torque ${tl.torque.toFixed(0)} N·m  after 1 s: bank ${(tl.bank * DEG).toFixed(1)}° roll ${(tl.p * DEG).toFixed(1)}°/s yaw ${(tl.r * DEG).toFixed(1)}°/s${label === 'slow' ? '  [' + wash + ']' : ''}`);
    }
  }
  // elevator power at low speed with and without the slipstream
  const fm = make('trainer');
  const F = new Vector3(), T0 = new Vector3(), T1 = new Vector3();
  for (const thr of [0, 1]) {
    fm.reset(new Vector3(0, 1500, 0), 0, 22, thr); fm.fcs.setLaw('DIRECT');
    run(fm, 0.3, () => { fm.input.throttleSet = thr; });
    fm.aeroBody({ pitch: 0, roll: 0, yaw: 0 }, F, T0); fm.aeroBody({ pitch: 1, roll: 0, yaw: 0 }, F, T1);
    console.log(`  trainer at 80 km/h, throttle ${thr}: full elevator gives ${((T1.x - T0.x) / 1000).toFixed(2)} kN·m of pitching moment`);
  }
}

// ---------------------------------------------------------------- hinge moments
{
  console.log('\nhinge moments — steady roll rate at full stick, DIRECT law');
  for (const id of ['aerobatic', 'camel', 'glider', 'trainer']) {
    const fm = make(id), vne = fm.type.vne;
    const row = [];
    for (const f of [0.4, 0.6, 0.8, 1.0]) {
      const V = f * vne;
      fm.reset(new Vector3(0, 3000, 0), 0, V, 0.5); fm.fcs.setLaw('DIRECT');
      let pMax = 0;
      run(fm, 1.2, () => { fm.input.roll = 1; fm.input.instant = true; pMax = Math.max(pMax, Math.abs(fm.telemetry.p)); });
      row.push(`${(V * 3.6).toFixed(0)} km/h: ${(pMax * DEG).toFixed(0)}°/s (${(fm.telemetry.authority * 100).toFixed(0)}%)`);
      fm.input.roll = 0;
    }
    console.log(`  ${id.padEnd(9)} ${fm.type.manual ? 'cables ' : 'powered'}  ${row.join('   ')}`);
  }
}

// ---------------------------------------------------------------- turbulence
{
  console.log('\nturbulence — rms load-factor excursion in level flight, NORMAL law, the same gust field (σ_w = 1.5 m/s, 300 m eddies)');
  console.log('  (quasi-static estimate: Δn = L_α·w / (V·W) — what a rigid aeroplane with no time to pitch or heave would feel)');
  const n = [0, 1, 2].map((i) => createNoise3D(90 + i)), L = 150;
  const gust = { gustField: () => 1.5, gustAt: (x, y, z, o) => o.set(1.5 * n[0](x / L, y / L, z / L), 1.5 * n[1](x / L, y / L, z / L + 9), 1.5 * n[2](x / L, y / L + 9, z / L)) };
  for (const id of ['glider', 'trainer', 'jet', 'flanker']) {
    const fm = make(id, world(gust)), V = fm.type.trimSpeed, zero = { pitch: 0, roll: 0, yaw: 0 }, a = fm.trimInfo.alpha;
    const La = (fm.evalCanonical(a + 0.01, V, 0, zero).lift - fm.evalCanonical(a - 0.01, V, 0, zero).lift) / 0.02;
    fm.reset(new Vector3(0, 1500, 0), 0, V, 0.6);
    run(fm, 3);
    let s2 = 0, k = 0, bank = 0;
    run(fm, 30, () => { s2 += (fm.telemetry.g - 1) ** 2; k++; bank = Math.max(bank, Math.abs(fm.telemetry.bank)); });
    const WS = fm.mass * 9.81 / fm.surfaces.filter((x) => x.isWing).reduce((a2, x) => a2 + x.area, 0);
    console.log(`  ${id.padEnd(8)} W/S ${WS.toFixed(0).padStart(5)} N/m²  V ${(V * 3.6).toFixed(0).padStart(3)} km/h  Δn rms ${Math.sqrt(s2 / k).toFixed(3)} g  (estimate ${(1.5 * La / V / (fm.mass * 9.81)).toFixed(3)})  max bank ${(bank * DEG).toFixed(1)}°`);
  }
}
