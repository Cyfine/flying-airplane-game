/**
 * Terrain worker: builds chunk vertex data + tree placements off the main thread and
 * transfers the buffers back zero-copy.
 */
import { buildChunk } from './chunkBuilder.js';

self.onmessage = (e) => {
  const d = buildChunk(e.data);
  self.postMessage(d, [d.positions.buffer, d.normals.buffer, d.heights.buffer, d.trees.buffer]);
};
