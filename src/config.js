/**
 * All tunables in one place. Units: meters, kilograms, seconds, radians.
 * Nothing else in the codebase should hard-code a gameplay or world constant.
 */

export const WORLD = Object.freeze({
  seed: 20220616,
  chunkSize: 512,          // m per terrain chunk edge
  segments: 64,            // grid cells per chunk edge -> 8 m facets
  loadRadius: 4,           // chunks kept around the camera (9 x 9)
  unloadRadius: 6,
  waterLevel: 0,
  maxTreesPerChunk: 260,
  fogDensity: 0.00007,     // haze extinction per metre at sea level (it thins with height: world/Haze.js)
});

export const PHYSICS = Object.freeze({
  hz: 120,                 // fixed simulation rate
  substeps: 2,             // aircraft integrates at 240 Hz
  gravity: 9.81,
  rhoAir: 1.225,
  rhoWater: 1000,
});

export const SEASONS = Object.freeze({
  length: 75,              // s per season
  blend: 8,                // s cross-fade between palettes
});

export const GAMEPLAY = Object.freeze({
  startAltitude: 160,      // m above ground at spawn
  startSpeed: 58,          // m/s
  fuelBurnFull: 0.55,      // % per second at full throttle
  fuelBurnIdle: 0.06,
  orbFuel: 22,
  orbScore: 100,
  orbCount: 14,
  orbRadius: 11,
  landingBonus: 500,
});
