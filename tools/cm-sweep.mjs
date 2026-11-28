import { FlightModel } from '../src/aircraft/FlightModel.js';
import { byId } from '../src/aircraft/types/index.js';
const w = { iceFactor: 0, groundHeight: () => -9000, groundNormal: (x, z, o) => o.set(0, 1, 0), waterHeight: () => -9500, forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0) };
const fm = new FlightModel(w, {}, byId(process.argv[2] ?? 'x29'));
const rows = [];
for (let a = -180; a <= 180; a += 15) {
  const r = [-1, 0, 1].map((u) => fm.evalCanonical(a / 57.3, 100, 0, { pitch: u, roll: 0, yaw: 0 }, 0).moment / 1000);
  rows.push(`${String(a).padStart(5)}° M(u=-1) ${r[0].toFixed(0).padStart(6)}  M(0) ${r[1].toFixed(0).padStart(6)}  M(+1) ${r[2].toFixed(0).padStart(6)} kNm ${r[0] > 0 ? ' <-- cannot push nose down' : ''}${r[2] < 0 ? ' <-- cannot raise nose' : ''}`);
}
console.log(rows.join('\n'));
