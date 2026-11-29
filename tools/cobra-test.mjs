// The limiter-override pitch-up (Pugachev cobra) per aircraft and preset. `node tools/cobra-test.mjs`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
import { presetDesign } from '../src/aircraft/fcsDesigns.js';
const w = { iceFactor: 0, groundHeight: () => 0, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => 0, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const DEG = 180 / Math.PI;
for (const [id, preset, V, hold] of [['flanker', 'su27', 115, 1.4], ['flanker', 'su27', 130, 1.2], ['flanker', 'f16', 115, 1.4], ['x29', 'su27', 110, 1.2], ['jet', 'su27', 100, 1.2]]) {
  const T = byId(id), fm = new FlightModel(w, {}, T);
  fm.structure.mode = 'real'; let broke = ''; fm.events.structure = (k, p) => { if (k === 'fail') broke = p; }; fm.events.fcs = () => {};
  fm.reset(new Vector3(0, 2500, 0), 0, V, 0.9);
  fm.fcs.setLaw('NORMAL'); fm.fcs.setDesign(presetDesign(preset));
  for (let t = 0; t < 2; t += 1 / 120) fm.step(1 / 120);
  const a0 = fm.pos.y; let aMax = 0, thMax = 0, vMin = 1e9, gMax = 0, log = '';
  for (let t = 0; t < 9; t += 1 / 120) {
    const pull = t < hold;
    fm.input.override = t < hold + 1.2; fm.input.pitch = pull ? 1 : t < hold + 1.2 ? -1 : 0;
    fm.step(1 / 120);
    const tl = fm.telemetry;
    aMax = Math.max(aMax, tl.aoa); thMax = Math.max(thMax, tl.pitch); vMin = Math.min(vMin, tl.airspeed); gMax = Math.max(gMax, tl.g);
    if (Math.abs((t * 2) % 1) < 1 / 240) log += ` t${t.toFixed(1)} α${(tl.aoa * DEG).toFixed(0)} θ${(tl.pitch * DEG).toFixed(0)} V${(tl.airspeed * 3.6).toFixed(0)}`;
    if (fm.state === 'crashed') break;
  }
  const tl = fm.telemetry;
  console.log(`${id}/${preset} @${(V * 3.6).toFixed(0)}km/h: αmax ${(aMax * DEG).toFixed(0)}° θmax ${(thMax * DEG).toFixed(0)}° Vmin ${(vMin * 3.6).toFixed(0)} gmax ${gMax.toFixed(1)} Δalt ${(fm.pos.y - a0).toFixed(0)} end α ${(tl.aoa * DEG).toFixed(0)}° bank ${(tl.bank * DEG).toFixed(0)}° ${fm.state} ${fm.fcs.law} ${broke}\n  ${log}`);
}
