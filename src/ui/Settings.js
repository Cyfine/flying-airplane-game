/**
 * Player settings + progress, persisted to localStorage. One source of truth: the menu writes,
 * the game subscribes. Unknown / corrupt storage falls back to defaults field by field.
 */
const KEY = 'flying-airplane.settings.v1';

export const DEFAULTS = Object.freeze({
  quality: 'medium',      // low | medium | high
  fov: 58,                // chase-camera base field of view (deg)
  shake: true,            // camera shake on bumps and crashes
  master: 0.8,
  music: 0.4,
  sfx: 1,
  invertPitch: false,     // false: S / ↓ pulls the nose up (flight-sim convention)
  hud: 'simple',          // simple | pro
  cards: true,            // knowledge cards in instrument mode
  lang: 'en',             // en | zh — interface language (i18n/index.js); English unless the player picks Chinese
  structure: 'fatigue',   // off | real | fatigue — over-G yields/breaks parts, V_NE flutter, fatigue. On by default: breaking it is half the fun
  aeroelastic: true,      // wings bend and twist: divergence, aileron reversal, flutter, ASE
  turbulence: true,       // gusts: a turbulence field every surface samples (world/AirMass.js)
  fcsModel: 'indi',       // oracle | nominal | adaptive | indi — what the flight computer believes
  fcsPreset: 'default',   // flight-control design in use: a preset id, or 'custom'
  fcsCustom: '',          // the player's own design, as a share code (aircraft/fcsDesigns.js)
  discovered: false,      // has opened the instruments at least once (unlocks the X-29)
  landforms: '',          // comma-separated ids of the landforms flown over (the map's checklist)
  rev: 2,                 // which defaults this player has been given (2: damage and aeroelasticity on)
});

export const QUALITY = Object.freeze({
  low: { maxScale: 0.6, shadows: false, shadowMap: 1024, pixelRatio: 1, lod: 2 },      // lod: farthest terrain ring (2 ≈ 30 km, 3 ≈ 80 km)
  medium: { maxScale: 0.85, shadows: true, shadowMap: 1024, pixelRatio: 1.25, lod: 3 },
  high: { maxScale: 1, shadows: true, shadowMap: 2048, pixelRatio: 1.5, lod: 3 },
});

export class Settings {
  constructor() {
    this.values = { ...DEFAULTS };
    this.listeners = [];
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      for (const k of Object.keys(DEFAULTS)) if (typeof raw[k] === typeof DEFAULTS[k]) this.values[k] = raw[k];
      // rev 2 turned structural damage and aeroelasticity on by default: players still on the old
      // defaults move over once (a later explicit "off" is saved with rev 2 and stays off)
      if (!(raw.rev >= 2)) {
        if (this.values.structure === 'off') this.values.structure = DEFAULTS.structure;
        if (this.values.aeroelastic === false) this.values.aeroelastic = DEFAULTS.aeroelastic;
        this.values.rev = DEFAULTS.rev;
        localStorage.setItem(KEY, JSON.stringify(this.values));
      }
    } catch { /* storage blocked or corrupt: defaults */ }
    if (!QUALITY[this.values.quality]) this.values.quality = DEFAULTS.quality;
    if (this.values.lang !== 'zh') this.values.lang = 'en';
  }

  get(k) { return this.values[k]; }

  set(k, v) {
    if (this.values[k] === v) return;
    this.values[k] = v;
    try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch { /* ignore */ }
    for (const fn of this.listeners) fn(k, v, this.values);
  }

  /** fn(key, value, all) — called once now for every key, then on each change. */
  subscribe(fn) {
    this.listeners.push(fn);
    for (const [k, v] of Object.entries(this.values)) fn(k, v, this.values);
  }

  reset() {
    const keep = { discovered: this.values.discovered, landforms: this.values.landforms, rev: DEFAULTS.rev, fcsCustom: this.values.fcsCustom, lang: this.values.lang };
    for (const [k, v] of Object.entries(DEFAULTS)) this.set(k, k in keep ? keep[k] : v);
  }
}
