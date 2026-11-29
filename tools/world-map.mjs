// World generator check: PNG map + statistics.  node tools/world-map.mjs [cx cz span res out.png]
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { createWorld, REGION, LANDFORMS } from '../src/world/worldgen.js';
import { renderMap } from '../src/world/mapRender.js';
import { WORLD } from '../src/config.js';

function png(rgba, w, h) {
  const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const [cx = 0, cz = 0, span = 46000, res = 720] = process.argv.slice(2, 6).map(Number);
const out = process.argv[6] ?? 'tools/shots/world.png';
const world = createWorld(WORLD.seed);
const t = performance.now();
const m = renderMap(world, cx, cz, span, res);
const ms = performance.now() - t;
writeFileSync(out, png(m.rgba, res, res));
let min = Infinity, max = -Infinity, sea = 0;
for (const h of m.heights) { if (h < min) min = h; if (h > max) max = h; if (h < 0) sea++; }
console.log(`${out}: ${span / 1000} km square @ (${cx}, ${cz}), ${res}px — ${(ms * 1000 / m.heights.length).toFixed(2)} µs/sample, h ${min.toFixed(0)}..${max.toFixed(0)} m, sea ${(100 * sea / m.heights.length).toFixed(0)}%`);
if (process.env.STATS) {
  const count = {}, lms = {};
  const R = Number(process.env.STATS);
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const c = world.cellAt(i, j); count[c.land.id] = (count[c.land.id] ?? 0) + 1; }
  for (const lm of world.landmarksNear(0, 0, R * REGION)) lms[lm.type] = (lms[lm.type] ?? 0) + 1;
  console.log('landforms in', (2 * R + 1) ** 2, 'cells:', LANDFORMS.map((l) => `${l.id} ${count[l.id] ?? 0}`).join(', '));
  console.log('landmarks:', JSON.stringify(lms));
  let row = '';
  for (let j = -6; j <= 6; j++) { for (let i = -6; i <= 6; i++) row += world.cellAt(i, j).land.id.slice(0, 2) + ' '; row += '\n'; }
  console.log(row);
}
