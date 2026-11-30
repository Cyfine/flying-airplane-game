import {
  BufferGeometry, BufferAttribute, Mesh, MeshLambertMaterial, Sphere, Vector3, Vector4, Color,
} from 'three';
import { WORLD } from '../config.js';
import { createHeightfield, sampleGrid } from './heightfield.js';
import { buildChunk, buildMap } from './chunkBuilder.js';
import { TREE_SHAPES } from './TreeField.js';
import { SEASONAL_GLSL, EVERGREEN, EVERGREEN_SNOWLINE, seasonal } from './Seasons.js';
import { ScarField } from './Scars.js';
import { buildScarCell, mergeScarCells, setCellHidden } from './scarMesh.js';

/**
 * Levels of detail: the same world function sampled at 8 m, 32 m, 128 m and 512 m.
 * Each coarser ring starts where the finer one is fully loaded (its fragments inside that
 * square are discarded), so a volcano 60 km away is on screen long before its 8 m chunks exist.
 */
export const LODS = [
  { size: WORLD.chunkSize, seg: WORLD.segments, radius: WORLD.loadRadius, unload: WORLD.unloadRadius, skirt: 24 },
  { size: 2048, seg: 64, radius: 3, unload: 4, skirt: 80 },
  { size: 8192, seg: 64, radius: 3, unload: 4, skirt: 240 },
  { size: 32768, seg: 32, radius: 2, unload: 3, skirt: 700 },
];

const lin = (hex) => { const c = new Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };

/**
 * Lambert whose albedo is a per-vertex biome colour driven by season uniforms + landform attributes.
 * Flat-shaded, facet by facet: the low-poly look — as long as a facet is big enough on screen to
 * read as one. The four levels keep facets between a few and a few dozen pixels at any distance;
 * only from high above the finest level do they shrink below that, and there the shading blends
 * over to the smooth normal, so the ground looks painted instead of grainy.
 */
function makeTerrainMaterial(u, hole, cell, pix, scar = false) {
  const mat = new MeshLambertMaterial();
  mat.onBeforeCompile = (shader) => {
    for (const k of ['uGrassA', 'uGrassB', 'uSand', 'uRock', 'uSnow', 'uSnowLine', 'uSnowCover', 'uLeafA', 'uLeafB', 'uPine', 'uTime']) shader.uniforms[k] = u[k];
    shader.uniforms.uHole = hole;
    shader.uniforms.uCell = { value: cell };
    shader.uniforms.uPix = pix;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aBiomeA;   // arid, red rock, basalt, lava
        attribute vec4 aBiomeB;   // snow-line shift, lush, woods, pine share
        ${scar ? 'attribute vec4 aScar;     // scarred ground: the colour laid bare, and how much of it shows\n        attribute vec3 aRefPos, aRefN; attribute vec4 aRefA, aRefB;   // the coarse triangle this fine facet lies in, as its provoking vertex' : ''}
        uniform vec3 uGrassA, uGrassB, uSand, uRock, uSnow, uLeafA, uLeafB, uPine;
        uniform float uSnowLine, uSnowCover;
        flat varying vec3 vBiome;
        varying vec3 vBiomeS;
        flat varying float vLava;
        varying vec2 vWxz;
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        ${SEASONAL_GLSL}
        // what the ground looks like at a vertex: its height, its (smoothed) normal and its biome decide
        vec3 terrainPaint(vec3 wp, vec3 nrm, vec4 bA, vec4 bB) {
        // the warm south has no winter: it keeps the summer palette and a high snow line all year
        float ssn = seasonal(wp.xz);
        vec3 gA = mix(${EVERGREEN.grassA}, uGrassA, ssn), gB = mix(${EVERGREEN.grassB}, uGrassB, ssn), cSand = mix(${EVERGREEN.sand}, uSand, ssn), cRock = mix(${EVERGREEN.rock}, uRock, ssn);
        vec3 lA = mix(${EVERGREEN.leafA}, uLeafA, ssn), lB = mix(${EVERGREEN.leafB}, uLeafB, ssn), cPine = mix(${EVERGREEN.pine}, uPine, ssn);
        float snowL = mix(${EVERGREEN_SNOWLINE.toFixed(1)}, uSnowLine, ssn), snowC = uSnowCover * ssn;
        float camDist = distance(wp, cameraPosition);
        float grain = 1.0 - smoothstep(700.0, 2400.0, camDist);          // facet-to-facet variation, only where the facets are small and near
        vec2 jc = floor(wp.xz / 8.0);
        float j1 = mix(0.5, h21(jc), grain);
        float j2 = mix(0.5, h21(jc + 17.0), grain);
        float slope = 1.0 - nrm.y;
        float arid = bA.x, red = bA.y, dark = bA.z;
        float shift = bB.x * 2800.0 - 700.0, lush = bB.y, woods = bB.z;
        float hy = wp.y, hs = hy - shift;
        float icy = smoothstep(-250.0, -550.0, shift);

        vec3 grass = mix(gA, gB, smoothstep(0.25, 0.75, j2)) * (0.92 + 0.16 * j1);
        grass = mix(grass, cSand * vec3(0.84, 0.8, 0.5), arid * 0.78);                  // dry steppe
        grass = mix(grass, grass * vec3(0.5, 0.78, 0.52), lush * 0.65);                  // jungle
        grass = mix(grass, mix(${lin(0x3d3a3e)}, ${lin(0x6a3d2c)}, j2 * 0.55) * (0.8 + 0.4 * j1), dark * smoothstep(40.0, 300.0, hy + j1 * 140.0));   // ash and scoria above the green shore
        vec3 sand = mix(cSand, cSand * vec3(1.0, 0.84, 0.6), arid);
        sand = mix(sand, ${lin(0xc46a3a)} * (0.85 + 0.3 * j2), red * 0.8);
        sand = mix(sand, ${lin(0x34323a)}, dark);
        vec3 c = sand * (0.94 + 0.1 * j1);
        c = mix(c, grass, smoothstep(2.0, 6.5, hy + j1 * 3.0) * (1.0 - smoothstep(0.55, 0.95, arid)));

        vec3 rock = cRock * mix(0.9, 0.7, smoothstep(150.0, 400.0, hs)) * (0.85 + 0.3 * j2);
        // sandstone strata: rust and brick bands every terrace, a cream layer now and then
        // (bands thinner than the far meshes can sample fade to their average instead of turning into noise)
        vec3 strata = mix(${lin(0x9c4a2a)}, ${lin(0xcf7f4f)}, mix(0.5, smoothstep(-0.3, 0.6, sin(hy * 0.1366 + j1 * 0.7)), 1.0 - smoothstep(1500.0, 2600.0, camDist)));
        strata = mix(strata, ${lin(0xe6c9a0)}, smoothstep(0.8, 0.97, sin(hy * 0.041 + 1.0)) * (1.0 - smoothstep(4000.0, 9000.0, camDist)));
        rock = mix(rock, strata * (0.88 + 0.24 * j2), red);
        rock = mix(rock, ${lin(0x2b292e)} * (0.75 + 0.5 * j2), dark);
        rock = mix(rock, ${lin(0xa9d4ee)} * (0.9 + 0.1 * j1), icy);                      // glacier ice shows blue where it is too steep for snow
        c = mix(c, rock, clamp(smoothstep(0.26, 0.4, slope + j1 * 0.08 - lush * 0.22) + smoothstep(240.0, 360.0, hs + j2 * 40.0) * 0.6, 0.0, 1.0));   // jungle clings to cliffs

        // forests seen from afar: the real trees stop at the nearest ring, their colour carries on
        float far = smoothstep(1500.0, 2700.0, camDist);
        vec3 canopy = mix(mix(lA, lB, 0.6), cPine, clamp(bB.w + smoothstep(140.0, 200.0, hs), 0.0, 1.0)) * (0.62 + 0.2 * j1);
        c = mix(c, canopy, far * smoothstep(0.25, 0.7, woods) * 0.85 * step(3.5, hy) * (1.0 - smoothstep(0.14, 0.2, slope)) * (1.0 - smoothstep(380.0, 430.0, hy - shift * 0.8)));

        float line = snowL + shift;
        float snow = smoothstep(line - 15.0, line + 15.0, hy + j2 * 30.0) * (1.0 - smoothstep(0.38, 0.58, slope + (j1 - 0.5) * 0.06 - 0.09 * smoothstep(line, line + 500.0, hy)));   // high up, snow sticks to steeper faces
        snow = max(snow, snowC * (1.0 - smoothstep(700.0, 1400.0, shift)) * smoothstep(0.55, 0.3, slope) * step(1.0, hy));
        c = mix(c, uSnow * (0.95 + 0.05 * j1), clamp(snow, 0.0, 1.0));
        c *= mix(0.62, 1.0, smoothstep(-6.0, 0.5, hy));     // wet sand / lake bed
        return c;
        }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWxz = wp.xz;
${scar ? `        // scarred ground is a fine grid laid into a coarse one. Each fine facet takes the paint of the coarse triangle it lies in
        // (that triangle's own provoking vertex: aRef*), so that untouched ground looks exactly as it did; then the scar's colour goes over it
        vec3 c = terrainPaint(wp, normal, aBiomeA, aBiomeB);
        vec3 cf = terrainPaint((modelMatrix * vec4(aRefPos, 1.0)).xyz, aRefN, aRefA, aRefB);
        vLava = aRefA.w;
        vBiome = mix(mix(cf, aScar.rgb, aScar.a), vec3(0.02, 0.012, 0.01), vLava);
        vBiomeS = mix(mix(c, aScar.rgb, aScar.a), vec3(0.02, 0.012, 0.01), aBiomeA.w);` : `        vec3 c = terrainPaint(wp, normal, aBiomeA, aBiomeB);
        vLava = aBiomeA.w;
        vBiome = mix(c, vec3(0.02, 0.012, 0.01), vLava);
        vBiomeS = vBiome;`}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        flat varying vec3 vBiome;
        varying vec3 vBiomeS;
        flat varying float vLava;
        varying vec2 vWxz;
        uniform vec4 uHole;
        uniform float uTime, uCell, uPix;`)
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', `
        if (vWxz.x > uHole.x && vWxz.y > uHole.y && vWxz.x < uHole.z && vWxz.y < uHole.w) discard;   // the finer ring draws here
        float viewDist = length(vViewPosition);
        float facetPx = uCell / (viewDist * uPix);                          // how many pixels wide a facet is here
        float smoothN = 1.0 - smoothstep(2.0, 5.0, facetPx);
        // colour: per facet up close; far away it is interpolated, so a snow line is a line and not a saw
        vec4 diffuseColor = vec4( mix(vBiome, vBiomeS, max(smoothN, smoothstep(1200.0, 3000.0, viewDist))), opacity );`)
      .replace('#include <normal_fragment_begin>', `
        float faceDirection = 1.0;
        vec3 normal = normalize(mix(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vNormal), smoothN));
        vec3 nonPerturbedNormal = normal;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float churn = sin(uTime * 1.1 + vWxz.x * 0.043 + vWxz.y * 0.061) * sin(uTime * 0.7 - vWxz.x * 0.071 + vWxz.y * 0.029);   // slow convection cells, crust and glow
        totalEmissiveRadiance += vec3(5.0, 1.15, 0.12) * vLava * (0.55 + 0.45 * churn);`);
  };
  mat.customProgramCacheKey = () => (scar ? 'terrain8s' : 'terrain8');
  return mat;
}

const key = (cx, cz) => `${cx},${cz}`;
const _v = new Vector3();

/**
 * Streams terrain chunks around a focus point using a small worker pool, at four levels of detail.
 * Exposes exact surface queries (same triangulation as the nearest-level mesh) for physics.
 */
export class Terrain {
  constructor(scene, seasonUniforms, treeField, seed = WORLD.seed) {
    this.scene = scene;
    this.treeField = treeField;
    this.seed = seed;
    this.size = WORLD.chunkSize;
    this.seg = WORLD.segments;
    this.cell = this.size / this.seg;
    this.heightfield = createHeightfield(seed);
    /** Radians per rendered pixel (main keeps it current): tells the shader how big a facet looks. */
    this.pixelAngle = { value: 0.001 };
    this.levels = LODS.map((cfg, lod) => {
      const hole = { value: new Vector4(1, 1, -1, -1) };
      return { ...cfg, lod, chunks: new Map(), pending: new Map(), hole, material: makeTerrainMaterial(seasonUniforms, hole, cfg.size / cfg.seg, this.pixelAngle) };
    });
    this.chunks = this.levels[0].chunks;
    /** What has been done to the ground since: craters, furrows, slides (see Scars.js). */
    this.scars = new ScarField(this.size, this.seg);
    this.scarMaterial = makeTerrainMaterial(seasonUniforms, this.levels[0].hole, this.cell, this.pixelAngle, true);   // same cell size as the ground around it: it goes from facets to smooth at the same distance
    this.seasonUniforms = seasonUniforms;
    this.heightfield.setPitch(this.cell);
    this.maxLod = LODS.length - 1;
    this.nextId = 1;
    this.inFlight = 0;
    this.mapJobs = new Map();
    this.stats = { generated: 0, genMs: 0 };

    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    this.workers = [];
    this.fallbackQueue = [];
    try {
      for (let i = 0; i < n; i++) {
        const w = new Worker(new URL('./terrain.worker.js', import.meta.url), { type: 'module' });
        w.onmessage = (e) => (e.data.map ? this.onMap(e.data) : this.onChunk(e.data));
        w.onerror = () => this.useFallback('worker error');
        this.workers.push(w);
      }
    } catch (err) {
      this.useFallback(String(err));
    }
    this.rr = 0;
    // If no worker answers within 5 s (e.g. a sandbox blocks module workers), build on the main thread.
    this._watchdog = setTimeout(() => { if (this.stats.generated === 0) this.useFallback('timeout'); }, 5000);
  }

  get loadedCount() { return this.levels.reduce((a, l) => a + l.chunks.size, 0); }

  /** Request chunks nearest-first across all levels; drop chunks outside the unload radius; move the LOD holes. */
  update(fx, fz, budget = 6) {
    this.pump();
    this.refreshScars();
    const wanted = [];
    for (const L of this.levels) {
      if (L.lod > this.maxLod) { for (const [k, c] of L.chunks) this.unload(L, k, c); continue; }
      const ccx = Math.floor(fx / L.size), ccz = Math.floor(fz / L.size);
      const R = L.radius;
      for (let dz = -R; dz <= R; dz++) {
        for (let dx = -R; dx <= R; dx++) {
          const cx = ccx + dx, cz = ccz + dz, k = key(cx, cz);
          if (!L.chunks.has(k) && !L.pending.has(k)) wanted.push([dx * dx + dz * dz + L.lod * 2.5, L, cx, cz]);
        }
      }
      for (const [k, c] of L.chunks) {
        if (Math.abs(c.cx - ccx) > L.unload || Math.abs(c.cz - ccz) > L.unload) this.unload(L, k, c);
      }
    }
    if (wanted.length) {
      wanted.sort((a, b) => a[0] - b[0]);
      for (const [, L, cx, cz] of wanted) {
        if (this.inFlight >= budget) break;
        this.request(L, cx, cz);
      }
    }
    // each level is hidden where the next finer one is completely there
    for (let l = 1; l < this.levels.length; l++) {
      const F = this.levels[l - 1], L = this.levels[l];
      const ccx = Math.floor(fx / F.size), ccz = Math.floor(fz / F.size);
      let r = -1;
      for (let ring = 0; ring <= F.radius; ring++) {
        let ok = true;
        for (let dz = -ring; dz <= ring && ok; dz++) {
          for (let dx = -ring; dx <= ring; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
            if (!F.chunks.has(key(ccx + dx, ccz + dz))) { ok = false; break; }
          }
        }
        if (!ok) break;
        r = ring;
      }
      const h = L.hole.value;
      if (r < 0) h.set(1, 1, -1, -1);
      else h.set((ccx - r) * F.size, (ccz - r) * F.size, (ccx + r + 1) * F.size, (ccz + r + 1) * F.size);
      for (const c of L.chunks.values()) {
        const x0 = c.cx * L.size, z0 = c.cz * L.size;
        c.mesh.visible = !(x0 >= h.x && z0 >= h.y && x0 + L.size <= h.z && z0 + L.size <= h.w);
      }
    }
  }

  job(L, id, cx, cz) {
    return { id, lod: L.lod, cx, cz, size: L.size, seg: L.seg, seed: this.seed, skirt: L.skirt, maxTrees: L.lod === 0 ? WORLD.maxTreesPerChunk : 0 };
  }

  post(job) {
    if (this.fallback) this.fallbackQueue.push(job);
    else this.workers[this.rr++ % this.workers.length].postMessage(job);
  }

  request(L, cx, cz) {
    const id = this.nextId++;
    L.pending.set(key(cx, cz), { id, t0: performance.now() });
    this.inFlight++;
    this.post(this.job(L, id, cx, cz));
  }

  /** Top-down map tile, rendered by a worker from the same world function. */
  requestMap(cx, cz, span, res) {
    return new Promise((resolve) => {
      const id = this.nextId++;
      this.mapJobs.set(id, resolve);
      this.post({ map: true, id, seed: this.seed, cx, cz, span, res });
    });
  }

  onMap(d) {
    const done = this.mapJobs.get(d.id);
    this.mapJobs.delete(d.id);
    done?.(d);
  }

  /** Main-thread generation, one chunk per frame so it never blocks for long. */
  useFallback(reason) {
    if (this.fallback) return;
    console.warn('[terrain] falling back to main-thread generation:', reason);
    this.fallback = true;
    for (const w of this.workers) w.terminate();
    this.workers = [];
    // re-issue everything that was sent to the workers
    for (const L of this.levels) {
      for (const [k, p] of L.pending) {
        const [cx, cz] = k.split(',').map(Number);
        this.fallbackQueue.push(this.job(L, p.id, cx, cz));
      }
    }
  }

  pump() {
    if (!this.fallback || !this.fallbackQueue.length) return;
    this.fallbackQueue.sort((a, b) => (a.map ? -1 : 0) - (b.map ? -1 : 0) || (a.lod ?? 0) - (b.lod ?? 0));
    const job = this.fallbackQueue.shift();
    if (job.map) this.onMap(buildMap(job)); else this.onChunk(buildChunk(job));
  }

  onChunk(d) {
    this.inFlight--;
    const L = this.levels[d.lod];
    const k = key(d.cx, d.cz);
    const p = L.pending.get(k);
    L.pending.delete(k);
    if (!p || p.id !== d.id) return;
    this.stats.generated++;
    this.stats.genMs = performance.now() - p.t0;

    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(d.positions, 3));
    geo.setAttribute('normal', new BufferAttribute(d.normals, 3));
    geo.setAttribute('aBiomeA', new BufferAttribute(d.biomeA, 4, true));
    geo.setAttribute('aBiomeB', new BufferAttribute(d.biomeB, 4, true));
    geo.setIndex(new BufferAttribute(d.index, 1));
    const half = L.size / 2;
    const midY = (d.minH + d.maxH) / 2;
    geo.boundingSphere = new Sphere(new Vector3(half, midY, half), Math.hypot(half, half, (d.maxH - d.minH) / 2 + L.skirt));
    const mesh = new Mesh(geo, L.material);
    mesh.position.set(d.cx * L.size, 0, d.cz * L.size);
    mesh.receiveShadow = d.lod === 0;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.scene.add(mesh);

    const trees = [];
    for (let i = 0; i < d.trees.length; i += 7) {
      const type = d.trees[i + 5];
      const shape = TREE_SHAPES[type];
      const s = d.trees[i + 3];
      const t = {
        x: d.trees[i], y: d.trees[i + 1], z: d.trees[i + 2], scale: s, rot: d.trees[i + 4], type, rand: d.trees[i + 6],
        h: shape.height * s, canopy: shape.canopy * s, trunk: shape.trunk * s, alive: true, slot: null,
      };
      if (this.scars.treeGone(t.x, t.z)) continue;
      if (this.treeField.add(t)) trees.push(t);
    }
    L.chunks.set(k, { cx: d.cx, cz: d.cz, mesh, heights: d.lod === 0 ? d.heights : null, trees, maxH: d.maxH });
    if (d.lod === 0) { const cells = this.scars.chunks.get(k); if (cells) for (const idx of cells.keys()) this.scars.mark(k, idx); }
  }

  unload(L, k, c) {
    this.scene.remove(c.mesh);
    c.mesh.geometry.dispose();
    if (c.scarMesh) { this.scene.remove(c.scarMesh); c.scarMesh.geometry.dispose(); }
    for (const t of c.trees) if (t.alive) this.treeField.remove(t);
    L.chunks.delete(k);
  }

  /** Exact height of the rendered surface (falls back to the analytic field off-grid), scars included. */
  groundHeight(x, z) {
    const cx = Math.floor(x / this.size), cz = Math.floor(z / this.size), k = key(cx, cz);
    const c = this.chunks.get(k), lx = x - cx * this.size, lz = z - cz * this.size;
    const h = c ? sampleGrid(c.heights, this.seg, this.cell, lx, lz) : this.heightfield.height(x, z);
    if (!this.scars.count) return h;
    const cells = this.scars.chunks.get(k);
    if (!cells) return h;
    const i = Math.min(this.seg - 1, Math.floor(lx / this.cell)), j = Math.min(this.seg - 1, Math.floor(lz / this.cell));
    return h + this.scars.heightIn(cells, j * this.seg + i, x, z);
  }

  /** The ground as generated, before anything hit it. `c`: the chunk, if the caller has it. */
  baseHeight(x, z, c) {
    const cx = Math.floor(x / this.size), cz = Math.floor(z / this.size);
    if (!c || c.cx !== cx || c.cz !== cz) c = this.chunks.get(key(cx, cz));
    if (!c) return this.heightfield.height(x, z);
    return sampleGrid(c.heights, this.seg, this.cell, x - cx * this.size, z - cz * this.size);
  }

  /** Rebuild the fine meshes of scarred cells whose stamps changed (a chunk or two per frame). */
  refreshScars(budget = 2) {
    const S = this.scars;
    if (!S.dirty.size) return;
    const now = performance.now();
    for (const [k, set] of S.dirty) {
      const c = this.chunks.get(k);
      if (!c) { S.dirty.delete(k); continue; }             // not loaded: its cells are marked again when it is
      if (now - (c.scarT ?? -1e9) < 50) continue;            // a wreck sliding through adds a groove every few frames
      if (budget-- <= 0) break;
      S.dirty.delete(k);
      c.scarT = now;
      const cells = S.chunks.get(k);
      c.scarCells ??= new Map();
      for (const idx of set) {
        const list = cells?.get(idx);
        if (list) c.scarCells.set(idx, buildScarCell(this, c, this.size, idx, list));
        else c.scarCells.delete(idx);
        setCellHidden(c.mesh.geometry, c.heights, this.seg, idx, !!list);
      }
      if (c.scarMesh) { this.scene.remove(c.scarMesh); c.scarMesh.geometry.dispose(); c.scarMesh = null; }
      this.stats.scarMs = performance.now() - now;
      if (!c.scarCells.size) continue;
      const geo = mergeScarCells([...c.scarCells.values()]);
      geo.boundingSphere = c.mesh.geometry.boundingSphere.clone();
      const m = new Mesh(geo, this.scarMaterial);
      m.position.copy(c.mesh.position);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      this.scene.add(m);
      c.scarMesh = m;
    }
  }

  /**
   * What the ground is made of at (x, z), by the same rules the terrain shader paints it with:
   * { kind: 'soil' | 'sand' | 'rock' | 'snow' | 'lava', under: what lies below the snow, snowDepth (m), slope (rad), height }.
   * Snow depth is ours to choose (the shader only knows where snow is): thin winter cover low down, up to two metres on the high slopes.
   */
  groundAt(x, z, out = {}) {
    const cx = Math.floor(x / this.size), cz = Math.floor(z / this.size);
    const c = this.chunks.get(key(cx, cz));
    let arid, dark, lava, shift, lush;
    if (c) {
      const A = c.mesh.geometry.attributes.aBiomeA.array, B = c.mesh.geometry.attributes.aBiomeB.array;
      const vi = (Math.round((z - cz * this.size) / this.cell) * (this.seg + 1) + Math.round((x - cx * this.size) / this.cell)) * 4;
      arid = A[vi] / 255; dark = A[vi + 2] / 255; lava = A[vi + 3] / 255; shift = B[vi] / 255 * 2800 - 700; lush = B[vi + 1] / 255;
    } else {
      this.heightfield.sampleAttr(x, z);
      [arid, , dark, lava, shift, lush] = this.heightfield.attr;
    }
    const h = this.baseHeight(x, z, c);
    this.groundNormal(x, z, _v);
    const slope = 1 - _v.y, u = this.seasonUniforms, ssn = seasonal(x, z);
    const st = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const line = EVERGREEN_SNOWLINE + (u.uSnowLine.value - EVERGREEN_SNOWLINE) * ssn + shift;
    let snow = st(line - 15, line + 15, h) * (1 - st(0.38, 0.58, slope - 0.09 * st(line, line + 500, h)));
    snow = Math.max(snow, u.uSnowCover.value * ssn * (1 - st(700, 1400, shift)) * st(0.55, 0.3, slope) * (h >= 1 ? 1 : 0));
    const rocky = Math.min(1, st(0.26, 0.4, slope - lush * 0.22) + st(240, 360, h - shift) * 0.6);
    const grassy = st(2, 6.5, h) * (1 - st(0.55, 0.95, arid));
    const under = rocky > 0.5 ? 'rock' : grassy < 0.5 || dark > 0.5 ? 'sand' : 'soil';
    out.kind = lava > 0.5 ? 'lava' : snow > 0.5 ? 'snow' : under;
    out.under = under;
    out.snowDepth = snow > 0.5 ? 0.35 + 0.25 * snow + 1.4 * st(line, line + 400, h) : 0;
    out.slope = Math.acos(Math.min(1, Math.max(-1, _v.y)));
    out.height = h;
    return out;
  }

  groundNormal(x, z, out) {
    const e = 1.5;
    const hx = this.groundHeight(x + e, z) - this.groundHeight(x - e, z);
    const hz = this.groundHeight(x, z + e) - this.groundHeight(x, z - e);
    return out.set(-hx, 2 * e, -hz).normalize();
  }

  /** Visit live trees whose cell neighbourhood overlaps (x, z, r). */
  forEachTreeNear(x, z, r, fn) {
    const x0 = Math.floor((x - r) / this.size), x1 = Math.floor((x + r) / this.size);
    const z0 = Math.floor((z - r) / this.size), z1 = Math.floor((z + r) / this.size);
    const r2 = (r + 6) * (r + 6);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const c = this.chunks.get(key(cx, cz));
        if (!c) continue;
        for (const t of c.trees) {
          if (!t.alive) continue;
          const dx = t.x - x, dz = t.z - z;
          if (dx * dx + dz * dz < r2) fn(t);
        }
      }
    }
  }

  /** Lowest-cost spawn search: walk outward until we find a valley floor or lake. */
  findSpawn(x, z) {
    for (let r = 0; r < 4000; r += 150) {
      for (let a = 0; a < 6.28; a += 0.5) {
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        const h = this.heightfield.height(px, pz);
        if (h > -5 && h < 60) return _v.set(px, h, pz).clone();
      }
    }
    return new Vector3(x, this.heightfield.height(x, z), z);
  }
}
