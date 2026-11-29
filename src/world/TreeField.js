import {
  InstancedMesh, MeshLambertMaterial, ConeGeometry, CylinderGeometry, IcosahedronGeometry,
  BufferAttribute, InstancedBufferAttribute, Matrix4, Quaternion, Vector3, DynamicDrawUsage,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SEASONAL_GLSL, EVERGREEN } from './Seasons.js';

/** Tag each vertex: 0 = trunk, 1 = foliage. The shader colours by tag + season. */
function tagged(geo, tag) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.setAttribute('aPart', new BufferAttribute(new Float32Array(g.attributes.position.count).fill(tag), 1));
  return g;
}

function pineGeometry() {
  const parts = [tagged(new CylinderGeometry(0.28, 0.42, 4, 5).translate(0, 2, 0), 0)];
  for (let i = 0; i < 3; i++) {
    const r = 3.4 - i * 0.9, h = 5.2 - i * 1.0;
    parts.push(tagged(new ConeGeometry(r, h, 6).translate(0, 4.2 + i * 3.2 + h / 2 - 1.2, 0), 1));
  }
  return mergeGeometries(parts);   // ~14 m tall at scale 1
}

function broadleafGeometry() {
  return mergeGeometries([
    tagged(new CylinderGeometry(0.3, 0.45, 5, 5).translate(0, 2.5, 0), 0),
    tagged(new IcosahedronGeometry(3.6, 0).translate(0, 7.2, 0), 1),
    tagged(new IcosahedronGeometry(2.6, 0).translate(1.9, 6.0, 0.8), 1),
    tagged(new IcosahedronGeometry(2.4, 0).translate(-1.6, 6.4, -1.2), 1),
  ]);                                // ~11 m tall at scale 1
}

export const TREE_SHAPES = [
  { name: 'broadleaf', height: 11, canopy: 4.6, trunk: 0.5 },
  { name: 'pine', height: 14, canopy: 3.6, trunk: 0.45 },
];

/** Lambert + flat shading, colour computed per vertex from part tag, season and snow. */
export function makeTreeMaterial(seasonUniforms, type) {
  const material = new MeshLambertMaterial({ flatShading: true });
  material.onBeforeCompile = (shader) => {
    for (const k of ['uLeafA', 'uLeafB', 'uPine', 'uTrunk', 'uSnowCover', 'uSnow']) shader.uniforms[k] = seasonUniforms[k];
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        #define IS_PINE ${type}
        attribute float aPart;
        #ifdef USE_INSTANCING
        attribute float aRand;
        #else
        uniform float aRand;
        #endif
        uniform vec3 uLeafA, uLeafB, uPine, uTrunk, uSnow;
        uniform float uSnowCover;
        flat varying vec3 vTreeColor;
        ${SEASONAL_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        float ssn = seasonal((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz);     // trees in the warm south stay green
        #else
        float ssn = seasonal(modelMatrix[3].xz);
        #endif
        #if IS_PINE == 1
        vec3 leaf = mix(${EVERGREEN.pine}, uPine, ssn) * (0.85 + 0.3 * aRand);
        #else
        vec3 leaf = mix(mix(${EVERGREEN.leafA}, uLeafA, ssn), mix(${EVERGREEN.leafB}, uLeafB, ssn), step(0.55, aRand)) * (0.88 + 0.24 * fract(aRand * 7.31));
        #endif
        vec3 col = aPart < 0.5 ? uTrunk : leaf;
        float snowy = uSnowCover * ssn * smoothstep(0.2, 0.6, normal.y) * step(0.5, aPart);
        vTreeColor = mix(col, uSnow, snowy * 0.85);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nflat varying vec3 vTreeColor;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( vTreeColor, opacity );');
    shader.uniforms.aRand = { value: material.userData.rand ?? 0.5 };  // used by non-instanced (falling) trees
  };
  material.customProgramCacheKey = () => 'tree2' + type;
  return material;
}

export { pineGeometry, broadleafGeometry };

const _m = new Matrix4(), _q = new Quaternion(), _p = new Vector3(), _s = new Vector3(), _up = new Vector3(0, 1, 0);

/**
 * All trees of one shape live in ONE InstancedMesh (1 draw call for ~20k trees).
 * Chunks claim slots; removal swaps the last instance into the hole so the
 * instance range stays dense and the GPU never processes dead slots.
 */
export class TreeField {
  constructor(seasonUniforms, capacity) {
    this.capacity = capacity;
    this.meshes = [broadleafGeometry(), pineGeometry()].map((geo, type) => {
      const mesh = new InstancedMesh(geo, makeTreeMaterial(seasonUniforms, type), capacity);
      const rand = new InstancedBufferAttribute(new Float32Array(capacity), 1);
      rand.setUsage(DynamicDrawUsage);
      geo.setAttribute('aRand', rand);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.count = 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.userData.owners = new Array(capacity);
      return mesh;
    });
    this._dirty = [false, false];

    // Shadow proxy: the main tree meshes don't cast shadows (the shadow camera only covers
    // ~280 m, yet an InstancedMesh would push all ~20k trees through the shadow pass).
    // Instead a small instanced copy holding only trees near the aircraft casts them.
    this.shadowCap = 2500;
    this.shadowMeshes = this.meshes.map((m) => {
      const sm = new InstancedMesh(m.geometry, new MeshLambertMaterial({ colorWrite: false, depthWrite: false }), this.shadowCap);
      sm.castShadow = true;
      sm.frustumCulled = false;
      sm.count = 0;
      sm.renderOrder = -20;
      sm.instanceMatrix.setUsage(DynamicDrawUsage);
      m.castShadow = false;
      return sm;
    });
    this._shadowTick = 0;
  }

  updateShadowProxy(focus, terrain) {
    if ((this._shadowTick++ % 20) !== 0) return;
    const counts = [0, 0];
    terrain.forEachTreeNear(focus.x, focus.z, 190, (t) => {
      if (t.slot == null || counts[t.type] >= this.shadowCap) return;
      const src = this.meshes[t.type].instanceMatrix.array, dst = this.shadowMeshes[t.type].instanceMatrix.array;
      const i = counts[t.type]++;
      for (let k = 0; k < 16; k++) dst[i * 16 + k] = src[t.slot * 16 + k];
    });
    this.shadowMeshes.forEach((sm, t) => { sm.count = counts[t]; sm.instanceMatrix.needsUpdate = true; });
  }

  get count() { return this.meshes[0].count + this.meshes[1].count; }

  /** @param tree {x,y,z,scale,rot,type,rand} — gets .slot */
  add(tree) {
    const mesh = this.meshes[tree.type];
    if (mesh.count >= this.capacity) return false;
    const slot = mesh.count++;
    _q.setFromAxisAngle(_up, tree.rot);
    _s.setScalar(tree.scale);
    _m.compose(_p.set(tree.x, tree.y - 0.3, tree.z), _q, _s);
    mesh.setMatrixAt(slot, _m);
    mesh.geometry.attributes.aRand.array[slot] = tree.rand;
    mesh.userData.owners[slot] = tree;
    tree.slot = slot;
    this._dirty[tree.type] = true;
    return true;
  }

  remove(tree) {
    if (tree.slot == null) return;
    const mesh = this.meshes[tree.type];
    const owners = mesh.userData.owners;
    const last = --mesh.count;
    const s = tree.slot;
    if (s !== last) {
      const m = mesh.instanceMatrix.array, r = mesh.geometry.attributes.aRand.array;
      for (let i = 0; i < 16; i++) m[s * 16 + i] = m[last * 16 + i];
      r[s] = r[last];
      owners[s] = owners[last];
      owners[s].slot = s;
    }
    owners[last] = null;
    tree.slot = null;
    this._dirty[tree.type] = true;
  }

  /** Upload only the live range [0, count). */
  flush() {
    for (let t = 0; t < 2; t++) {
      if (!this._dirty[t]) continue;
      const mesh = this.meshes[t];
      const im = mesh.instanceMatrix, ra = mesh.geometry.attributes.aRand;
      im.clearUpdateRanges(); im.addUpdateRange(0, Math.max(1, mesh.count) * 16); im.needsUpdate = true;
      ra.clearUpdateRanges(); ra.addUpdateRange(0, Math.max(1, mesh.count)); ra.needsUpdate = true;
      this._dirty[t] = false;
    }
  }
}
