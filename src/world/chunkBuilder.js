/**
 * Pure chunk builder: heights, normals, biome attributes and tree placements for one chunk at
 * one level of detail. Runs inside the worker; the main thread can call it directly as a fallback.
 * Also renders map tiles (same world function, seen from above).
 */
import { createHeightfield, sampleGrid, diagAD } from './heightfield.js';
import { renderMap } from './mapRender.js';

let hf = null;
let hfSeed = null;
const world = (seed) => { if (hfSeed !== seed) { hf = createHeightfield(seed); hfSeed = seed; } return hf; };
const u8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));

export function buildMap({ id, seed, cx, cz, span, res }) {
  world(seed).setPitch(8);
  const m = renderMap(hf, cx, cz, span, res);
  return { id, map: true, cx, cz, span, res, rgba: m.rgba };
}

/**
 * @param job { id, lod, cx, cz, size, seg, seed, maxTrees, skirt }
 * Vertex layout: (seg+1)² grid vertices, then 4·(seg+1) skirt vertices (z-, z+, x-, x+ edges)
 * hanging `skirt` metres below the border, so a coarser neighbour never shows a crack.
 */
export function buildChunk({ id, lod = 0, cx, cz, size, seg, seed, maxTrees = 0, skirt = 0 }) {
  world(seed);
  const row = seg + 1;
  const cell = size / seg;
  hf.setPitch(cell);
  const ox = cx * size, oz = cz * size;
  const A = hf.attr;

  // Padded height grid (one ring outside the chunk) -> normals agree across chunk borders.
  const pr = seg + 3;
  const hp = new Float32Array(pr * pr);
  const nv = row * row + 4 * row;
  const biomeA = new Uint8Array(nv * 4), biomeB = new Uint8Array(nv * 4);
  const forestF = lod === 0 ? new Float32Array(row * row) : null, pineF = lod === 0 ? new Float32Array(row * row) : null, shiftF = lod === 0 ? new Float32Array(row * row) : null;
  for (let j = 0; j < pr; j++) {
    for (let i = 0; i < pr; i++) {
      const x = ox + (i - 1) * cell, z = oz + (j - 1) * cell;
      if (i === 0 || j === 0 || i === pr - 1 || j === pr - 1) { hp[j * pr + i] = hf.height(x, z); continue; }
      hp[j * pr + i] = hf.sampleAttr(x, z);
      const k = (j - 1) * row + (i - 1), o = k * 4;
      const woods = hf.forest(x, z) * Math.min(1, A[6]);
      biomeA[o] = u8(A[0]); biomeA[o + 1] = u8(A[1]); biomeA[o + 2] = u8(A[2]); biomeA[o + 3] = u8(A[3]);
      biomeB[o] = u8((A[4] + 700) / 2800); biomeB[o + 1] = u8(A[5]); biomeB[o + 2] = u8(woods); biomeB[o + 3] = u8(A[7]);
      if (lod === 0) { forestF[k] = A[6]; pineF[k] = A[7]; shiftF[k] = A[4]; }
    }
  }

  const positions = new Float32Array(nv * 3);
  const normals = new Float32Array(nv * 3);
  const heights = new Float32Array(row * row);
  let minH = Infinity, maxH = -Infinity;
  for (let j = 0; j < row; j++) {
    for (let i = 0; i < row; i++) {
      const k = j * row + i;
      const h = hp[(j + 1) * pr + i + 1];
      heights[k] = h;
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
      positions[k * 3] = i * cell;
      positions[k * 3 + 1] = h;
      positions[k * 3 + 2] = j * cell;
      const nx = hp[(j + 1) * pr + i] - hp[(j + 1) * pr + i + 2];
      const nz = hp[j * pr + i + 1] - hp[(j + 2) * pr + i + 1];
      const ny = 2 * cell;
      const inv = 1 / Math.hypot(nx, ny, nz);
      normals[k * 3] = nx * inv;
      normals[k * 3 + 1] = ny * inv;
      normals[k * 3 + 2] = nz * inv;
    }
  }
  // skirts: copies of the border vertices, dropped
  let s = row * row;
  const copy = (k) => {
    for (let c = 0; c < 3; c++) { positions[s * 3 + c] = positions[k * 3 + c]; normals[s * 3 + c] = normals[k * 3 + c]; }
    positions[s * 3 + 1] -= skirt;
    for (let c = 0; c < 4; c++) { biomeA[s * 4 + c] = biomeA[k * 4 + c]; biomeB[s * 4 + c] = biomeB[k * 4 + c]; }
    s++;
  };
  for (let i = 0; i < row; i++) copy(i);
  for (let i = 0; i < row; i++) copy(seg * row + i);
  for (let j = 0; j < row; j++) copy(j * row);
  for (let j = 0; j < row; j++) copy(j * row + seg);

  // Triangles: each cell split along its flatter diagonal, then the four skirt strips (wound to face outward).
  const index = new Uint16Array(seg * seg * 6 + 4 * seg * 6);
  let o = 0;
  for (let j = 0; j < seg; j++) {
    for (let i = 0; i < seg; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
      if (diagAD(heights[a], heights[b], heights[c], heights[d])) {
        index[o++] = a; index[o++] = c; index[o++] = d;
        index[o++] = a; index[o++] = d; index[o++] = b;
      } else {
        index[o++] = a; index[o++] = c; index[o++] = b;
        index[o++] = b; index[o++] = c; index[o++] = d;
      }
    }
  }
  const s0 = row * row;
  const strip = (top, base, flip) => {
    for (let i = 0; i < seg; i++) {
      const t0 = top(i), t1 = top(i + 1), b0 = base + i, b1 = base + i + 1;
      if (flip) { index[o++] = t0; index[o++] = b0; index[o++] = t1; index[o++] = t1; index[o++] = b0; index[o++] = b1; }
      else { index[o++] = t0; index[o++] = t1; index[o++] = b0; index[o++] = t1; index[o++] = b1; index[o++] = b0; }
    }
  };
  strip((i) => i, s0, false);                          // z- edge
  strip((i) => seg * row + i, s0 + row, true);         // z+ edge
  strip((j) => j * row, s0 + 2 * row, true);           // x- edge
  strip((j) => j * row + seg, s0 + 3 * row, false);    // x+ edge

  // Trees on a jittered global grid: deterministic, seamless across chunks. Nearest level only.
  let treeData = new Float32Array(0);
  if (lod === 0 && maxTrees > 0) {
    const step = 13;
    const trees = [];
    const g0x = Math.ceil(ox / step), g1x = Math.floor((ox + size) / step);
    const g0z = Math.ceil(oz / step), g1z = Math.floor((oz + size) / step);
    for (let gz = g0z; gz < g1z && trees.length < maxTrees * 7; gz++) {
      for (let gx = g0x; gx < g1x; gx++) {
        const r1 = hf.hash(gx, gz), r2 = hf.hash(gx + 7919, gz), r3 = hf.hash(gx, gz + 104729);
        const wx = (gx + r1 * 0.9) * step, wz = (gz + r2 * 0.9) * step;
        const lx = wx - ox, lz = wz - oz;
        if (lx < 0 || lz < 0 || lx >= size || lz >= size) continue;
        const vi = Math.round(lz / cell) * row + Math.round(lx / cell);
        const f = forestF[vi];
        if (f <= 0.01) continue;
        if (r3 > hf.forest(wx, wz) * Math.min(1.4, f) * 0.9 + 0.012 * Math.min(1, f)) continue;
        const h = sampleGrid(heights, seg, cell, lx, lz);
        const shift = Math.max(-300, shiftF[vi]) * 0.8;
        if (h < 3.5 || h > 430 + shift) continue;              // beach … treeline
        if (normals[vi * 3 + 1] < 0.84) continue;               // too steep
        if (hf.waterLevel(wx, wz) > h) continue;                // lake bed
        const r4 = hf.hash(gx + 31, gz - 17), r5 = hf.hash(gx - 101, gz + 53);
        const pine = h > 160 + shift ? r4 < 0.9 : r4 < pineF[vi];
        const scale = 0.7 + r5 * 0.65;
        trees.push(wx, h, wz, scale, r4 * Math.PI * 2, pine ? 1 : 0, r5);
      }
    }
    const treeCount = Math.min(trees.length / 7, maxTrees);
    treeData = new Float32Array(trees.slice(0, treeCount * 7));
  }

  return { id, lod, cx, cz, positions, normals, heights, biomeA, biomeB, index, trees: treeData, minH, maxH: Math.max(maxH, minH + 1) };
}
