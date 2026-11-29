// Slope / height statistics per landform at the 8 m mesh scale, plus generator timing.  node tools/world-stats.mjs
import { createWorld, REGION, LANDFORMS } from '../src/world/worldgen.js';
import { WORLD } from '../src/config.js';
const w = createWorld(WORLD.seed);
const cells = {};
for (let j = -14; j <= 14; j++) for (let i = -14; i <= 14; i++) { const c = w.cellAt(i, j); (cells[c.land.id] ??= []).push(c); }
console.log('landform      cells   h p5 / p50 / p95 / max        slope>45°  >60°  >70°   sea%   µs');
for (const lf of LANDFORMS) {
  const list = (cells[lf.id] ?? []).slice(0, 6), hs = []; let s45 = 0, s60 = 0, s70 = 0, n = 0, sea = 0;
  const t = performance.now();
  for (const c of list) {
    for (let k = 0; k < 2500; k++) {
      const x = c.x + (Math.sin(k * 12.9898) * 43758.5453 % 1) * 2400, z = c.z + (Math.sin(k * 78.233) * 12543.123 % 1) * 2400;
      const lm = w.landmarksNear(c.x, c.z, 3000).find((m) => m.cell === c || (m.cell.ix === c.ix && m.cell.iz === c.iz));
      if (!process.env.WITH_LM && lm && Math.hypot(x - lm.x, z - lm.z) < lm.R) continue;
      const h = w.height(x, z), sl = Math.hypot(w.height(x + 8, z) - h, w.height(x, z + 8) - h) / 8;
      hs.push(h); n++; if (h < 0) sea++;
      if (sl > 1) s45++; if (sl > 1.73) s60++; if (sl > 2.75) s70++;
    }
  }
  const us = (performance.now() - t) * 1000 / (3 * Math.max(1, n));
  hs.sort((a, b) => a - b);
  const q = (p) => (hs[Math.floor(p * (hs.length - 1))] ?? 0).toFixed(0).padStart(5);
  console.log(`${lf.id.padEnd(12)} ${String((cells[lf.id] ?? []).length).padStart(5)}   ${q(0.05)} ${q(0.5)} ${q(0.95)} ${q(1)}   ${(100 * s45 / n).toFixed(1).padStart(8)}% ${(100 * s60 / n).toFixed(1).padStart(5)}% ${(100 * s70 / n).toFixed(1).padStart(5)}%  ${(100 * sea / n).toFixed(0).padStart(4)}%  ${us.toFixed(1)}`);
}
console.log('region size', REGION, 'm');
