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
 * Outside the scars themselves a refined cell has to look exactly like the two triangles it replaces.
 * The terrain paints each triangle one colour, computed at its provoking (last) vertex. So the fine
 * triangles are cut along the coarse cell's own diagonal — none straddles it — and every fine vertex
 * carries, as aRef*, the provoking vertex of the coarse triangle that the facets it provokes lie in:
 * with the index order below, vertex (u, v) is the last vertex only of facets on one side of the diagonal.
 * `normal` is the terrain's smoothed normal (bilinear between the corners) tilted by the scars' own slope.
 *
 * @param T { seg, cell, baseHeight(x, z, chunk), scars }   @param c chunk { cx, cz, mesh, heights }   @param size chunk edge
 * @returns typed arrays for one cell, positions local to the chunk
 */
export function buildScarCell(T, c, size, idx, list, N = SCAR_N) {
  const seg = T.seg, cell = T.cell, row = N + 1, pr = N + 3, d = cell / N;
  const i = idx % seg, j = (idx - i) / seg;
  const ox = c.cx * size, oz = c.cz * size, x0 = i * cell, z0 = j * cell;
  const dp = new Float32Array(pr * pr);                      // what the scars add to the height, with a border of one
  const nv = row * row;
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), tint = new Uint8Array(nv * 4), bA = new Uint8Array(nv * 4), bB = new Uint8Array(nv * 4);
  const refP = new Float32Array(nv * 3), refN = new Float32Array(nv * 3), refA = new Uint8Array(nv * 4), refB = new Uint8Array(nv * 4);
  const at = c.mesh.geometry.attributes, P = at.position.array, Nn = at.normal.array, A = at.aBiomeA.array, B = at.aBiomeB.array;
  const grow = seg + 1, va = j * grow + i, vb = va + 1, vc = va + grow, vd = vc + 1;
  const diag = diagAD(c.heights[va], c.heights[vb], c.heights[vc], c.heights[vd]);
  for (let v = -1; v <= N + 1; v++) {
    for (let u = -1; u <= N + 1; u++) {
      const lx = x0 + u * d, lz = z0 + v * d, wx = ox + lx, wz = oz + lz;
      if (u >= 0 && v >= 0 && u <= N && v <= N) {
        T.scars.sampleIn(list, wx, wz, o);
        const k = v * row + u, fu = u / N, fv = v / N;
        pos[k * 3] = lx; pos[k * 3 + 1] = T.baseHeight(wx, wz, c) + o.h; pos[k * 3 + 2] = lz;
        tint[k * 4] = u8(o.r); tint[k * 4 + 1] = u8(o.g); tint[k * 4 + 2] = u8(o.b); tint[k * 4 + 3] = u8(o.a);
        const wa = (1 - fu) * (1 - fv), wb = fu * (1 - fv), wc = (1 - fu) * fv, wd = fu * fv;
        for (let n = 0; n < 4; n++) {
          bA[k * 4 + n] = Math.round(A[va * 4 + n] * wa + A[vb * 4 + n] * wb + A[vc * 4 + n] * wc + A[vd * 4 + n] * wd);
          bB[k * 4 + n] = Math.round(B[va * 4 + n] * wa + B[vb * 4 + n] * wb + B[vc * 4 + n] * wc + B[vd * 4 + n] * wd);
        }
        for (let n = 0; n < 3; n++) nrm[k * 3 + n] = Nn[va * 3 + n] * wa + Nn[vb * 3 + n] * wb + Nn[vc * 3 + n] * wc + Nn[vd * 3 + n] * wd;
        const r = (diag ? v >= u : u + v > N) ? vd : vb;       // (a,c,d) and (b,c,d) are painted from d; (a,d,b) and (a,c,b) from b
        for (let n = 0; n < 3; n++) { refP[k * 3 + n] = P[r * 3 + n]; refN[k * 3 + n] = Nn[r * 3 + n]; }
        for (let n = 0; n < 4; n++) { refA[k * 4 + n] = A[r * 4 + n]; refB[k * 4 + n] = B[r * 4 + n]; }
        dp[(v + 1) * pr + u + 1] = o.h;
      } else dp[(v + 1) * pr + u + 1] = T.scars.height(wx, wz);
    }
  }
  for (let v = 0; v <= N; v++) {
    for (let u = 0; u <= N; u++) {
      const k = v * row + u, p = (v + 1) * pr + u + 1, ny = Math.max(0.05, nrm[k * 3 + 1]);
      // slopes of the smoothed terrain plus the slopes of the scars
      const hx = -nrm[k * 3] / ny + (dp[p + 1] - dp[p - 1]) / (2 * d), hz = -nrm[k * 3 + 2] / ny + (dp[p + pr] - dp[p - pr]) / (2 * d), inv = 1 / Math.hypot(hx, 1, hz);
      nrm[k * 3] = -hx * inv; nrm[k * 3 + 1] = inv; nrm[k * 3 + 2] = -hz * inv;
    }
  }
  const index = new Uint16Array(N * N * 6);
  let q = 0;
  for (let v = 0; v < N; v++) {
    for (let u = 0; u < N; u++) {
      const a = v * row + u, b = a + 1, cc = a + row, dd = cc + 1;
      if (diag) { index[q++] = a; index[q++] = cc; index[q++] = dd; index[q++] = a; index[q++] = dd; index[q++] = b; }
      else { index[q++] = a; index[q++] = cc; index[q++] = b; index[q++] = b; index[q++] = cc; index[q++] = dd; }
    }
  }
  return { pos, nrm, tint, bA, bB, refP, refN, refA, refB, index };
}

/** One geometry for all the scarred cells of a chunk. */
export function mergeScarCells(cells) {
  let nv = 0, ni = 0;
  for (const c of cells) { nv += c.pos.length / 3; ni += c.index.length; }
  const F3 = () => new Float32Array(nv * 3), U4 = () => new Uint8Array(nv * 4);
  const pos = F3(), nrm = F3(), refP = F3(), refN = F3(), tint = U4(), bA = U4(), bB = U4(), refA = U4(), refB = U4();
  const index = new Uint32Array(ni);
  let v = 0, q = 0;
  for (const c of cells) {
    pos.set(c.pos, v * 3); nrm.set(c.nrm, v * 3); refP.set(c.refP, v * 3); refN.set(c.refN, v * 3);
    tint.set(c.tint, v * 4); bA.set(c.bA, v * 4); bB.set(c.bB, v * 4); refA.set(c.refA, v * 4); refB.set(c.refB, v * 4);
    for (let n = 0; n < c.index.length; n++) index[q++] = c.index[n] + v;
    v += c.pos.length / 3;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('normal', new BufferAttribute(nrm, 3));
  geo.setAttribute('aBiomeA', new BufferAttribute(bA, 4, true));
  geo.setAttribute('aBiomeB', new BufferAttribute(bB, 4, true));
  geo.setAttribute('aScar', new BufferAttribute(tint, 4, true));
  geo.setAttribute('aRefPos', new BufferAttribute(refP, 3));
  geo.setAttribute('aRefN', new BufferAttribute(refN, 3));
  geo.setAttribute('aRefA', new BufferAttribute(refA, 4, true));
  geo.setAttribute('aRefB', new BufferAttribute(refB, 4, true));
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
