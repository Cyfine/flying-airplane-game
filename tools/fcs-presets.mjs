// Every preset on every aircraft the fly-by-wire is tuned for (whether or not the real one had a computer): bench report + a hands-off minute + a few manoeuvres.
// `node tools/fcs-presets.mjs [typeId…]`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { AIRCRAFT } from '../src/aircraft/types/index.js';
import { PRESETS, presetDesign, encodeDesign, decodeDesign, makeDesign } from '../src/aircraft/fcsDesigns.js';
import { benchSync } from '../src/aircraft/FcsBench.js';

const w = { iceFactor: 0, groundHeight: () => 0, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => 0, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const ids = process.argv.slice(2);
const DEG = 180 / Math.PI;
const TUNED = new Set(['trainer', 'glider', 'jet', 'seaplane', 'x29', 'flanker', 'ekranoplan', 'u2', 'gossamer']);   // the last two fly on cables as built, and keep their computer for whoever switches it on
for (const T of AIRCRAFT) {
  if (ids.length ? !ids.includes(T.id) : !TUNED.has(T.id)) continue;
  console.log(`\n${T.id}  (maxG ${T.maxG}, trim ${T.trimSpeed} m/s)`);
  for (const P of PRESETS) {
    const d = presetDesign(P.id);
    const rt = decodeDesign(encodeDesign(d));
    if (JSON.stringify(rt) !== JSON.stringify(d)) console.log('   !! share code does not round-trip');
    const alt = Math.max(T.start?.agl ?? 0, 600);
    const b = benchSync(T, d, { speed: T.start?.speed ?? T.trimSpeed * 1.3, alt });
    const m = b.m;
    // hands-off for 40 s, then a hard pull, then a hard roll
    const fm = new FlightModel(w, {}, T);
    fm.structure.mode = 'real';
    let broke = '';
    fm.events.structure = (k, p) => { if (k === 'fail') broke = p; };
    fm.events.fcs = () => {};
    fm.reset(new Vector3(0, alt, 0), 0, T.start?.speed ?? T.trimSpeed * 1.3, T.start?.throttle ?? 0.6);
    fm.fcs.setLaw('NORMAL'); fm.fcs.setDesign(d);
    const alt0 = fm.pos.y;
    let bankMax = 0, gMax = 0, aMax = 0, pMax = 0, law = "";
    for (let t = 0; t < 40; t += 1 / 120) { fm.step(1 / 120); bankMax = Math.max(bankMax, Math.abs(fm.telemetry.bank)); }
    const dAlt = fm.pos.y - alt0;
    for (let t = 0; t < 5; t += 1 / 120) { fm.input.pitch = 1; fm.step(1 / 120); gMax = Math.max(gMax, fm.telemetry.g); aMax = Math.max(aMax, fm.telemetry.aoa); }
    fm.input.pitch = 0;
    for (let t = 0; t < 3; t += 1 / 120) fm.step(1 / 120);
    for (let t = 0; t < 2; t += 1 / 120) { fm.input.roll = 1; fm.step(1 / 120); pMax = Math.max(pMax, Math.abs(fm.telemetry.p)); }
    fm.input.roll = 0; law = fm.fcs.law + (fm.fcs.degraded ? `(${fm.fcs.degraded})` : '');
    console.log(`  ${P.id.padEnd(8)} L${b.level}${b.unstable ? '!' : ' '} delay ${(m.delay * 1000 || 0).toFixed(0).padStart(3)}ms ζ ${(m.zeta ?? NaN).toFixed(2)} CAP ${(m.cap ?? NaN).toFixed(2)} Δnz ${(m.dnz ?? NaN).toFixed(2)} τr ${(m.tauRoll ?? NaN).toFixed(2)} p ${(m.rollRate ?? 0).toFixed(0)}${b.roll.unit} | hands-off Δalt ${dAlt.toFixed(0).padStart(5)} bank ${(bankMax * DEG).toFixed(0)}° | pull ${gMax.toFixed(1)}g α ${(aMax * DEG).toFixed(0)}° roll ${(pMax * DEG).toFixed(0)}°/s ${fm.state} ${law}${broke ? ' BROKE ' + broke : ''}`);
  }
}
void makeDesign;
