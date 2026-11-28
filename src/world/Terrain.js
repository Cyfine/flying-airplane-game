import {
  BufferGeometry, BufferAttribute, Mesh, MeshLambertMaterial, Sphere, Vector3,
} from 'three';
import { WORLD } from '../config.js';
import { createHeightfield, sampleGrid } from './heightfield.js';
import { buildChunk } from './chunkBuilder.js';
import { TREE_SHAPES } from './TreeField.js';

/** Flat-shaded Lambert whose albedo is a per-vertex biome colour driven by season uniforms. */
function makeTerrainMaterial(u) {
  const mat = new MeshLambertMaterial({ flatShading: true });
  mat.onBeforeCompile = (shader) => {
    for (const k of ['uGrassA', 'uGrassB', 'uSand', 'uRock', 'uSnow', 'uSnowLine', 'uSnowCover']) shader.uniforms[k] = u[k];
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uGrassA, uGrassB, uSand, uRock, uSnow;
        uniform float uSnowLine, uSnowCover;
        flat varying vec3 vBiome;
        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 wp = (modelMatrix * vec4(transformed, 1.0)).xyz;
        float j1 = h21(floor(wp.xz / 8.0));
        float j2 = h21(floor(wp.xz / 8.0) + 17.0);
        float slope = 1.0 - normal.y;
        vec3 grass = mix(uGrassA, uGrassB, smoothstep(0.25, 0.75, j2)) * (0.92 + 0.16 * j1);
        vec3 c = uSand * (0.94 + 0.1 * j1);
        c = mix(c, grass, smoothstep(2.0, 6.5, wp.y + j1 * 3.0));
        c = mix(c, uRock * mix(0.9, 0.7, smoothstep(150.0, 400.0, wp.y)) * (0.85 + 0.3 * j2),
                clamp(smoothstep(0.26, 0.4, slope + j1 * 0.08) + smoothstep(240.0, 360.0, wp.y + j2 * 40.0) * 0.6, 0.0, 1.0));
        float snow = smoothstep(uSnowLine - 15.0, uSnowLine + 15.0, wp.y + j2 * 30.0) * (1.0 - smoothstep(0.42, 0.62, slope));
        snow = max(snow, uSnowCover * smoothstep(0.55, 0.3, slope) * step(1.0, wp.y));
        c = mix(c, uSnow * (0.95 + 0.05 * j1), clamp(snow, 0.0, 1.0));
        c *= mix(0.62, 1.0, smoothstep(-6.0, 0.5, wp.y));     // wet sand / lake bed
        vBiome = c;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nflat varying vec3 vBiome;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vBiome, opacity );');
  };
  mat.customProgramCacheKey = () => 'terrain';
  return mat;
}

const key = (cx, cz) => `${cx},${cz}`;
const _v = new Vector3();

/**
 * Streams terrain chunks around a focus point using a small worker pool.
 * Exposes exact surface queries (same triangulation as the mesh) for physics.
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
    this.material = makeTerrainMaterial(seasonUniforms);
    this.chunks = new Map();
    this.pending = new Map();
    this.nextId = 1;
    this.inFlight = 0;
    this.stats = { generated: 0, genMs: 0 };

    const row = this.seg + 1;
    const idx = new Uint16Array(this.seg * this.seg * 6);
    let o = 0;
    for (let j = 0; j < this.seg; j++) {
      for (let i = 0; i < this.seg; i++) {
        const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
        idx[o++] = a; idx[o++] = c; idx[o++] = b;   // diagonal b–c, matches sampleGrid()
        idx[o++] = b; idx[o++] = c; idx[o++] = d;
      }
    }
    this.index = new BufferAttribute(idx, 1);

    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
    this.workers = [];
    this.fallbackQueue = [];
    try {
      for (let i = 0; i < n; i++) {
        const w = new Worker(new URL('./terrain.worker.js', import.meta.url), { type: 'module' });
        w.onmessage = (e) => this.onChunk(e.data);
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

  get loadedCount() { return this.chunks.size; }

  /** Request chunks nearest-first; drop chunks outside the unload radius. */
  update(fx, fz, budget = 6) {
    this.pump();
    const ccx = Math.floor(fx / this.size), ccz = Math.floor(fz / this.size);
    const R = WORLD.loadRadius;
    const wanted = [];
    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) {
        const cx = ccx + dx, cz = ccz + dz, k = key(cx, cz);
        if (!this.chunks.has(k) && !this.pending.has(k)) wanted.push([dx * dx + dz * dz, cx, cz]);
      }
    }
    wanted.sort((a, b) => a[0] - b[0]);
    for (const [, cx, cz] of wanted) {
      if (this.inFlight >= budget) break;
      this.request(cx, cz);
    }
    const U = WORLD.unloadRadius;
    for (const [k, c] of this.chunks) {
      if (Math.abs(c.cx - ccx) > U || Math.abs(c.cz - ccz) > U) this.unload(k, c);
    }
  }

  request(cx, cz) {
    const id = this.nextId++;
    this.pending.set(key(cx, cz), { id, t0: performance.now() });
    this.inFlight++;
    const job = { id, cx, cz, size: this.size, seg: this.seg, seed: this.seed, maxTrees: WORLD.maxTreesPerChunk };
    if (this.fallback) this.fallbackQueue.push(job);
    else this.workers[this.rr++ % this.workers.length].postMessage(job);
  }

  /** Main-thread generation, one chunk per frame so it never blocks for long. */
  useFallback(reason) {
    if (this.fallback) return;
    console.warn('[terrain] falling back to main-thread generation:', reason);
    this.fallback = true;
    for (const w of this.workers) w.terminate();
    this.workers = [];
    // re-issue everything that was sent to the workers
    for (const [k, p] of this.pending) {
      const [cx, cz] = k.split(',').map(Number);
      this.fallbackQueue.push({ id: p.id, cx, cz, size: this.size, seg: this.seg, seed: this.seed, maxTrees: WORLD.maxTreesPerChunk });
    }
  }

  pump() {
    if (!this.fallback || !this.fallbackQueue.length) return;
    this.onChunk(buildChunk(this.fallbackQueue.shift()));
  }

  onChunk(d) {
    this.inFlight--;
    const k = key(d.cx, d.cz);
    const p = this.pending.get(k);
    this.pending.delete(k);
    if (!p || p.id !== d.id) return;
    this.stats.generated++;
    this.stats.genMs = performance.now() - p.t0;

    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(d.positions, 3));
    geo.setAttribute('normal', new BufferAttribute(d.normals, 3));
    geo.setIndex(this.index);
    const half = this.size / 2;
    const midY = (d.minH + d.maxH) / 2;
    geo.boundingSphere = new Sphere(new Vector3(half, midY, half), Math.hypot(half, half, (d.maxH - d.minH) / 2));
    const mesh = new Mesh(geo, this.material);
    mesh.position.set(d.cx * this.size, 0, d.cz * this.size);
    mesh.receiveShadow = true;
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
      if (this.treeField.add(t)) trees.push(t);
    }
    this.chunks.set(k, { cx: d.cx, cz: d.cz, mesh, heights: d.heights, trees });
  }

  unload(k, c) {
    this.scene.remove(c.mesh);
    c.mesh.geometry.dispose();
    for (const t of c.trees) if (t.alive) this.treeField.remove(t);
    this.chunks.delete(k);
  }

  /** Exact height of the rendered surface (falls back to the analytic field off-grid). */
  groundHeight(x, z) {
    const cx = Math.floor(x / this.size), cz = Math.floor(z / this.size);
    const c = this.chunks.get(key(cx, cz));
    if (!c) return this.heightfield.height(x, z);
    return sampleGrid(c.heights, this.seg, this.cell, x - cx * this.size, z - cz * this.size);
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
