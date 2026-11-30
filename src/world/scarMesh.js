/**
 * The mesh for scarred ground. A terrain cell (8 m) touched by a stamp is drawn as a finer grid
 * instead: the same surface, the same biome attributes, plus the stamps' height change and colour.
 * Its border vertices sit exactly on the neighbours' edges (a stamp changes nothing outside the
 * cells it is indexed in), so there is no seam to hide.
 */
import { BufferGeometry, BufferAttribute } from 'three';
import { diagAD } from './heightfield.js';

/** Sub-facets per terrain cell edge: 8 m / 16 = 0.5 m. */
export const SCAR_N = 16;
const o = { h: 0, r: 0, g: 0, b: 0, a: 0 };
const u8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));

/**
 * @param T { seg, cell, baseHeight(x, z), scars }   @param c chunk { cx, cz, mesh }   @param size chunk edge
 * @returns typed arrays for one cell, positions local to the chunk
 */
export function buildScarCell(T, c, size, idx, list, N = SCAR_N) {
  const seg = T.seg, cell = T.cell, row = N + 1, pr = N + 3, d = cell / N;
  const i = idx % seg, j = (idx - i) / seg;
  const ox = c.cx * size, oz = c.cz * size, x0 = i * cell, z0 = j * cell;
  const hp = new Float32Array(pr * pr);
  const nv = row * row;
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), tint = new Uint8Array(nv * 4), bA = new Uint8Array(nv * 4), bB = new Uint8Array(nv * 4);
  const mid = new Float32Array(nv * 2);
  for (let k = 0; k < nv; k++) { mid[k * 2] = ox + x0 + cell / 2; mid[k * 2 + 1] = oz + z0 + cell / 2; }
  const A = c.mesh.geometry.attributes.aBiomeA.array, B = c.mesh.geometry.attributes.aBiomeB.array;
  const grow = seg + 1, ka = (j * grow + i) * 4, kb = ka + 4, kc = ka + grow * 4, kd = kc + 4;
  for (let v = -1; v <= N + 1; v++) {
    for (let u = -1; u <= N + 1; u++) {
      const lx = x0 + u * d, lz = z0 + v * d, wx = ox + lx, wz = oz + lz;
      const inside = u >= 0 && v >= 0 && u <= N && v <= N;
      let h;
      if (inside) {
        T.scars.sampleIn(list, wx, wz, o);
        h = T.baseHeight(wx, wz, c) + o.h;
        const k = v * row + u, fu = u / N, fv = v / N;
        pos[k * 3] = lx; pos[k * 3 + 1] = h; pos[k * 3 + 2] = lz;
        tint[k * 4] = u8(o.r); tint[k * 4 + 1] = u8(o.g); tint[k * 4 + 2] = u8(o.b); tint[k * 4 + 3] = u8(o.a);
        const wa = (1 - fu) * (1 - fv), wb = fu * (1 - fv), wc = (1 - fu) * fv, wd = fu * fv;
        for (let n = 0; n < 4; n++) {
          bA[k * 4 + n] = Math.round(A[ka + n] * wa + A[kb + n] * wb + A[kc + n] * wc + A[kd + n] * wd);
          bB[k * 4 + n] = Math.round(B[ka + n] * wa + B[kb + n] * wb + B[kc + n] * wc + B[kd + n] * wd);
        }
      } else h = T.baseHeight(wx, wz) + T.scars.height(wx, wz);
      hp[(v + 1) * pr + u + 1] = h;
    }
  }
  for (let v = 0; v <= N; v++) {
    for (let u = 0; u <= N; u++) {
      const k = v * row + u, p = (v + 1) * pr + u + 1;
      const nx = hp[p - 1] - hp[p + 1], nz = hp[p - pr] - hp[p + pr], ny = 2 * d, inv = 1 / Math.hypot(nx, ny, nz);
      nrm[k * 3] = nx * inv; nrm[k * 3 + 1] = ny * inv; nrm[k * 3 + 2] = nz * inv;
    }
  }
  const index = new Uint16Array(N * N * 6);
  let q = 0;
  for (let v = 0; v < N; v++) {
    for (let u = 0; u < N; u++) {
      const a = v * row + u, b = a + 1, cc = a + row, dd = cc + 1;
      if (diagAD(pos[a * 3 + 1], pos[b * 3 + 1], pos[cc * 3 + 1], pos[dd * 3 + 1])) { index[q++] = a; index[q++] = cc; index[q++] = dd; index[q++] = a; index[q++] = dd; index[q++] = b; }
      else { index[q++] = a; index[q++] = cc; index[q++] = b; index[q++] = b; index[q++] = cc; index[q++] = dd; }
    }
  }
  return { pos, nrm, tint, bA, bB, mid, index };
}

/** One geometry for all the scarred cells of a chunk. */
export function mergeScarCells(cells) {
  let nv = 0, ni = 0;
  for (const c of cells) { nv += c.pos.length / 3; ni += c.index.length; }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), tint = new Uint8Array(nv * 4), bA = new Uint8Array(nv * 4), bB = new Uint8Array(nv * 4), mid = new Float32Array(nv * 2);
  const index = new Uint32Array(ni);
  let v = 0, q = 0;
  for (const c of cells) {
    pos.set(c.pos, v * 3); nrm.set(c.nrm, v * 3); tint.set(c.tint, v * 4); bA.set(c.bA, v * 4); bB.set(c.bB, v * 4); mid.set(c.mid, v * 2);
    for (let n = 0; n < c.index.length; n++) index[q++] = c.index[n] + v;
    v += c.pos.length / 3;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('normal', new BufferAttribute(nrm, 3));
  geo.setAttribute('aBiomeA', new BufferAttribute(bA, 4, true));
  geo.setAttribute('aBiomeB', new BufferAttribute(bB, 4, true));
  geo.setAttribute('aScar', new BufferAttribute(tint, 4, true));
  geo.setAttribute('aCell', new BufferAttribute(mid, 2));
  geo.setIndex(new BufferAttribute(index, 1));
  return geo;
}

/** Hide (or put back) the two base triangles of a cell in a chunk's own index buffer. */
export function setCellHidden(geo, heights, seg, idx, hidden) {
  const arr = geo.index.array, row = seg + 1, o6 = idx * 6;
  const i = idx % seg, j = (idx - i) / seg;
  const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
  if (hidden) { for (let n = 0; n < 6; n++) arr[o6 + n] = a; }
  else if (diagAD(heights[a], heights[b], heights[c], heights[d])) { arr[o6] = a; arr[o6 + 1] = c; arr[o6 + 2] = d; arr[o6 + 3] = a; arr[o6 + 4] = d; arr[o6 + 5] = b; }
  else { arr[o6] = a; arr[o6 + 1] = c; arr[o6 + 2] = b; arr[o6 + 3] = b; arr[o6 + 4] = c; arr[o6 + 5] = d; }
  geo.index.needsUpdate = true;
}
