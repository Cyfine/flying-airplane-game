import {
  InstancedMesh, BoxGeometry, MeshLambertMaterial, Matrix4, Quaternion, Vector3, Euler,
  InstancedBufferGeometry, InstancedBufferAttribute, BufferAttribute, Mesh, ShaderMaterial, NormalBlending,
  IcosahedronGeometry, MeshBasicMaterial, Color, DynamicDrawUsage,
} from 'three';
import { mulberry32 } from '../math/noise.js';
import { GAMEPLAY } from '../config.js';
import { seasonal } from './Seasons.js';

const _m = new Matrix4(), _q = new Quaternion(), _p = new Vector3(), _s = new Vector3(), _e = new Euler();

/**
 * Cube clouds, as ONE instanced draw that wraps
 * around the camera in a toroidal box instead of 20 separate meshes.
 */
export class Clouds {
  constructor(seasonUniforms, count = 80, puffs = 6) {
    this.u = seasonUniforms;
    this.box = 7000;
    const rand = mulberry32(7);
    this.items = [];
    for (let c = 0; c < count; c++) {
      const base = new Vector3(rand() * this.box, 950 + rand() * 450, rand() * this.box);
      const size = 1 + rand() * 1.6;
      for (let i = 0; i < puffs; i++) {
        this.items.push({
          ci: c, base, off: new Vector3((i - puffs / 2) * 26 * size + rand() * 10, rand() * 14 * size, rand() * 30 - 15),
          rot: new Euler(rand() * 6, rand() * 6, rand() * 6),
          scale: (0.5 + rand() * 0.9) * size * 34,
        });
      }
    }
    this.material = new MeshLambertMaterial({ flatShading: true, transparent: true, opacity: 0.9, emissive: 0x3c414d });
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), this.material, this.items.length);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.drift = 0;
    this.lift = new Float32Array(count);    // how far the regional ground raises each cloud (plateaus have their own sky)
    this.liftAt = 0;
  }

  /**
   * @param anchors cumulus positions at cloud base above active thermals. The first clouds
   * are parked on them (so the sky shows where the lift is); the rest drift and wrap.
   */
  update(dt, cam, anchors = [], baseAt = null) {
    this.drift += dt * 6;
    const half = this.box / 2;
    this.material.color.copy(this.u.uCloud.value);
    const wrapC = (v, c) => ((((v - c + half) % this.box) + this.box) % this.box) - half + c;
    if (baseAt) {   // one cloud per frame: the whole deck is refreshed every second or so
      const c = this.liftAt = (this.liftAt + 1) % this.lift.length, it = this.items[c * (this.items.length / this.lift.length)];
      this.lift[c] = Math.max(0, baseAt(wrapC(it.base.x + this.drift, cam.x), wrapC(it.base.z + this.drift * 0.4, cam.z)) - 40);
    }
    this.items.forEach((it, i) => {
      const a = anchors[it.ci];
      if (a) {
        _m.compose(_p.set(a.x + it.off.x * a.size, a.y + 25 + it.off.y * a.size, a.z + it.off.z * a.size), _q.setFromEuler(it.rot), _s.setScalar(it.scale * a.size));
        this.mesh.setMatrixAt(i, _m);
        return;
      }
      const wrap = (v, c) => ((((v - c + half) % this.box) + this.box) % this.box) - half + c;
      const x = wrap(it.base.x + this.drift, cam.x), z = wrap(it.base.z + this.drift * 0.4, cam.z);
      it.rot.y += dt * 0.01;
      _m.compose(_p.set(x + it.off.x, it.base.y + this.lift[it.ci] + it.off.y, z + it.off.z), _q.setFromEuler(it.rot), _s.setScalar(it.scale));
      this.mesh.setMatrixAt(i, _m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/**
 * Wave clouds: where the lee wave behind a big ridge crests, a long flat bank of cloud stands
 * still in the wind. Built from the same tumbled blocks as the cumulus — a raft of slabs lying
 * across the wind, not a smooth lens — so it reads as cloud. Fly under its upwind edge to climb.
 */
export class Lenticulars {
  constructor(seasonUniforms, max = 5, puffs = 13) {
    this.u = seasonUniforms;
    this.max = max; this.puffs = puffs;
    this.material = new MeshLambertMaterial({ flatShading: true, transparent: true, opacity: 0.9, emissive: 0x3c414d });
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), this.material, max * puffs);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.grow = new Map();
  }

  update(dt, list) {
    this.material.color.copy(this.u.uCloud.value);
    let n = 0;
    const seen = new Set();
    for (const l of list.slice(0, this.max)) {
      const k = `${Math.round(l.x)},${Math.round(l.z)}`;
      seen.add(k);
      const g = Math.min(1, (this.grow.get(k) ?? 0) + dt * 0.25);     // condense in over a few seconds
      this.grow.set(k, g);
      const rand = mulberry32((Math.round(l.x) * 73856093) ^ (Math.round(l.z) * 19349663));
      const yaw = Math.PI / 2 - l.az, c = Math.cos(yaw), sn = Math.sin(yaw);
      for (let p = 0; p < this.puffs; p++) {
        const t = ((p + rand()) / this.puffs) * 2 - 1, taper = 1 - 0.55 * t * t;       // −1…1 along the bank, thinner at its ends
        const along = t * 640 * l.size, across = (rand() - 0.5) * 300 * l.size * taper;
        const up = ((rand() - 0.35) * 44 + 36 * (1 - t * t)) * l.size;
        _s.set((150 + 200 * rand()) * taper, 34 + 40 * rand(), (190 + 260 * rand()) * taper).multiplyScalar(l.size * g);
        _q.setFromEuler(_e.set((rand() - 0.5) * 0.16, yaw + (rand() - 0.5) * 0.7, (rand() - 0.5) * 0.16));
        _m.compose(_p.set(l.x + c * along + sn * across, l.y + up, l.z - sn * along + c * across), _q, _s);
        this.mesh.setMatrixAt(n++, _m);
      }
    }
    for (const k of this.grow.keys()) if (!seen.has(k)) this.grow.delete(k);
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Volcano plumes: a column of cube puffs that rises, leans downwind and thins out. A beacon from 50 km. */
export class Plumes {
  constructor(max = 3, puffs = 16) {
    this.max = max; this.puffs = puffs;
    this.material = new MeshLambertMaterial({ flatShading: true, transparent: true, opacity: 0.9 });
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), this.material, max * puffs);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.time = 0;
    this.ash = new Color(0x77706a); this.steam = new Color(0xeeeeee);
  }

  /** @param volcanoes landmarks of type 'volcano' (nearest first); wind (m/s) */
  update(dt, volcanoes, wx, wz) {
    this.time += dt;
    let n = 0;
    for (const v of volcanoes.slice(0, this.max)) {
      const active = !!v.lava, life = active ? 46 : 30, height = active ? 1500 : 520, grow = active ? 420 : 150;
      for (let i = 0; i < this.puffs; i++) {
        const age = (this.time / life + i / this.puffs + v.u) % 1;
        const up = 1 - Math.exp(-2.8 * age), fade = Math.min(1, age * 8) * (1 - sst01((age - 0.8) / 0.2));
        const wob = Math.sin(i * 12.9898 + v.w * 40) * 43758.5453, j = wob - Math.floor(wob);
        _p.set(v.x + wx * age * life * 1.6 + (j - 0.5) * 120 * age, v.top + 30 + height * up, v.z + wz * age * life * 1.6 + (0.5 - j) * 90 * age);
        _m.compose(_p, _q.setFromEuler(_e.set(i * 1.7 + this.time * 0.05, i * 2.3, i * 0.9)), _s.setScalar((50 + grow * Math.sqrt(age)) * fade));
        this.mesh.setMatrixAt(n, _m);
        this.mesh.setColorAt(n++, active ? this.ash : this.steam);
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
const sst01 = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

/**
 * Weather: petals / rain / leaves / snow. Zero CPU per frame — positions are a pure
 * function of (seed, time, camera) evaluated in the vertex shader, wrapped in a box
 * that travels with the camera. Two crossfading "types" during season transitions.
 */
export class Weather {
  constructor(seasonUniforms, count = 7000) {
    const geo = new InstancedBufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const seeds = new Float32Array(count * 4);
    const rand = mulberry32(99);
    for (let i = 0; i < seeds.length; i++) seeds[i] = rand();
    geo.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
    geo.instanceCount = count;

    this.uniforms = {
      uTime: seasonUniforms.uTime,
      uColA: seasonUniforms.uWeatherA, uColB: seasonUniforms.uWeatherB,
      uSunDir: seasonUniforms.uSunDir,
      uTypeA: { value: 0 }, uTypeB: { value: 0 }, uMix: { value: 0 },
      uCam: { value: new Vector3() }, uBox: { value: 160 }, uSeasonal: { value: 1 },
    };
    this.material = new ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true, depthWrite: false, blending: NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime, uTypeA, uTypeB, uMix, uBox, uSeasonal;
        uniform vec3 uCam;
        varying vec2 vUv;
        varying float vAlpha;
        varying float vType;
        varying float vShade;
        varying float vPick;
        mat3 rotXYZ(vec3 a) {
          vec3 s = sin(a), c = cos(a);
          return mat3(c.y*c.z, c.y*s.z, -s.y, s.x*s.y*c.z - c.x*s.z, s.x*s.y*s.z + c.x*c.z, s.x*c.y,
                      c.x*s.y*c.z + s.x*s.z, c.x*s.y*s.z - s.x*c.z, c.x*c.y);
        }
        void main() {
          // half the particles belong to the outgoing type, half to the incoming one
          bool second = aSeed.w > 0.5;
          float type = second ? uTypeB : uTypeA;
          float weight = (second ? uMix : 1.0 - uMix) * (type == 1.0 ? 1.0 : uSeasonal);     // rain falls anywhere; petals, leaves and snow need seasons
          vType = type;
          vPick = step(0.5, fract(aSeed.x * 7.31));
          float fall = type == 1.0 ? 26.0 : type == 3.0 ? 1.6 : type == 0.0 ? 2.0 : 2.8;
          float t = uTime + aSeed.w * 100.0;
          vec3 p = aSeed.xyz * uBox;
          p.y -= fall * t;
          float sway = type == 1.0 ? 0.0 : 1.0;
          p.x += sway * (sin(t * 0.7 + aSeed.y * 30.0) * 2.0 + t * 1.5);
          p.z += sway * cos(t * 0.5 + aSeed.x * 30.0) * 2.0;
          p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;

          vec3 corner = position;
          vec4 mv;
          if (type == 1.0) {               // rain: camera-facing vertical streak
            mv = viewMatrix * vec4(p, 1.0);
            vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
            vec3 side = normalize(cross(up, vec3(0.0, 0.0, 1.0)));
            mv.xyz += side * corner.x * 0.05 + up * corner.y * 1.6;
            vShade = 1.0;
          } else {                          // flakes / petals / leaves tumble in 3D
            float s = type == 3.0 ? 0.22 : 0.32;
            mat3 R = rotXYZ(vec3(t * (0.8 + aSeed.x), t * (1.1 + aSeed.y), aSeed.z * 6.0));
            vec3 local = R * vec3(corner.xy * s * vec2(1.0, type == 2.0 ? 0.6 : 1.0), 0.0);
            vShade = 0.65 + 0.35 * abs((R * vec3(0.0, 0.0, 1.0)).y);
            mv = viewMatrix * vec4(p + local, 1.0);
          }
          float d = length(p - uCam);
          vAlpha = weight * smoothstep(uBox * 0.5, uBox * 0.3, d) * smoothstep(1.5, 4.0, d) * step(fract(aSeed.x * 13.7), 0.999);
          vUv = corner.xy + 0.5;
          gl_Position = projectionMatrix * mv;
          if (vAlpha <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColA, uColB;
        varying vec2 vUv;
        varying float vAlpha, vType, vShade, vPick;
        void main() {
          vec2 q = vUv * 2.0 - 1.0;
          float shape;
          if (vType == 1.0) shape = 1.0 - abs(q.x);
          else if (vType == 3.0) shape = smoothstep(1.0, 0.3, length(q));
          else shape = smoothstep(1.0, 0.8, length(q * vec2(1.0, 1.0 + q.x * 0.5)));
          if (shape < 0.02) discard;
          vec3 col = mix(uColA, uColB, vPick) * vShade;
          float a = vType == 1.0 ? 0.35 : 0.95;
          gl_FragColor = vec4(col * (vType == 3.0 ? 1.2 : 1.0), shape * vAlpha * a);
        }`,
    });
    this.mesh = new Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  update(camPos, [typeA, typeB, mix]) {
    this.uniforms.uCam.value.copy(camPos);
    this.uniforms.uSeasonal.value = seasonal(camPos.x, camPos.z);
    this.uniforms.uTypeA.value = typeA;
    this.uniforms.uTypeB.value = typeB;
    this.uniforms.uMix.value = mix;
  }
}

/**
 * Energy orbs: HDR-bright so they bloom, collected for fuel + score.
 * Always kept ahead of the aircraft along its heading.
 */
export class Orbs {
  constructor(terrain) {
    this.terrain = terrain;
    this.count = GAMEPLAY.orbCount;
    this.items = Array.from({ length: this.count }, () => ({ pos: new Vector3(), alive: false, phase: Math.random() * 6 }));
    const mat = new MeshBasicMaterial({ color: new Color(4.0, 2.6, 0.6) });
    this.mesh = new InstancedMesh(new IcosahedronGeometry(2.4, 0), mat, this.count);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.halo = new InstancedMesh(new IcosahedronGeometry(4.2, 1), new MeshBasicMaterial({ color: new Color(1.6, 0.9, 0.25), transparent: true, opacity: 0.18, depthWrite: false }), this.count);
    this.halo.frustumCulled = false;
    this.time = 0;
  }

  respawn(item, origin, heading) {
    const ang = heading + (Math.random() - 0.5) * 1.6;
    const dist = 350 + Math.random() * 900;
    const x = origin.x + Math.sin(ang) * -dist, z = origin.z + Math.cos(ang) * -dist;
    const ground = Math.max(this.terrain.groundHeight(x, z), 0);
    item.pos.set(x, ground + 25 + Math.random() * 110, z);
    item.alive = true;
  }

  /** @returns number of orbs collected this step */
  update(dt, planePos, planeVel, active) {
    this.time += dt;
    const heading = Math.atan2(-planeVel.x, -planeVel.z);
    let collected = 0;
    const r2 = GAMEPLAY.orbRadius ** 2;
    this.items.forEach((it, i) => {
      if (!it.alive || it.pos.distanceToSquared(planePos) > 1800 * 1800) this.respawn(it, planePos, heading);
      if (active && it.pos.distanceToSquared(planePos) < r2) {
        collected++;
        this.lastCollected = it.pos.clone();
        this.respawn(it, planePos, heading);
      }
      const bob = Math.sin(this.time * 2 + it.phase) * 1.2;
      _e.set(this.time * 0.9 + it.phase, this.time * 1.3, 0);
      _m.compose(_p.copy(it.pos).setY(it.pos.y + bob), _q.setFromEuler(_e), _s.setScalar(1));
      this.mesh.setMatrixAt(i, _m);
      _m.compose(_p, _q, _s.setScalar(1 + 0.08 * Math.sin(this.time * 5 + it.phase)));
      this.halo.setMatrixAt(i, _m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.halo.instanceMatrix.needsUpdate = true;
    return collected;
  }
}
