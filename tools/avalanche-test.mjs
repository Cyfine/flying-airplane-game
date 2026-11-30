/**
 * A slab released on a plain slope with a gentle runout:  node tools/avalanche-test.mjs
 * It should come close to the Voellmy limit speed √(ξ·h·(sin θ − μ cos θ)), stop on the runout
 * (tan 3° < μ), and lay down what it took: deposit × (450/250) = slab.
 */
import { Avalanche } from '../src/physics/Avalanche.js';
import { ScarField } from '../src/world/Scars.js';

const DEG = Math.PI / 180;
let bad = 0;
const check = (ok, msg) => { if (!ok) { bad++; console.log('  ✗ ' + msg); } };
for (const ang of [30, 35, 40]) {
  const t = Math.tan(ang * DEG), L = 250;
  const h = (x) => (x < L ? -x * t : -L * t - (x - L) * Math.tan(3 * DEG));     // downhill is +x
  const scars = new ScarField(512, 64);
  const world = { groundHeight: (x) => h(x), groundNormal: (x, z, o) => { const s = (h(x + 1) - h(x - 1)) / 2; return o.set(-s, 1, 0).normalize(); }, waterHeight: () => -1e9, iceFactor: 0, forEachTreeNear() {}, breakTree() {} };
  const terrain = { groundAt: (x, z, o) => { o.kind = 'snow'; o.snowDepth = 1; o.slope = Math.atan(Math.abs((h(x + 1) - h(x - 1)) / 2)); return o; } };
  const A = new Avalanche({ world, terrain, scars, effects: { alpha: { emit() {} } }, notify() {}, waterEntry() {} });
  const r = A.release(40, 0, terrain.groundAt(40, 0, {}), 1e6), a = A.active;
  let T = 0;
  while (A.active && T < 200) { A.step(1 / 60); T += 1 / 60; }
  const vol = (list) => list.reduce((q, s) => q + s.H * Math.PI * s.R * s.R / 3, 0);
  const dep = scars.stamps.filter((s) => s.H > 0), hollow = -vol(scars.stamps.filter((s) => s.H < 0)), laid = vol(dep) * 450 / 250;
  const far = Math.max(...dep.map((s) => s.x)) - L;
  // fastest parcel the model can make: μ = 0.2, ξ = 2000, flow height 1.5 × 0.7 m
  const limit = Math.sqrt(2000 * 1.05 * (Math.sin(ang * DEG) - 0.2 * Math.cos(ang * DEG)));
  console.log(`${ang}°: slab ${r.volume.toFixed(0)} m³, ${Math.round(r.mass / 1000)} t · stopped after ${T.toFixed(0)} s · fastest ${(a.vmax * 3.6).toFixed(0)} km/h (limit ${(limit * 3.6).toFixed(0)}) · ran ${a.run.toFixed(0)} m, ${far.toFixed(0)} m past the foot · hollow ${hollow.toFixed(0)} m³, deposit × 1.8 = ${laid.toFixed(0)} m³ · ${scars.count} stamps`);
  check(T < 120, 'did not stop');
  check(a.vmax < limit * 1.02 && a.vmax > 0.6 * limit, `fastest parcel ${a.vmax.toFixed(1)} m/s against a limit of ${limit.toFixed(1)}`);
  check(far > 10 && far < 400, `runout ${far.toFixed(0)} m`);
  check(Math.abs(hollow - r.volume) < 0.03 * r.volume && Math.abs(laid - r.volume) < 0.06 * r.volume, 'volume not conserved');
}
console.log(bad ? `\n${bad} check(s) failed` : '\nall checks passed');
process.exit(bad ? 1 : 0);
