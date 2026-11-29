import { BufferGeometry, BufferAttribute, Mesh, ShaderMaterial, Vector2, Vector4, Color, Group, CircleGeometry } from 'three';
import { SKY_GLSL } from './Seasons.js';
import { WORLD } from '../config.js';

// Wave set: [dirX, dirZ, wavelength m, amplitude m, steepness]. Mirrored exactly in GLSL and JS.
const WAVES = [
  [1.0, 0.3, 62, 0.55, 0.55],
  [-0.4, 1.0, 37, 0.32, 0.6],
  [0.75, -0.65, 21, 0.18, 0.7],
  [-0.9, -0.35, 11, 0.08, 0.7],
];
for (const w of WAVES) { const l = Math.hypot(w[0], w[1]); w[0] /= l; w[1] /= l; }
const MAX_RIPPLES = 16;

const WAVE_GLSL = /* glsl */ `
uniform float uTime;
uniform float uWaves;
uniform float uIce;
uniform vec4 uRipples[${MAX_RIPPLES}];
const int NW = ${WAVES.length};
const vec4 W_DIR_LEN[NW] = vec4[NW](${WAVES.map((w) => `vec4(${w[0].toFixed(4)}, ${w[1].toFixed(4)}, ${w[2].toFixed(2)}, ${w[3].toFixed(3)})`).join(', ')});
const float W_Q[NW] = float[NW](${WAVES.map((w) => w[4].toFixed(2)).join(', ')});

// Gerstner displacement (xz pinch + y) and analytic height gradient.
vec3 gerstner(vec2 p, out vec2 grad) {
  vec3 d = vec3(0.0);
  grad = vec2(0.0);
  float amp = uWaves * (1.0 - uIce);
  for (int i = 0; i < NW; i++) {
    vec2 dir = W_DIR_LEN[i].xy;
    float k = 6.2831853 / W_DIR_LEN[i].z;
    float a = W_DIR_LEN[i].w * amp;
    float c = sqrt(9.81 / k);
    float f = k * (dot(dir, p) - c * uTime);
    d.xz += W_Q[i] * a * dir * cos(f);
    d.y += a * sin(f);
    grad += a * k * dir * cos(f);
  }
  return d;
}

// Expanding ring ripples from splashes and the low-flying wake.
float ripples(vec2 p, out float crest) {
  float h = 0.0;
  crest = 0.0;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > 7.0) continue;
    float dist = length(p - r.xy);
    float front = age * 7.0;
    float x = dist - front;
    float env = exp(-x * x / (3.0 + age * 3.0)) * exp(-age * 0.6) * r.w * (1.0 - uIce);
    h += env * sin(x * 1.1);
    crest += env * smoothstep(0.3, 1.0, sin(x * 1.1));
  }
  return h;
}
`;

export class Water {
  constructor(seasonUniforms) {
    this.ripples = Array.from({ length: MAX_RIPPLES }, () => new Vector4(0, 0, -100, 0));
    this.rippleHead = 0;
    this.u = seasonUniforms;

    /** Perched lakes (crater lakes, plateau lakes): discs of the same water at their own level. */
    this.levelFn = () => WORLD.waterLevel;
    this.lakes = new Map();
    this.lakeGroup = new Group();
    this.lakeWaves = { value: 0 };
    const shared = {
      uTime: seasonUniforms.uTime, uIce: seasonUniforms.uIce,
      uZenith: seasonUniforms.uZenith, uHorizon: seasonUniforms.uHorizon,
      uSun: seasonUniforms.uSun, uSunDir: seasonUniforms.uSunDir,
      uDeep: seasonUniforms.uWaterDeep, uShallow: seasonUniforms.uWaterShallow,
      uRipples: { value: this.ripples },
      tScene: { value: null }, tDepth: { value: null },
      uResolution: { value: new Vector2(1, 1) },
      uNear: { value: 1 }, uFar: { value: 10000 },
      uFogColor: { value: new Color() }, uFogDensity: { value: WORLD.fogDensity },
    };
    this.material = this.makeMaterial({ ...shared, uWaves: seasonUniforms.uWaves });
    this.lakeMaterial = this.makeMaterial({ ...shared, uWaves: this.lakeWaves });

    this.mesh = new Mesh(Water.makeGrid(256, 100000), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  makeMaterial(uniforms) {
    return new ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        ${WAVE_GLSL}
        varying vec3 vWorld;
        varying float vViewDist;
        void main() {
          vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
          vec2 g; float crest;
          vec3 d = gerstner(wp.xz, g);
          d.y += ripples(wp.xz, crest);
          float fade = 1.0 - smoothstep(300.0, 900.0, length(wp.xz - cameraPosition.xz));
          wp += d * fade;
          vWorld = wp;
          vec4 mv = viewMatrix * vec4(wp, 1.0);
          vViewDist = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        #include <packing>
        ${WAVE_GLSL}
        ${SKY_GLSL}
        uniform vec3 uDeep, uShallow, uFogColor;
        uniform float uFogDensity, uNear, uFar;
        uniform sampler2D tScene, tDepth;
        uniform vec2 uResolution;
        varying vec3 vWorld;
        varying float vViewDist;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453); }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        float sceneDist(vec2 uv) {
          return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar);
        }

        void main() {
          vec2 grad; float crest;
          gerstner(vWorld.xz, grad);
          // ripple gradient by central differences
          crest = 0.0;
          if (vViewDist < 700.0 && uIce < 0.99) {
            float e = 0.6, c0, c1;
            float rx = ripples(vWorld.xz + vec2(e, 0.0), c0) - ripples(vWorld.xz - vec2(e, 0.0), c1);
            float rz = ripples(vWorld.xz + vec2(0.0, e), c0) - ripples(vWorld.xz - vec2(0.0, e), c1);
            ripples(vWorld.xz, crest);
            grad += vec2(rx, rz) / (2.0 * e);
          }
          // high-frequency detail, faded with distance to avoid shimmer
          float detail = (1.0 - smoothstep(60.0, 500.0, vViewDist)) * (1.0 - uIce);
          vec2 q = vWorld.xz * 0.35 + vec2(uTime * 0.6, uTime * 0.4);
          grad += detail * 0.18 * (vec2(vnoise(q), vnoise(q + 19.1)) - 0.5);
          vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));

          vec3 V = normalize(cameraPosition - vWorld);
          float NdV = max(dot(N, V), 0.0);
          float fres = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          vec3 refl = skyColor(R);

          // Refraction: look up what's behind the surface, distorted by the normal.
          vec2 suv = gl_FragCoord.xy / uResolution;
          float thick0 = max(sceneDist(suv) - vViewDist, 0.0);
          vec2 ruv = suv + N.xz * 0.04 * clamp(thick0 / 6.0, 0.0, 1.0) * (1.0 - uIce);
          float thick = sceneDist(ruv) - vViewDist;
          if (thick < 0.0) { ruv = suv; thick = thick0; }
          vec3 refr = texture2D(tScene, ruv).rgb;

          // Beer–Lambert absorption: red dies first, so deep water turns blue-green.
          vec3 absorb = exp(-vec3(0.45, 0.12, 0.08) * thick * 0.55);
          vec3 scatter = mix(uShallow, uDeep, 1.0 - exp(-thick * 0.08));
          vec3 col = refr * absorb + scatter * (1.0 - absorb) * 0.9;

          // Shore foam + ripple crests.
          float n = vnoise(vWorld.xz * 0.5 + uTime * 0.3) * 0.6 + vnoise(vWorld.xz * 1.7 - uTime * 0.2) * 0.4;
          float foam = smoothstep(1.6, 0.0, thick) * smoothstep(0.35, 0.7, n + 0.25 * sin(uTime * 1.5 - thick * 3.0));
          foam = max(foam, clamp(crest * 1.6, 0.0, 1.0) * smoothstep(0.3, 0.6, n));
          foam *= (1.0 - uIce);

          col = mix(col, refl, fres * (1.0 - foam));
          float spec = pow(max(dot(R, uSunDir), 0.0), 900.0) * 40.0 + pow(max(dot(R, uSunDir), 0.0), 90.0) * 0.6;
          col += uSun * spec * (1.0 - foam);
          col = mix(col, vec3(0.92, 0.95, 0.97), foam * 0.85);

          // Ice: frozen surface with crack lines and frosty refraction.
          if (uIce > 0.001) {
            vec2 cp = vWorld.xz * 0.06;
            float cracks = smoothstep(0.03, 0.0, abs(vnoise(cp * 3.0) - 0.5)) * 0.5 + smoothstep(0.02, 0.0, abs(vnoise(cp * 9.0 + 7.0) - 0.5)) * 0.3;
            vec3 ice = mix(vec3(0.38, 0.6, 0.74), vec3(0.62, 0.8, 0.9), vnoise(cp * 1.3)) * (1.0 - cracks * 0.45);
            ice = mix(ice, refr * vec3(0.7, 0.85, 0.95), 0.12 * exp(-thick * 0.2));
            vec3 iceCol = mix(ice, refl, 0.15 + fres * 0.6) + uSun * pow(max(dot(R, uSunDir), 0.0), 300.0) * 6.0;
            col = mix(col, iceCol, smoothstep(0.0, 1.0, uIce));
          }

          float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vViewDist * vViewDist);
          col = mix(col, uFogColor, fogF);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
  }

  /** Show a disc of water for every lake in the list ({ x, z, r, level }); drop the ones no longer listed. */
  setLakes(list, layer) {
    const seen = new Set();
    for (const lk of list) {
      const k = `${Math.round(lk.x)},${Math.round(lk.z)}`;
      seen.add(k);
      if (this.lakes.has(k)) continue;
      const geo = new CircleGeometry(lk.r, 48);
      geo.rotateX(-Math.PI / 2);
      const m = new Mesh(geo, this.lakeMaterial);
      m.position.set(lk.x, lk.level, lk.z);
      m.renderOrder = 1;
      m.layers.set(layer);
      this.lakeGroup.add(m);
      this.lakes.set(k, m);
    }
    for (const [k, m] of this.lakes) if (!seen.has(k)) { this.lakeGroup.remove(m); m.geometry.dispose(); this.lakes.delete(k); }
  }

  /** Grid dense in the centre, sparse at the rim: detail where the camera is. */
  static makeGrid(n, extent) {
    const row = n + 1;
    const pos = new Float32Array(row * row * 3);
    const warp = (u) => extent * (0.0066 * u + 0.9934 * Math.sign(u) * Math.abs(u) ** 4.2);   // ~5 m cells under the camera, km-sized at the horizon
    for (let j = 0; j < row; j++) {
      for (let i = 0; i < row; i++) {
        const k = (j * row + i) * 3;
        pos[k] = warp(i / n * 2 - 1);
        pos[k + 1] = WORLD.waterLevel;
        pos[k + 2] = warp(j / n * 2 - 1);
      }
    }
    const idx = new Uint32Array(n * n * 6);
    let o = 0;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
        idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d;
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setIndex(new BufferAttribute(idx, 1));
    return g;
  }

  /** CPU mirror of the GLSL height (vertical part) for buoyancy and splash tests. */
  heightAt(x, z) {
    const u = this.u;
    const amp = u.uWaves.value * (1 - u.uIce.value);
    const t = u.uTime.value;
    let h = this.levelFn(x, z);
    if (h !== WORLD.waterLevel) return h + 0.05 * amp * Math.sin(0.5 * x + 0.35 * z - 1.4 * t);   // a lake: ripples, no swell
    if (amp > 0.001) {
      for (const w of WAVES) {
        const k = (2 * Math.PI) / w[2];
        h += w[3] * amp * Math.sin(k * (w[0] * x + w[1] * z - Math.sqrt(9.81 / k) * t));
      }
    }
    return h;
  }

  addRipple(x, z, strength) {
    const r = this.ripples[this.rippleHead];
    this.rippleHead = (this.rippleHead + 1) % MAX_RIPPLES;
    r.set(x, z, this.u.uTime.value, Math.min(strength, 2.5));
  }

  update(camera, fog) {
    const s = 24;   // snap so the grid doesn't swim
    this.mesh.position.set(Math.round(camera.position.x / s) * s, 0, Math.round(camera.position.z / s) * s);
    this.lakeWaves.value = this.u.uWaves.value * 0.22;
    this.material.uniforms.uNear.value = camera.near;
    this.material.uniforms.uFar.value = camera.far;
    this.material.uniforms.uFogColor.value.copy(fog.color);
    this.material.uniforms.uFogDensity.value = fog.density;
  }
}
