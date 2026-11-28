// Passive aeroelastic stability (DIRECT, no computer), 3 s after a tip kick. `node tools/flutter-scan.mjs [k…]`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { AIRCRAFT } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -30000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -30000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const ks = process.argv.slice(2).map(Number).length ? process.argv.slice(2).map(Number) : [0.9, 1.1, 1.3];
for (const T of AIRCRAFT) {
  const row = [];
  for (const k of ks) {
    const fm = new FlightModel(w, {}, T), V = (T.vne ?? 100) * k;
    fm.reset(new Vector3(0, 1000, 0), 0, V, 0.5); fm.elastic.on = true; fm.fcs.setLaw('NORMAL');
    for (let t = 0; t < 1; t += 1 / 120) { fm.vel.setLength(V); fm.step(1 / 120); }
    for (const s of fm.surfaces) if (s.el) s.el.hd = 0.3;       // kick, then hold 1 g level and watch
    let mid = 0, hd = 0;
    for (let t = 0; t < 3; t += 1 / 120) {
      fm.vel.setLength(V); fm.step(1 / 120);
      const x = Math.max(...fm.surfaces.filter((q) => q.el).map((q) => Math.abs(q.el.hd)));
      if (t > 1 && t < 2) mid = Math.max(mid, x); else if (t > 2) hd = Math.max(hd, x);
    }
    hd = hd > 0.3 && hd > mid * 0.9 ? hd : 0;                     // sustained or growing, and not small
    row.push(`${k}: ${hd > 0 ? 'FLUTTER' : 'ok'} (${(hd * 100).toFixed(1)} cm/s)`);
  }
  console.log(`${T.id.padEnd(11)} f_h ${fm2(T)} · ${row.join('  ')}`);
}
function fm2(T) { const f = new FlightModel(w, {}, T); return `${f.elastic.fh} / ${f.elastic.ft.toFixed(1)} Hz`; }
