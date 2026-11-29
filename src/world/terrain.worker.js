/**
 * Terrain worker: builds chunk vertex data + tree placements (and map tiles) off the main
 * thread and transfers the buffers back zero-copy.
 */
import { buildChunk, buildMap } from './chunkBuilder.js';

self.onmessage = (e) => {
  if (e.data.map) {
    const m = buildMap(e.data);
    self.postMessage(m, [m.rgba.buffer]);
    return;
  }
  const d = buildChunk(e.data);
  self.postMessage(d, [d.positions.buffer, d.normals.buffer, d.heights.buffer, d.biomeA.buffer, d.biomeB.buffer, d.index.buffer, d.trees.buffer]);
};
