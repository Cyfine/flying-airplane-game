import { BufferGeometry, BufferAttribute, Mesh, ShaderMaterial, Vector2, Vector4, Color, Group, CircleGeometry } from 'three';
import { SKY_GLSL, SEASONAL_GLSL, EVERGREEN, seasonal } from './Seasons.js';
import { HAZE_GLSL } from './Haze.js';
import { WORLD } from '../config.js';

/**
 * The sea is a wind sea: every wave runs within ±70° of one direction, the way waves under a
 * steady wind do (crossing trains of equal waves draw a chequerboard no ocean has).
 * [heading offset °, wavelength m, amplitude m, steepness]. The first GEO waves move the surface
 * (mirrored exactly in JS for buoyancy); the rest are wavelets that only shade it.
 */
const WIND_DEG = 17;
const SPECTRUM = [
  [-6, 62, 0.55, 0.55], [19, 37, 0.32, 0.6], [-27, 21, 0.18, 0.7], [38, 11, 0.08, 0.7],
  [52, 27, 0.2, 0], [-44, 16, 0.12, 0], [9, 8.3, 0.06, 0], [-61, 6.1, 0.045, 0], [71, 4.4, 0.03, 0], [-17, 3.1, 0.022, 0],
];
const GEO = 4;
// [dirX, dirZ, wavelength m, amplitude m, steepness]
const WAVES = SPECTRUM.map(([deg, len, amp, q]) => { const a = (WIND_DEG + deg) * Math.PI / 180; return [Math.cos(a), Math.sin(a), len, amp, q]; });
const MAX_RIPPLES = 16;

/** How much of winter's ice forms at (x, z): all of it at home and north, none in the warm south. */
export const seaIce = seasonal;

const WAVE_GLSL = /* glsl */ `
uniform float uTime;
uniform float uWaves;
uniform float uIce;
uniform vec4 uRipples[${MAX_RIPPLES}];
uniform float uRipK[${MAX_RIPPLES}];
const int NG = ${GEO};
const int NW = ${WAVES.length};
const vec4 W_DIR_LEN[NW] = vec4[NW](${WAVES.map((w) => `vec4(${w[0].toFixed(4)}, ${w[1].toFixed(4)}, ${w[2].toFixed(2)}, ${w[3].toFixed(3)})`).join(', ')});
const float W_Q[NW] = float[NW](${WAVES.map((w) => w[4].toFixed(2)).join(', ')});

${SEASONAL_GLSL}
// how frozen the water is here (season × latitude)
float iceAt(vec2 p) { return uIce * seasonal(p); }

// Gerstner displacement (xz pinch + y) of the waves that move the surface.
vec3 gerstner(vec2 p, float amp) {
  vec3 d = vec3(0.0);
  for (int i = 0; i < NG; i++) {
    vec2 dir = W_DIR_LEN[i].xy;
    float k = 6.2831853 / W_DIR_LEN[i].z;
    float a = W_DIR_LEN[i].w * amp;
    float f = k * (dot(dir, p) - sqrt(9.81 / k) * uTime);
    d.xz += W_Q[i] * a * dir * cos(f);
    d.y += a * sin(f);
  }
  return d;
}

// Rings from splashes and the low-flying wake: the deep-water answer to a point disturbance
// (Cauchy–Poisson). Water waves are dispersive, ω² = g·k, so at time t the wavenumber found at
// distance r is k = g·t² / (4·r²) and the phase is g·t² / (4·r): long waves lead, short ones
// trail, and the ring pattern keeps stretching. A splash of a given size puts its energy into
// wavelengths near that size (k0), which travel at the group speed ½√(g/k0); amplitude falls as 1/r.
float ripples(vec2 p, float open, out float crest) {
  float h = 0.0;
  crest = 0.0;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 r = uRipples[i];
    float age = uTime - r.z, k0 = uRipK[i];
    float life = 4.0 + 9.0 / sqrt(k0);
    if (r.w <= 0.0 || age < 0.03 || age > life) continue;
    float dist = max(length(p - r.xy), 0.3);
    float kk = 9.81 * age * age / (4.0 * dist * dist);                // the wavenumber here, now
    float lk = log(kk / k0);
    float env = exp(-lk * lk * 1.2) * (1.0 - smoothstep(0.6 * life, life, age)) * r.w * open / (1.0 + k0 * dist * 0.2);
    float c = cos(9.81 * age * age / (4.0 * dist));
    h += env * c;
    crest += smoothstep(0.14, 0.4, env * kk) * smoothstep(0.3, 1.0, c);   // foam where the wave is steep (amplitude × wavenumber), not wherever it is high
  }
  return h;
}
`;

export class Water {
  constructor(seasonUniforms) {
    this.ripples = Array.from({ length: MAX_RIPPLES }, () => new Vector4(0, 0, -100, 0));
    this.rippleK = new Array(MAX_RIPPLES).fill(1);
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
      uRipples: { value: this.ripples }, uRipK: { value: this.rippleK },
      tScene: { value: null }, tDepth: { value: null },
      uResolution: { value: new Vector2(1, 1) },
      uNear: { value: 1 }, uFar: { value: 10000 },
      uFogColor: { value: new Color() }, uFogDensity: { value: WORLD.fogDensity },
      uDepthTrust: { value: 1e9 },      // beyond this distance the depth buffer cannot tell how deep the water is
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
          float open = 1.0 - iceAt(wp.xz), crest;
          vec3 d = gerstner(wp.xz, uWaves * open);
          d.y += ripples(wp.xz, open, crest);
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
        ${HAZE_GLSL}
        uniform vec3 uDeep, uShallow, uFogColor;
        uniform float uFogDensity, uNear, uFar, uDepthTrust;
        uniform sampler2D tScene, tDepth;
        uniform vec2 uResolution;
        varying vec3 vWorld;
        varying float vViewDist;

        // integer hash: the same quality 60 km from home as at the pier (sin-hashes fall apart out there)
        float hash(vec2 p) {
          uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334673u, 3812015801u);
          uint n = (q.x ^ q.y) * 1597334673u;
          return float(n >> 8) * (1.0 / 16777215.0);
        }
        // smooth value noise and its gradient: .x value 0..1, .yz d/dx, d/dy
        vec3 noised(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
          float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
          return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y, du * vec2(b - a + (a - b - c + d) * u.y, c - a + (a - b - c + d) * u.x));
        }
        float vnoise(vec2 p) { return noised(p).x; }
        const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);
        float sceneDist(vec2 uv) {
          return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar);
        }

        void main() {
          vec2 P = vWorld.xz;
          // how many metres of water this pixel covers: nothing finer than that may be drawn as a wave
          float fp = max(length(dFdx(P)), length(dFdy(P)));
          float camDist = length(cameraPosition - vWorld);

          // regional ice, broken into floes along its edge
          float iceBase = iceAt(P);
          float gIce = iceBase <= 0.001 ? 0.0 : smoothstep(0.25, 0.5, iceBase + (vnoise(P / 190.0) - 0.5) * 0.4 * (1.0 - smoothstep(0.9, 1.0, iceBase)));
          float open = 1.0 - gIce;

          // gusts: the wind never blows evenly, so the sea is rougher in patches hundreds of metres wide
          float gust = 0.5 + 0.7 * vnoise(P / 430.0 + uTime * vec2(0.012, 0.004)) + 0.5 * vnoise(TURN * P / 1700.0 - uTime * 0.003);
          float farMix = smoothstep(300.0, 900.0, camDist);                   // (the waves that move the mesh keep their true size near the camera)
          vec2 bend = 14.0 * (vec2(vnoise(P / 210.0 + 3.7), vnoise(TURN * P / 210.0 - 8.1)) - 0.5);   // crests are never ruler-straight

          vec2 grad = vec2(0.0);
          float lost = 0.0;                                                    // slope variance of the waves too fine to draw
          for (int i = 0; i < NW; i++) {
            vec2 dir = W_DIR_LEN[i].xy;
            float len = W_DIR_LEN[i].z, k = 6.2831853 / len;
            bool geo = i < NG;
            float sl = W_DIR_LEN[i].w * k * uWaves * open * (geo ? mix(1.0, gust, farMix) : gust);
            float keep = 1.0 - smoothstep(0.18, 0.5, fp / len);
            float f = k * (dot(dir, P + bend * (geo ? farMix : 1.0)) - sqrt(9.81 / k) * uTime);
            grad += keep * sl * dir * cos(f);
            lost += (1.0 - keep * keep) * sl * sl * 0.5;
          }
          // ripple gradient by central differences
          float crest = 0.0;
          if (vViewDist < 700.0 && open > 0.01) {
            float e = 0.6, c0, c1;
            float rx = ripples(P + vec2(e, 0.0), open, c0) - ripples(P - vec2(e, 0.0), open, c1);
            float rz = ripples(P + vec2(0.0, e), open, c0) - ripples(P - vec2(0.0, e), open, c1);
            ripples(P, open, crest);
            grad += vec2(rx, rz) / (2.0 * e);
          }
          // capillary detail, as long as a pixel is smaller than it
          float detail = (1.0 - smoothstep(0.35, 1.4, fp)) * open * gust;
          if (detail > 0.0) {
            vec2 q = P * 0.35 + vec2(uTime * 0.6, uTime * 0.4);
            grad += detail * (0.05 * noised(q).yz + 0.035 * noised(TURN * q * 2.3 - uTime * 0.5).yz);
          }
          lost += (1.0 - smoothstep(0.35, 1.4, fp) > 0.0 ? 0.0 : 1.0) * 0.0015 * open * gust * gust;
          vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));

          vec3 V = normalize(cameraPosition - vWorld);
          float sigma = sqrt(lost);                                            // rms slope hidden inside the pixel
          float NdV = max(max(dot(N, V), 0.0), 1.4 * sigma);                  // a rough sea never becomes a perfect mirror at the horizon
          float fres = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          vec3 refl = skyColor(normalize(R + vec3(0.0, 1.6 * sigma, 0.0)));    // and what it mirrors is sky from a little higher up

          // Refraction: look up what's behind the surface, distorted by the normal.
          vec2 suv = gl_FragCoord.xy / uResolution;
          float thick0 = max(sceneDist(suv) - vViewDist, 0.0);
          vec2 ruv = suv + N.xz * 0.04 * clamp(thick0 / 6.0, 0.0, 1.0) * open;
          float thick = sceneDist(ruv) - vViewDist;
          if (thick < 0.0) { ruv = suv; thick = thick0; }
          vec3 refr = texture2D(tScene, ruv).rgb;
          float blind = smoothstep(0.5 * uDepthTrust, uDepthTrust, vViewDist);
          thick = mix(thick, 40.0, blind);

          // Beer–Lambert absorption: red dies first, so deep water turns blue-green.
          vec3 absorb = exp(-vec3(0.45, 0.12, 0.08) * thick * 0.55);
          float ssn = seasonal(P);                                             // the warm south keeps its summer sea
          vec3 scatter = mix(mix(${EVERGREEN.waterShallow}, uShallow, ssn), mix(${EVERGREEN.waterDeep}, uDeep, ssn), 1.0 - exp(-thick * 0.08));
          vec3 col = refr * absorb + scatter * (1.0 - absorb) * 0.9;
          col *= 1.0 + 0.1 * (gust - 1.1) * smoothstep(1.0, 6.0, fp) * open;   // from high up the gust patches read as lighter and darker water

          // Shore foam + ripple crests. Far away the lace of foam blurs into a pale surf line.
          float n = vnoise(P * 0.5 + uTime * 0.3) * 0.6 + vnoise(TURN * P * 1.7 - uTime * 0.2) * 0.4;
          float lace = smoothstep(0.35, 0.7, n + 0.25 * sin(uTime * 1.5 - thick * 3.0));
          float foam = smoothstep(1.6, 0.0, thick) * mix(lace, 0.4, smoothstep(0.8, 3.0, fp)) * (1.0 - blind);
          foam = max(foam, clamp(crest * 1.6, 0.0, 1.0) * smoothstep(0.3, 0.6, n));
          foam *= open;

          col = mix(col, refl, fres * (1.0 - foam));
          // sun glitter: a needle-sharp glint on waves you can see, a broad shimmering path where they are too small to see
          float RdS = max(dot(R, uSunDir), 0.0);
          float shin = 1.0 / (4.0 * (0.00028 + lost));
          float spec = pow(RdS, shin) * 0.044 * shin * mix(1.0, 0.16, smoothstep(0.0, 0.004, lost)) + pow(RdS, 90.0) * 0.6 * (1.0 - smoothstep(0.0, 0.004, lost));
          col += uSun * spec * (1.0 - foam) * open;
          col = mix(col, vec3(0.92, 0.95, 0.97), foam * 0.85);

          // Ice: frozen surface with crack lines and frosty refraction.
          if (gIce > 0.001) {
            vec2 cp = P * 0.06;
            float fine = 1.0 - smoothstep(1.5, 6.0, fp);
            float cracks = (smoothstep(0.03, 0.0, abs(vnoise(cp * 3.0) - 0.5)) * 0.5 + smoothstep(0.02, 0.0, abs(vnoise(cp * 9.0 + 7.0) - 0.5)) * 0.3) * fine;
            vec3 ice = mix(vec3(0.38, 0.6, 0.74), vec3(0.62, 0.8, 0.9), vnoise(cp * 1.3)) * (1.0 - cracks * 0.45);
            ice = mix(ice, refr * vec3(0.7, 0.85, 0.95), 0.12 * exp(-thick * 0.2));
            vec3 Ri = reflect(-V, vec3(0.0, 1.0, 0.0));
            vec3 iceCol = mix(ice, skyColor(Ri), 0.15 + (0.02 + 0.98 * pow(1.0 - max(V.y, 0.0), 5.0)) * 0.6) + uSun * pow(max(dot(Ri, uSunDir), 0.0), 300.0) * 6.0;
            col = mix(col, iceCol, gIce);
          }

          col = mix(col, uFogColor, hazeFactor(uFogDensity, camDist, vWorld.y, cameraPosition.y));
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
    const amp = u.uWaves.value * (1 - u.uIce.value * seaIce(x, z));
    const t = u.uTime.value;
    let h = this.levelFn(x, z);
    if (h !== WORLD.waterLevel) return h + 0.05 * amp * Math.sin(0.5 * x + 0.35 * z - 1.4 * t);   // a lake: ripples, no swell
    if (amp > 0.001) {
      for (let i = 0; i < GEO; i++) {
        const w = WAVES[i], k = (2 * Math.PI) / w[2];
        h += w[3] * amp * Math.sin(k * (w[0] * x + w[1] * z - Math.sqrt(9.81 / k) * t));
      }
    }
    return h;
  }

  /**
   * @param strength amplitude near the source (m)   @param size radius of what made it (m): sets the wavelength, ≈ 2.2 × size.
   * Callers that only know "how hard" get a size to match. Takes the slot of the ring with the least left in it.
   */
  addRipple(x, z, strength, size) {
    if (size === undefined) { size = 0.5 + 1.2 * strength; strength = 0.25 * Math.min(strength, 2.5); }
    const k0 = 2 * Math.PI / (2.2 * Math.max(0.4, size)), now = this.u.uTime.value;
    let slot = 0, least = Infinity;
    for (let i = 0; i < MAX_RIPPLES; i++) {
      const r = this.ripples[i], life = 4 + 9 / Math.sqrt(this.rippleK[i]), age = now - r.z;
      const left = r.w <= 0 || age > life ? 0 : r.w * (1 - age / life);
      if (left < least) { least = left; slot = i; }
    }
    this.ripples[slot].set(x, z, now, strength);
    this.rippleK[slot] = k0;
  }

  update(camera, fog) {
    const s = 24;   // snap so the grid doesn't swim
    this.mesh.position.set(Math.round(camera.position.x / s) * s, 0, Math.round(camera.position.z / s) * s);
    this.lakeWaves.value = this.u.uWaves.value * 0.22;
    this.material.uniforms.uNear.value = camera.near;
    this.material.uniforms.uFar.value = camera.far;
    this.material.uniforms.uFogColor.value.copy(fog.color);
    this.material.uniforms.uFogDensity.value = fog.density;
    // a 24-bit depth buffer is good to ~1 m at this distance; with reversed-Z there is no such limit
    this.material.uniforms.uDepthTrust.value = this.preciseDepth ? 1e9 : 4100 * Math.sqrt(camera.near);
  }
}
