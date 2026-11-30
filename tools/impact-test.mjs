/**
 * What each aircraft does to each kind of ground:  node tools/impact-test.mjs
 * A dive (80° at cruise speed) and a flat arrival (10°), on soil, sand, rock and half a metre of snow over soil.
 */
import { AIRCRAFT } from '../src/aircraft/types/index.js';
import { impact, GROUND, BLANKET_F, bowlVolume, waterCavity, craterVolume, IMPACTOR } from '../src/physics/Impact.js';   // (Scars.js is loaded further down)

const DEG = Math.PI / 180;
const fmt = (v, n = 1) => (v < 0.095 && v > 0 ? v.toFixed(2) : v.toFixed(n));
let bad = 0;
const check = (ok, msg) => { if (!ok) { bad++; console.log('  ✗ ' + msg); } };

console.log(`blanket factor F = ${BLANKET_F.toFixed(3)}  (rim height = keep·V / 2πR²F)\n`);
for (const [label, ang] of [['dive, 80°', 80], ['flat, 10°', 10]]) {
  console.log(`${label}, at cruise speed — crater width × length × depth (m), volume (m³)`);
  for (const t of AIRCRAFT) {
    const parts = Object.entries(t.parts).map(([kind, p]) => ({ kind, mass: p.mass }));
    const V = t.trimSpeed, vn = V * Math.sin(ang * DEG), vt = V * Math.cos(ang * DEG);
    const row = [];
    let first;
    for (const ground of [{ kind: 'soil' }, { kind: 'sand' }, { kind: 'rock' }, { kind: 'snow', under: 'soil', snowDepth: 0.5 }]) {
      const r = impact(parts, vn, vt, ground);
      first ??= r;
      const b = r.bowls[0];
      row.push(`${ground.kind.padEnd(4)} ` + (b ? `${fmt(2 * b.R)}×${fmt(2 * b.R * b.s)}×${fmt(b.d)} ${fmt(r.bowls.reduce((a, x) => a + x.V, 0))}m³${r.bowls.length > 1 ? '+' + r.bowls[1].ground : ''}` : '—').padEnd(24));
      for (const x of r.bowls) {
        check(x.R > 0 && x.d > 0 && x.rim >= 0 && Number.isFinite(x.V), `${t.id} ${ground.kind}: bad bowl`);
        if (x.d === x.d0) check(Math.abs(bowlVolume(x.R * Math.sqrt(x.s), GROUND[x.ground].aspect) - x.V) < 1e-6 * Math.max(1, x.V), `${t.id} ${ground.kind}: bowl volume ≠ V`);
      }
      check(r.work <= r.energyNormal * 1.001 + 1, `${t.id} ${ground.kind}: digging took more energy (${(r.work / 1e6).toFixed(2)} MJ) than arrived (${(r.energyNormal / 1e6).toFixed(2)} MJ)`);
    }
    console.log(`  ${t.id.padEnd(10)} ${String(Math.round(V * 3.6)).padStart(4)} km/h ${fmt(first.energy / 1e6, 1).padStart(7)} MJ ${fmt(first.tnt, 1).padStart(6)} kg TNT | ${row.join('| ')}`);
  }
  console.log();
}

console.log('one 240 kg engine and the 430 kg airframe around it, straight down onto soil');
for (const U of [10, 20, 30, 50, 80, 120]) {
  const e = craterVolume(240, U, IMPACTOR.engine, GROUND.soil), f = craterVolume(430, U, IMPACTOR.frame, GROUND.soil);
  console.log(`  ${String(U).padStart(3)} m/s  engine ${fmt(e, 2)} m³   airframe ${fmt(f, 2)} m³`);
}
console.log('\nwater: transient cavity radius (it sets the splash and the wavelength of the rings)');
for (const t of AIRCRAFT.filter((x) => ['trainer', 'jet', 'flanker', 'ekranoplan'].includes(x.id))) {
  const m = Object.values(t.parts).reduce((a, p) => a + p.mass, 0);
  console.log(`  ${t.id.padEnd(10)} at 40 m/s into the water: R = ${fmt(waterCavity(m, 40).R)} m`);
}
// ---------------------------------------------------------------- the stamps: what is dug out comes down again
{
  const { ScarField, bowl, groove } = await import('../src/world/Scars.js');
  const integrate = (S, x0, x1, z0, z1, d = 0.05) => { let dug = 0, piled = 0; for (let x = x0; x < x1; x += d) for (let z = z0; z < z1; z += d) { const h = S.height(x + d / 2, z + d / 2); if (h < 0) dug -= h * d * d; else piled += h * d * d; } return [dug, piled]; };
  console.log('\nstamps — volume dug and volume piled up, integrated over the ground (m³)');
  for (const [kind, vn, vt] of [['soil', 100, 0], ['soil', 60, 80], ['sand', 100, 20]]) {
    const r = impact([{ kind: 'engine', mass: 1300 }, { kind: 'fuselage', mass: 4460 }], vn, vt, { kind });
    const b = r.bowls[0], S = new ScarField(512, 64);
    S.add(bowl({ x: 100.3, z: 200.7, R: b.R, s: b.s, ax: 0.6, az: 0.8, d: b.d, d0: b.d0, rim: b.rim, lean: 0.75 * (1 - 1 / b.s) }));
    const reach = 3 * b.R * b.s, [dug, piled] = integrate(S, 100.3 - reach, 100.3 + reach, 200.7 - reach, 200.7 + reach);
    const keep = GROUND[kind].keep;
    console.log(`  bowl in ${kind}, ${vn}/${vt} m/s: law ${fmt(b.V, 2)}  dug ${fmt(dug, 2)}  piled ${fmt(piled, 2)}  (keep ${keep}: ${fmt(keep * b.V, 2)})`);
    check(Math.abs(dug - b.V) < 0.12 * b.V, `bowl in ${kind}: dug ${dug.toFixed(2)} ≠ ${b.V.toFixed(2)}`);
    check(Math.abs(piled - keep * b.V) < 0.15 * b.V, `bowl in ${kind}: piled ${piled.toFixed(2)} ≠ ${(keep * b.V).toFixed(2)}`);
  }
  {
    const S = new ScarField(512, 64), keep = GROUND.snow.keep;
    S.add(groove({ x: 10, z: 10, x1: 30, z1: 10, w: 0.6, d: 0.2, berm: 1.4 * keep, g: 3 }));
    const [dug, piled] = integrate(S, 8, 32, 8, 12, 0.02);
    console.log(`  track in snow, 20 m: dug ${fmt(dug, 2)}  piled ${fmt(piled, 2)}  (keep ${keep}: ${fmt(keep * dug, 2)})`);
    check(Math.abs(piled - keep * dug) < 0.12 * dug, 'track: berms do not hold what was pushed aside');
  }
  {
    // index, save and load: the same ground afterwards, and nothing anywhere else
    const S = new ScarField(512, 64);
    for (let i = 0; i < 30; i++) S.add(bowl({ x: 500 + i * 7.3, z: -40 + i * 3.1, R: 0.5 + (i % 5) * 0.4, s: 1 + (i % 3), ax: Math.cos(i), az: Math.sin(i), d: 0.3, rim: 0.05, g: i % 4, sc: i % 2 ? 0.5 : 0 }));
    S.add(groove({ x: 505, z: -30, x1: 520, z1: -12, w: 0.8, d: 0, d1: 0.2, g: 3, snow: 1 }));
    S.killTree(12.3, 45.6);
    const T = new ScarField(512, 64);
    check(T.load(JSON.parse(JSON.stringify(S.serialize()))), 'load refused its own save');
    let worst = 0;
    for (let i = 0; i < 4000; i++) { const x = 480 + Math.random() * 260, z = -60 + Math.random() * 140; worst = Math.max(worst, Math.abs(S.height(x, z) - T.height(x, z))); }
    console.log(`  save → load: ${T.count} stamps, largest difference in height ${worst.toExponential(1)} m, tree remembered: ${T.treeGone(12.3, 45.6)}`);
    check(T.count === S.count && worst < 2e-3 && T.treeGone(12.3, 45.6), 'save/load changed the ground');
    check(S.height(-3000, 9000) === 0, 'height change far from any stamp');
    const before = S.count; S.removeWhere((s) => s.snow); check(S.count === before - 1 && Math.abs(S.height(512.5, -21) - T.height(512.5, -21)) > 0.01, 'the snow track did not melt away');
    S.clear(); check(S.count === 0 && S.chunks.size === 0 && S.height(520, -30) === 0, 'clear left something behind');
  }
}

console.log(bad ? `\n${bad} check(s) failed` : '\nall checks passed');
process.exit(bad ? 1 : 0);
