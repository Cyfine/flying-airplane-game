// Damaged-aircraft control: the same damage, four flight-computer models. `node tools/fcs-models.mjs`
import { Vector3 } from 'three';
import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
import { MODELS } from '../src/aircraft/FlightControl.js';
const w = { iceFactor: 0, groundHeight: () => -9000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -9500, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const D = 57.3, dt = 1 / 120;
const pick = (fm, role) => {
  const S = fm.surfaces;
  if (role === 'wingtip') return S.filter((s) => s.isWing && s.pos.x < 0).sort((a, b) => a.pos.x - b.pos.x)[0];
  if (role === 'pitch') return S.filter((s) => !s.isWing && s.mix.pitch && s.pos.x <= 0).sort((a, b) => Math.abs(b.mix.pitch) - Math.abs(a.mix.pitch))[0];
  return S.filter((s) => !s.isWing && s.mix.yaw).sort((a, b) => Math.abs(b.mix.yaw) - Math.abs(a.mix.yaw))[0];
};
const cases = process.argv.slice(2).length ? process.argv.slice(2) : ['trainer:wingtip:0.4', 'jet:wingtip:0.35', 'x29:pitch:0.5', 'trainer:yaw:0.7'];
for (const c of cases) {
  const [id, role, frac] = c.split(':');
  console.log(`\n${id}: ${role} −${Number(frac) * 100}%`);
  for (const m of MODELS) {
    const fm = new FlightModel(w, {}, byId(id));
    fm.reset(new Vector3(0, 3000, 0), 0, fm.type.trimSpeed * 1.15, 0.7);
    fm.fcs.setModel(m);
    let t = 0;
    for (; t < 3; t += dt) fm.step(dt);
    const s = pick(fm, role);
    fm.damageSurface(s.name, Number(frac));
    const y0 = fm.pos.y; let maxBank = 0, maxRate = 0, sat = 0, n = 0;
    for (; t < 13; t += dt) {
      fm.step(dt);
      const tm = fm.telemetry;
      maxBank = Math.max(maxBank, Math.abs(tm.bank)); maxRate = Math.max(maxRate, Math.hypot(tm.p, tm.q, tm.r));
      if (Math.max(Math.abs(fm.cmd.pitch), Math.abs(fm.cmd.roll), Math.abs(fm.cmd.yaw)) > 0.97) sat++;
      n++;
    }
    const tm = fm.telemetry;
    console.log(`  ${m.padEnd(9)} max bank ${(maxBank * D).toFixed(0).padStart(4)}°  max |ω| ${(maxRate * D).toFixed(0).padStart(4)}°/s  Δalt ${(fm.pos.y - y0).toFixed(0).padStart(6)} m  end bank ${(tm.bank * D).toFixed(0).padStart(4)}° α ${(tm.aoa * D).toFixed(1).padStart(5)}°  saturated ${((sat / n) * 100).toFixed(0)}%${fm.fcs.recovering ? '  RECOVERY' : ''}`);
  }
}
