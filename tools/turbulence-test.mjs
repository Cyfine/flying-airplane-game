/** Statistics of the 3D noise and of the gust field: is σ what the model asks for, and what do the spectra look like? */
import { createNoise3D } from '../src/math/noise.js';
import { AirMass } from '../src/world/AirMass.js';
import { Vector3 } from 'three';

const n = createNoise3D(7);
const N = 200000;
let s2 = 0;
for (let i = 0; i < N; i++) { const v = n(Math.random() * 1000, Math.random() * 1000, Math.random() * 1000); s2 += v * v; }
console.log(`noise3D rms ${Math.sqrt(s2 / N).toFixed(3)} (want 1.000)`);

const flat = { groundHeight: () => 0, heightfield: { height: () => 0, waterLevel: () => -10, baseAt: () => 0 } };
const seasons = { uniforms: { uWindSpeed: { value: 8 }, uWindAz: { value: 0.6 }, uThermals: { value: 0 } } };
const air = new AirMass(flat, { heightAt: () => -10 }, seasons, 1);
const w = new Vector3(), g = new Vector3();
for (const agl of [10, 50, 200, 600, 2000]) {
  air.windAt(0, agl, 0, w);
  const sigma = air.gustField();
  let su = 0, sw = 0, dRoll = 0;
  const M = 40000, g2 = new Vector3();
  for (let i = 0; i < M; i++) {
    const x = i * 3.1;                                   // fly straight through it
    air.gustAt(x, agl, 0, g); air.gustAt(x, agl, 10, g2);   // and 10 m to the side (a wing span)
    su += g.x * g.x; sw += g.y * g.y; dRoll += (g.y - g2.y) ** 2;
  }
  console.log(`agl ${String(agl).padStart(5)} m  wind ${w.length().toFixed(1)}  σ ${sigma.toFixed(2)}  measured σu ${Math.sqrt(su / M).toFixed(2)} σw ${Math.sqrt(sw / M).toFixed(2)}  Δw over 10 m span rms ${Math.sqrt(dRoll / M).toFixed(2)} m/s`);
}
