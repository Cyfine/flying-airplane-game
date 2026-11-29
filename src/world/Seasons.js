import { Color, Vector3 } from 'three';
import { SEASONS } from '../config.js';
import { CLIMATE_HALF } from './worldgen.js';

/**
 * Seasons drive *uniforms*, not geometry: one shared uniform object is referenced by the
 * terrain, tree, water, sky and weather shaders, so a season change is a few dozen floats
 * per frame instead of regenerating meshes.
 */
const PALETTES = [
  {
    name: 'Spring', weather: 0, music: 'Spring',
    zenith: 0x4f86d9, horizon: 0xf3d8cc, sun: 0xfff0dc, sunIntensity: 3.0, sunElev: 0.62, sunAz: 0.9,
    hemiSky: 0xcfe0ff, hemiGround: 0x5f7f45, hemiIntensity: 1.25,
    grassA: 0x6fbf4a, grassB: 0xa4cf55, sand: 0xe7d7a2, rock: 0x8c847c, snow: 0xf4f7fb, snowLine: 330,
    leafA: 0xf7a3c0, leafB: 0x78c457, pine: 0x2f7d4f, trunk: 0x6b4a35, snowCover: 0,
    ice: 0, waterDeep: 0x14607a, waterShallow: 0x4fb7ad, waves: 1.0, fog: 0.00007,
    weatherA: 0xffb8d2, weatherB: 0xfff4f8, cloud: 0xfff4f2, windSpeed: 4, windAz: 0.4, thermals: 1.0,
  },
  {
    name: 'Summer', weather: 1, music: 'Summer',
    zenith: 0x2f79dc, horizon: 0xc4dfee, sun: 0xffffff, sunIntensity: 3.4, sunElev: 0.95, sunAz: 1.7,
    hemiSky: 0xd8e8ff, hemiGround: 0x4d7a3c, hemiIntensity: 1.2,
    grassA: 0x4fa83d, grassB: 0x7fbd45, sand: 0xead9a0, rock: 0x8a8276, snow: 0xf4f7fb, snowLine: 440,
    leafA: 0x3f9e3a, leafB: 0x68b445, pine: 0x24633c, trunk: 0x6b4a35, snowCover: 0,
    ice: 0, waterDeep: 0x0a4f7d, waterShallow: 0x37c0c5, waves: 1.45, fog: 0.00008,
    weatherA: 0xaecbe0, weatherB: 0xdce9f5, cloud: 0xf2f5fa, windSpeed: 3, windAz: 1.2, thermals: 1.3,
  },
  {
    name: 'Fall', weather: 2, music: 'Fall',
    zenith: 0x5a64b8, horizon: 0xf7b48a, sun: 0xffcf9a, sunIntensity: 2.8, sunElev: 0.32, sunAz: 2.6,
    hemiSky: 0xffd9c0, hemiGround: 0x6d5a35, hemiIntensity: 1.15,
    grassA: 0xb4a447, grassB: 0x8f8a3c, sand: 0xe2cf98, rock: 0x857a70, snow: 0xf4f2f0, snowLine: 300,
    leafA: 0xeb7a2c, leafB: 0xc93f28, pine: 0x34603b, trunk: 0x5f412e, snowCover: 0,
    ice: 0, waterDeep: 0x23496a, waterShallow: 0x5a8f88, waves: 1.2, fog: 0.000078,
    weatherA: 0xeb7a2c, weatherB: 0xd9a339, cloud: 0xffe6d6, windSpeed: 7, windAz: 0.0, thermals: 0.75,
  },
  {
    name: 'Winter', weather: 3, music: 'Winter',
    zenith: 0x5f82bd, horizon: 0xd3dce8, sun: 0xfff1e0, sunIntensity: 2.3, sunElev: 0.3, sunAz: 3.5,
    hemiSky: 0xc9d8f0, hemiGround: 0x7d8796, hemiIntensity: 0.85,
    grassA: 0xe6ecf3, grassB: 0xd6e0eb, sand: 0xcfd6dc, rock: 0x6e6b72, snow: 0xeef3f9, snowLine: -40,
    leafA: 0x7a6552, leafB: 0x8d7663, pine: 0x274a3c, trunk: 0x4f3a2e, snowCover: 1,
    ice: 1, waterDeep: 0x2b5874, waterShallow: 0x8fc0d2, waves: 0.35, fog: 0.00011,
    weatherA: 0xffffff, weatherB: 0xe8f0ff, cloud: 0xe9eef6, windSpeed: 8, windAz: -0.6, thermals: 0.4,
  },
];

/**
 * Seasons belong to latitudes that have them. 1 at home and north of it (snow, ice, autumn
 * colours), 0 in the warm south, which stays summer-green all year; a wandering edge between.
 * Sines only, so every shader and the physics agree to the metre.
 */
export function seasonal(x, z) {
  const lat = Math.sin(Math.PI * z / CLIMATE_HALF) + 0.1 * Math.sin(x / 5200 + 2 * Math.sin(z / 7100)) + 0.05 * Math.sin(x / 1300 - z / 1700);
  const t = Math.min(1, Math.max(0, (0.38 - lat) / 0.18));
  return t * t * (3 - 2 * t);
}
export const SEASONAL_GLSL = /* glsl */ `
float seasonal(vec2 p) {
  float lat = sin(p.y * ${(Math.PI / CLIMATE_HALF).toExponential(6)}) + 0.1 * sin(p.x / 5200.0 + 2.0 * sin(p.y / 7100.0)) + 0.05 * sin(p.x / 1300.0 - p.y / 1700.0);
  return smoothstep(0.38, 0.2, lat);
}`;
const glsl = (hex) => { const c = new Color(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };
/** The look of the evergreen south (the summer palette), as GLSL constants. */
export const EVERGREEN = Object.fromEntries(['grassA', 'grassB', 'sand', 'rock', 'leafA', 'leafB', 'pine', 'trunk', 'waterDeep', 'waterShallow'].map((k) => [k, glsl(PALETTES[1][k])]));
export const EVERGREEN_SNOWLINE = PALETTES[1].snowLine;

const COLOR_KEYS = ['zenith', 'horizon', 'sun', 'hemiSky', 'hemiGround', 'grassA', 'grassB', 'sand', 'rock', 'snow',
  'leafA', 'leafB', 'pine', 'trunk', 'waterDeep', 'waterShallow', 'weatherA', 'weatherB', 'cloud'];
const NUM_KEYS = ['sunIntensity', 'hemiIntensity', 'snowLine', 'snowCover', 'ice', 'waves', 'fog', 'sunElev', 'sunAz', 'windSpeed', 'windAz', 'thermals'];

const linear = PALETTES.map((p) => {
  const o = {};
  for (const k of COLOR_KEYS) o[k] = new Color(p[k]);
  return o;
});

const uname = (k) => 'u' + k[0].toUpperCase() + k.slice(1);

export class Seasons {
  constructor() {
    /** Shared uniform objects. Materials reference these directly. */
    this.uniforms = { uTime: { value: 0 }, uSunDir: { value: new Vector3(0, 1, 0) } };
    for (const k of COLOR_KEYS) this.uniforms[uname(k)] = { value: new Color() };
    for (const k of NUM_KEYS) this.uniforms[uname(k)] = { value: 0 };
    this.time = 0;
    this.index = 0;
    this.blend = 0;
    this.listeners = [];
    this.apply(0, 0, 0);
  }

  get current() { return PALETTES[this.index]; }
  get next() { return PALETTES[(this.index + 1) % 4]; }
  get progress() { return (this.time % SEASONS.length) / SEASONS.length; }
  /** Weather crossfade: [typeA, typeB, mix]. */
  get weatherMix() { return [this.current.weather, this.next.weather, this.blend]; }

  onChange(fn) { this.listeners.push(fn); }

  /** Jump to the start of the next season (debug key). */
  skip() { this.time = (Math.floor(this.time / SEASONS.length) + 1) * SEASONS.length - SEASONS.blend * 0.999; }

  update(dt) {
    this.time += dt;
    this.uniforms.uTime.value += dt;
    const idx = Math.floor(this.time / SEASONS.length) % 4;
    const local = this.time % SEASONS.length;
    // blend into the next palette during the last `blend` seconds of a season
    const b = Math.max(0, (local - (SEASONS.length - SEASONS.blend)) / SEASONS.blend);
    const s = b * b * (3 - 2 * b);
    if (idx !== this.index) {
      this.index = idx;
      for (const fn of this.listeners) fn(PALETTES[idx]);
    }
    this.blend = s;
    this.apply(idx, (idx + 1) % 4, s);
  }

  apply(a, b, t) {
    const u = this.uniforms, pa = PALETTES[a], pb = PALETTES[b];
    for (const k of COLOR_KEYS) u[uname(k)].value.copy(linear[a][k]).lerp(linear[b][k], t);
    for (const k of NUM_KEYS) u[uname(k)].value = pa[k] + (pb[k] - pa[k]) * t;
    const el = u.uSunElev.value, az = u.uSunAz.value;
    u.uSunDir.value.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
  }
}

/** GLSL shared by sky and water so reflections match the sky exactly. */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSun;
uniform vec3 uSunDir;
vec3 skyColor(vec3 d) {
  float h = d.y;
  vec3 c = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.55));
  c = mix(c, uHorizon * 0.82, smoothstep(0.0, -0.25, h));
  float s = max(dot(d, uSunDir), 0.0);
  c += uSun * (pow(s, 6.0) * 0.22 + pow(s, 48.0) * 0.55);
  return c;
}
`;
