// Physics cost per fixed step (120 Hz, 2 substeps). `node tools/bench.mjs`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -30000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -30000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
for (const [id, model, law] of [['trainer', 'oracle', 'NORMAL'], ['x29', 'oracle', 'NORMAL'], ['x29', 'indi', 'NORMAL'], ['x29', 'oracle', 'DIRECT'], ['flanker', 'indi', 'NORMAL']]) {
  const fm = new FlightModel(w, {}, byId(id)); fm.reset(new Vector3(0, 3000, 0), 0, fm.type.trimSpeed * 1.2, 0.7);
  fm.fcs.setModel(model); fm.fcs.setLaw(law); fm.elastic.on = !!process.env.AEL;
  let evals = 0; const orig = fm.applyAerodynamics.bind(fm); fm.applyAerodynamics = (e) => { evals++; return orig(e); };
  for (let i = 0; i < 600; i++) fm.step(1 / 120);                       // warm-up (JIT)
  evals = 0; const N = 6000, t0 = performance.now();
  for (let i = 0; i < N; i++) { fm.input.roll = Math.sin(i / 50); fm.step(1 / 120); }
  const ms = (performance.now() - t0) / N;
  console.log(`${id.padEnd(8)} ${model.padEnd(7)} ${law.padEnd(6)} ${(ms * 1000).toFixed(0).padStart(4)} µs/step · ${(evals / N).toFixed(1)} aero evals/step · ${fm.surfaces.length} strips · ${(ms * 2 / 16.7 * 100).toFixed(2)}% of a 60 fps frame (2 steps)`);
}
