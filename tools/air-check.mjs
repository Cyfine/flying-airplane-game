// Lee-wave / ridge-lift field check: node tools/air-check.mjs [speed az x z]
import { Vector3 } from 'three';
import { createWorld } from '../src/world/worldgen.js';
import { AirMass } from '../src/world/AirMass.js';
import { WORLD } from '../src/config.js';

const [speed = 7, az = 0, x0 = 7591, z0 = -66] = process.argv.slice(2).map(Number);
const hf = createWorld(WORLD.seed);
const terrain = { heightfield: hf, groundHeight: (x, z) => hf.height(x, z) };
const seasons = { uniforms: { uWindSpeed: { value: speed }, uWindAz: { value: az }, uThermals: { value: 0 } } };
const air = new AirMass(terrain, { heightAt: () => 0 }, seasons, WORLD.seed);
const ux = Math.cos(az), uz = Math.sin(az), out = new Vector3();
console.log(`wind ${speed} m/s towards (${ux.toFixed(2)}, ${uz.toFixed(2)}); section through (${x0}, ${z0}) along the wind`);
console.log('  d(km)  ground   w@+300agl  w@crest+500  w@6km   rotor');
for (let d = -4000; d <= 14000; d += 1000) {
  const x = x0 + ux * d, z = z0 + uz * d, g = Math.max(0, hf.height(x, z));
  const row = [g + 300, 3000, 6000].map((y) => { air.windAt(x, y, z, out); return out.y.toFixed(1).padStart(7); });
  air.windAt(x, g + 300, z, out);
  console.log(`${(d / 1000).toFixed(0).padStart(6)}  ${g.toFixed(0).padStart(6)}  ${row.join('    ')}   ${air.last.rotor.toFixed(1)}`);
}
let lens = [];
for (let i = 0; i < 60; i++) lens = air.lenticulars(x0 + ux * 4000, z0 + uz * 4000);
console.log('lenticulars near:', lens.length, lens.slice(0, 6).map((l) => `(${l.x.toFixed(0)}, ${l.z.toFixed(0)}) y ${l.y.toFixed(0)} size ${l.size.toFixed(2)} W0 ${l.W0.toFixed(1)}`).join('  '));
const t = performance.now(); for (let i = 0; i < 20000; i++) air.windAt(x0 + (i % 100) * 3, 1500, z0 + i * 0.1, out);
console.log('windAt µs/call', ((performance.now() - t) / 20).toFixed(1));
