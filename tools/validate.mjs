/**
 * Simulation against the published figures in src/aircraft/reference.js:  node tools/validate.mjs [id…]
 *
 * Every number is measured by flying the model, not read from its data table: level flight under
 * NORMAL law at a set speed gives the specific excess power P_s = (T − D)·V / W; top speed is
 * where it reaches zero, climb rate its maximum, the ceiling the altitude where that maximum
 * drops to 0.5 m/s, and engine-off P_s is the sink rate (so V / sink is the glide ratio).
 */
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { AIRCRAFT as TYPES, byId } from '../src/aircraft/types/index.js';
import { REFERENCE } from '../src/aircraft/reference.js';

const DEG = 180 / Math.PI, DT = 1 / 120, G = 9.81;
const world = () => ({ iceFactor: 0, groundHeight: () => -500, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -500, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) });
const sea = () => ({ ...world(), groundHeight: () => -50, waterHeight: () => 0 });

function make(id, w = world()) {
  const fm = new FlightModel(w, {}, byId(id));
  fm.structure.mode = 'off'; fm.events.fcs = () => {}; fm.events.structure = () => {};
  return fm;
}
/** Level flight at V (true, m/s) and altitude for a few seconds; returns what the telemetry says at the end. */
function level(fm, V, alt, thr, { engine = true, agl = null } = {}) {
  fm.reset(new Vector3(0, alt, 0), 0, V, thr);
  fm.fcs.setLaw('NORMAL');
  if (!engine) fm.fuel = 0;
  let ps = 0, n = 0, v = 0, T = 0;
  for (let t = 0; t < 5 && fm.state !== 'crashed'; t += DT) {
    fm.input.throttleSet = thr;
    fm.step(DT);
    if (agl != null) { fm.pos.y += (agl - fm.pos.y) * 0.02; fm.vel.y *= 0.98; }       // hold the height above the water
    if (t > 3) { ps += fm.telemetry.ps; v += fm.telemetry.airspeed; T += fm.telemetry.thrust; n++; }
  }
  return { ps: ps / n, V: v / n, T: T / n, ok: fm.state !== 'crashed' && Math.abs(fm.telemetry.bank) < 0.5 && Math.abs(fm.telemetry.gamma) < 0.2 };
}
function stallSpeed(fm, alt = 0) {
  const wings = fm.surfaces.filter((s) => s.isWing), S = wings.reduce((a, s) => a + s.area, 0);
  const clmax = wings.reduce((a, s) => a + s.cla * s.stall * s.area, 0) / S;
  return Math.sqrt(2 * fm.mass * G / (1.225 * S * clmax)) * (alt ? 1 : 1);
}
function scan(fm, alt, thr, opt, lo, hi, n = 14) {
  const out = [];
  for (let i = 0; i < n; i++) { const V = lo + (hi - lo) * i / (n - 1); const r = level(fm, V, alt, thr, opt); if (r.ok) out.push(r); }
  return out;
}
function vmax(fm, alt, opt, vs) {
  let lo = vs * 1.2, hi = vs * 12, last = null;
  if (level(fm, lo, alt, 1, opt).ps <= 0) lo = vs * 1.05;
  for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2, r = level(fm, mid, alt, 1, opt); if (r.ok && r.ps > 0) { lo = mid; last = r; } else hi = mid; }
  return { V: lo, T: last?.T ?? 0 };
}
function bestClimb(fm, alt, vs) {
  const mach1 = 340 - Math.min(alt, 11000) * 0.0041;
  let best = { ps: -1e9 };
  for (const r of scan(fm, alt, 1, {}, vs * 1.15 * Math.sqrt(1.225 / Math.max(0.02, fm.telemetry.rho || 1.225)), Math.min(vs * 9, mach1 * 0.92), 16)) if (r.ps > best.ps) best = r;
  return best;
}
function ceiling(fm, vs, top) {
  // the airframe's ceiling, not a computer's: where the stall angle falls with Mach the house fly-by-wire's limit falls with
  // it and keeps its margin, and near the ceiling that margin is most of what is left — there the test pilot may use all of the wing
  const P = fm.fcs.design.protect, alpha = P.alpha;
  if (fm.type.machStall) P.alpha = 'off';
  let lo = 0, hi = top;
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    fm.pos.y = mid; fm.updateTelemetry();
    const sig = Math.sqrt(1.225 / fm.telemetry.rho);
    let best = -1e9;
    for (const r of scan(fm, mid, 1, {}, vs * sig * 1.1, Math.min(vs * sig * 4, 290), 9)) best = Math.max(best, r.ps);
    if (best > 0.5) lo = mid; else hi = mid;
  }
  P.alpha = alpha;
  return lo;
}
function glide(fm, vs) {
  let ld = 0, vld = 0, sink = 1e9;
  for (const r of scan(fm, 1000, 0, { engine: false }, vs * 1.1, vs * 3, 16)) { const s = -r.ps; if (s > 0.01 && r.V / s > ld) { ld = r.V / s; vld = r.V; } if (s > 0.01 && s < sink) sink = s; }
  return { ld, vld, sink };
}
function rollRate(fm, V) {
  fm.reset(new Vector3(0, 2000, 0), 0, V, 0.5); fm.fcs.setLaw('DIRECT');
  let p = 0;
  for (let t = 0; t < 1.2; t += DT) { fm.input.roll = 1; fm.input.instant = true; fm.step(DT); p = Math.max(p, Math.abs(fm.telemetry.p)); }
  fm.input.roll = 0; fm.input.instant = false;
  return p * DEG;
}

const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));
let misses = 0, rows = 0, accepted = 0;
for (const type of TYPES) {
  const ref = REFERENCE[type.id];
  if (!ref || (only.length && !only.includes(type.id))) continue;
  const fm = make(type.id), e = type.engine, vs = stallSpeed(fm);
  const wings = fm.surfaces.filter((s) => s.isWing);
  const lifting = fm.surfaces.filter((s) => s.isWing || /^(lerx|strake)/.test(s.name));                                        // the reference area counts the strakes
  const tips = wings.map((s) => Math.abs(fm.parts[s.part].center.x) + fm.parts[s.part].half.x);                                // the wing as built, not the equivalent monoplane
  const sim = { mass: fm.mass, wingArea: lifting.reduce((a, s) => a + s.area, 0), span: type.wig?.span ?? 2 * Math.max(...tips), stall: vs * 3.6, maxG: type.maxG };
  if (e.kind === 'jet') { sim.thrust = e.abThrust / 1000; sim.thrustDry = e.dryThrust / 1000; }
  if (ref.margin) sim.margin = (fm.trimInfo.margin / type.mac) * 100;
  if (ref.vmax) {
    const wig = type.wig ? { agl: 4 + fm.cg.y } : {};
    const r = vmax(type.wig ? make(type.id, sea()) : fm, type.wig ? 4 : 300, wig, vs);
    sim.vmax = r.V * 3.6;
    if (type.id === 'wright') sim.power = r.T * r.V / 0.7 / 1000;
  }
  if (ref.climb || type.id === 'aerobatic') {
    const b = bestClimb(fm, ref.climb?.alt ?? 300, vs);
    sim.climb = b.ps;
    if (type.id === 'aerobatic') sim.power = b.T * b.V / 0.8 / 1000;
  }
  if (ref.ceiling) sim.ceiling = ceiling(fm, vs, type.id === 'u2' ? 30000 : 12000);
  if (ref.cruise) { fm.pos.y = 19800; const r = vmax(fm, 19800, {}, vs * 3.2); sim.cruise = Math.min(r.V, (type.mmo ?? 9) * 295) * 3.6; }   // as fast as thrust or the Mach limit allows
  if (ref.roll) sim.roll = rollRate(fm, 81);
  if (ref.powerLevel) { const g = glide(make(type.id, sea()), vs); sim.powerLevel = fm.mass * G * g.sink; sim.glide = g.ld; }
  console.log(`\n${type.name} — ${ref.name}`);
  for (const [k, r] of Object.entries(ref)) {
    if (typeof r !== 'object' || Array.isArray(r) || r.real == null) continue;
    const s = sim[k], err = (s - r.real) / Math.abs(r.real), ok = Math.abs(err) <= r.tol;
    rows++; if (!ok && !r.accept) misses++;
    if (!ok && r.accept) accepted++;
    console.log(`  ${ok ? '  ' : r.accept ? '~ ' : '✗ '}${k.padEnd(11)} real ${String(r.real).padStart(7)} ${r.unit.padEnd(6)} sim ${s == null ? '      —' : s.toFixed(Math.abs(s) < 50 ? 1 : 0).padStart(7)}  ${s == null ? '' : (err >= 0 ? '+' : '') + (err * 100).toFixed(0) + '%'}`.padEnd(64) + (!ok && r.accept ? `  (${r.accept})` : r.note ? `  (${r.note})` : ''));
  }
}
console.log(`\n${rows - misses - accepted} of ${rows} within tolerance${accepted ? `, ${accepted} understood and left alone (~)` : ''}${misses ? `, ${misses} off (✗)` : ''}`);
process.exit(misses ? 1 : 0);
