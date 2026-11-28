// Design the mass balance: bisection on x_θ so that the wing is flutter-free at V_NE but flutters
// by 1.4·V_NE. Prints the recommended aeroelastic.xth per type. `node tools/flutter-design.mjs [ids…]`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { AIRCRAFT, byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -30000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -30000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const flutters = (T, xth, k) => {
  const T2 = { ...T, aeroelastic: { ...(T.aeroelastic ?? {}), xth } };
  const fm = new FlightModel(w, {}, T2), V = (T.vne ?? 100) * k;
  fm.reset(new Vector3(0, 1000, 0), 0, V, 0.5); fm.elastic.on = true; fm.fcs.setLaw('NORMAL');
  for (let t = 0; t < 1; t += 1 / 120) { fm.vel.setLength(V); fm.step(1 / 120); }
  for (const s of fm.surfaces) if (s.el) s.el.hd = 0.3;
  let mid = 0, hd = 0;
  for (let t = 0; t < 3; t += 1 / 120) {
    fm.vel.setLength(V); fm.step(1 / 120);
    const x = Math.max(...fm.surfaces.filter((q) => q.el).map((q) => Math.abs(q.el.hd)));
    if (t > 1 && t < 2) mid = Math.max(mid, x); else if (t > 2) hd = Math.max(hd, x);
  }
  return hd > 0.3 && hd > mid * 0.9;
};
const ids = process.argv.slice(2).length ? process.argv.slice(2) : AIRCRAFT.map((t) => t.id);
for (const id of ids) {
  const T = byId(id);
  // largest x_θ (least mass balance = lightest wing) that is still flutter-free at 1.05·V_NE
  let lo = -0.1, hi = 0.15;
  if (flutters(T, lo, 1.05)) { console.log(`${id}: flutters even fully mass-balanced`); continue; }
  for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (flutters(T, mid, 1.05)) hi = mid; else lo = mid; }
  const at14 = flutters(T, lo, 1.4), at13 = flutters(T, lo, 1.25);
  console.log(`${id.padEnd(11)} xth ${lo.toFixed(3)}  · flutters at 1.25·V_NE: ${at13}  1.4·V_NE: ${at14}`);
}
