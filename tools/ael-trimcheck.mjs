// Does each type still start in trim with elastic wings? `node tools/ael-trimcheck.mjs`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { AIRCRAFT } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => 0, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => 0, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
for (const T of AIRCRAFT) {
  const out = [];
  for (const ael of [false, true]) {
    const fm = new FlightModel(w, {}, T); fm.structure.mode = 'real'; let broke = '';
    fm.events.structure = (k, p) => { if (k === 'fail') broke = p; };
    const st = T.start, agl = Math.max(st.agl, 30);
    fm.reset(new Vector3(0, agl, 0), 0, st.speed, st.throttle ?? 0.5); fm.elastic.on = ael;
    let nzMax = 0, nzMin = 9, hMax = 0;
    for (let t = 0; t < 6; t += 1 / 120) {
      fm.step(1 / 120);
      if (t < 2) { nzMax = Math.max(nzMax, fm.telemetry.g); nzMin = Math.min(nzMin, fm.telemetry.g); }
      for (const s of fm.surfaces) if (s.el) hMax = Math.max(hMax, Math.abs(s.el.h) / s.el.y);
    }
    out.push(`${ael ? 'elastic' : 'rigid  '} nz ${nzMin.toFixed(2)}..${nzMax.toFixed(2)} Δalt ${(fm.pos.y - agl).toFixed(0).padStart(4)}${ael ? ` h/y ${(hMax * 100).toFixed(0)}%` : ''}${broke ? ' BROKE ' + broke : ''}`);
  }
  console.log(T.id.padEnd(11), out.join('  |  '));
}
