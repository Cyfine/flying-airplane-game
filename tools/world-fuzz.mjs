import { createWorld } from '../src/world/worldgen.js';
const w = createWorld(20220616);
let bad = 0, n = 0, lo = 1e9, hi = -1e9;
let s = 12345; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
for (const pitch of [8, 32, 128, 512]) {
  w.setPitch(pitch);
  for (let i = 0; i < 80000; i++) {
    const x = (rnd() - 0.5) * 4e5, z = (rnd() - 0.5) * 4e5;
    const h = w.sampleAttr(x, z);
    n++; if (!(h === h) || Math.abs(h) > 6000 || w.attr.some((a) => a !== a)) bad++;
    lo = Math.min(lo, h); hi = Math.max(hi, h);
  }
}
w.setPitch(8);
console.log('samples', n, 'bad', bad, 'range', lo.toFixed(0), hi.toFixed(0));
// lakes hold water: every point on a ring just outside each lake is above its level
const lms = w.landmarksNear(0, 0, 160000).filter((m) => m.lake);
let leaks = 0, inside = 0;
for (const m of lms) {
  const k = m.lake; let ok = true, wet = 0;
  for (let a = 0; a < 64; a++) {
    const c = Math.cos(a * Math.PI / 32), sn = Math.sin(a * Math.PI / 32);
    if (w.height(k.x + c * k.r * 1.02, k.z + sn * k.r * 1.02) < k.level + 0.3) ok = false;
    if (w.height(k.x + c * k.r * 0.3, k.z + sn * k.r * 0.3) < k.level - 0.5) wet++;
  }
  if (!ok) { leaks++; console.log('leak', m.type, m.x | 0, m.z | 0); }
  if (wet < 48) { inside++; console.log('shallow', m.type, m.x | 0, m.z | 0, wet); }
}
console.log('lakes', lms.length, 'leaky', leaks, 'mostly dry', inside);
// pitch consistency: how far coarse sampling departs from the fine surface (m, p50/p99)
for (const pitch of [32, 128, 512]) {
  const d = [];
  for (let i = 0; i < 20000; i++) {
    const x = (rnd() - 0.5) * 2e5, z = (rnd() - 0.5) * 2e5;
    w.setPitch(8); const a = w.height(x, z); w.setPitch(pitch); d.push(Math.abs(w.height(x, z) - a));
  }
  d.sort((a, b) => a - b);
  console.log('pitch', pitch, 'Δh p50', d[10000].toFixed(1), 'p99', d[19800].toFixed(1), 'max', d[19999].toFixed(1));
}
