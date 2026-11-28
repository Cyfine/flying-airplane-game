// FBW test bench: trim/margin, open-loop T2, and closed-loop behaviour per law. `node tools/fbw-test.mjs [id]`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { AIRCRAFT } from '../src/aircraft/types/index.js';
const which = process.argv[2] || 'all';
const w = { iceFactor: 0, groundHeight: () => -5000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -6000, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const D = 180 / Math.PI;
function fly(type, law, seconds, input) {
  const fm = new FlightModel(w, {}, type);
  if (process.env.MODEL) fm.fcs.setModel(process.env.MODEL);
  fm.reset(new Vector3(0, 1500, 0), 0, type.trimSpeed, 0.6);
  fm.fcs.setLaw(law);
  let maxQ = 0, maxAoA = 0, maxG = 0, minG = 9, maxBank = 0, maxP = 0;
  for (let i = 0; i < seconds * 120; i++) {
    input?.(fm, i / 120);
    fm.step(1 / 120);
    const t = fm.telemetry;
    maxQ = Math.max(maxQ, Math.abs(t.q)); maxBank = Math.max(maxBank, Math.abs(t.bank)); maxP = Math.max(maxP, Math.abs(t.p)); maxAoA = Math.max(maxAoA, t.aoa); maxG = Math.max(maxG, t.g); minG = Math.min(minG, t.g);
    if (!isFinite(fm.pos.y)) break;
  }
  return { fm, maxQ, maxAoA, maxG, minG, maxBank, maxP };
}
for (const type of AIRCRAFT) {
  if (which !== 'all' && which !== type.id) continue;
  const fm = new FlightModel(w, {}, type);
  if (process.env.MODEL) fm.fcs.setModel(process.env.MODEL);
  fm.reset(new Vector3(0, 1500, 0), 0, type.trimSpeed, 0.6);
  fm.act.pitch = 0;
  const st = fm.analyze();
  const roots = st.roots.map((r) => `${r.re.toFixed(2)}${r.im ? (r.im > 0 ? '+' : '') + r.im.toFixed(2) + 'i' : ''}`).join(', ');
  console.log(`\n${type.id}: trim ${fm.trim.toFixed(3)} trimAoA ${(fm.trimInfo.alpha * D).toFixed(1)}° margin ${(st.margin * 100).toFixed(0)}cm (${(st.marginMac * 100).toFixed(0)}% MAC)  roots [${roots}]  ${st.unstable ? 'T2=' + st.t2.toFixed(2) + 's' : 'ζ=' + st.zeta?.toFixed(2) + ' ωn=' + st.wn?.toFixed(2)}`);
  for (const law of ['NORMAL', 'SAS', 'DIRECT']) {
    const hold = fly(type, law, 10);
    const pull = fly(type, law, 4, (f, t) => { f.input.pitch = t < 2.5 ? 1 : 0; });
    const roll = fly(type, law, 3, (f, t) => { f.input.roll = t < 1.5 ? 1 : 0; });
    const h = hold.fm.telemetry;
    console.log(`  ${law.padEnd(6)} hands-off 10s: Δalt ${(hold.fm.pos.y - 1500).toFixed(0).padStart(6)}m maxq ${(hold.maxQ * D).toFixed(0).padStart(4)}°/s aoa ${(h.aoa * D).toFixed(1)}° | full pull: maxG ${pull.maxG.toFixed(1)} maxAoA ${(pull.maxAoA * D).toFixed(0)}° | roll 1.5s: max bank ${(roll.maxBank * D).toFixed(0)}° max p ${(roll.maxP * D).toFixed(0)}°/s, end ${(roll.fm.telemetry.bank * D).toFixed(0)}°`);
  }
}
