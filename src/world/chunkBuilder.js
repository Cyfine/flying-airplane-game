/**
 * Pure chunk builder: heights, normals and tree placements for one chunk.
 * Runs inside the worker; the main thread can call it directly as a fallback.
 */
import { createHeightfield, sampleGrid } from './heightfield.js';

let hf = null;
let hfSeed = null;

export function buildChunk({ id, cx, cz, size, seg, seed, maxTrees }) {
  if (hfSeed !== seed) { hf = createHeightfield(seed); hfSeed = seed; }
  const row = seg + 1;
  const cell = size / seg;
  const ox = cx * size, oz = cz * size;

  // Padded height grid (one ring outside the chunk) -> normals agree across chunk borders.
  const pr = seg + 3;
  const hp = new Float32Array(pr * pr);
  for (let j = 0; j < pr; j++) {
    for (let i = 0; i < pr; i++) hp[j * pr + i] = hf.height(ox + (i - 1) * cell, oz + (j - 1) * cell);
  }

  const positions = new Float32Array(row * row * 3);
  const normals = new Float32Array(row * row * 3);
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

  // Trees on a jittered global grid: deterministic, seamless across chunks.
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
      const density = hf.forest(wx, wz);
      if (r3 > density * 0.9 + 0.012) continue;
      const h = sampleGrid(heights, seg, cell, lx, lz);
      if (h < 3.5 || h > 430) continue;
      const vi = Math.round(lz / cell) * row + Math.round(lx / cell);
      if (normals[vi * 3 + 1] < 0.84) continue;               // too steep
      const r4 = hf.hash(gx + 31, gz - 17), r5 = hf.hash(gx - 101, gz + 53);
      const pine = h > 160 ? r4 < 0.9 : r4 < 0.38;
      const scale = 0.7 + r5 * 0.65;
      trees.push(wx, h, wz, scale, r4 * Math.PI * 2, pine ? 1 : 0, r5);
    }
  }
  const treeCount = Math.min(trees.length / 7, maxTrees);
  const treeData = new Float32Array(trees.slice(0, treeCount * 7));

  return { id, cx, cz, positions, normals, heights, trees: treeData, minH, maxH };
}
