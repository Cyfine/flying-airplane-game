import { ShaderChunk } from 'three';

/**
 * Haze that thins with height. Density ρ(y) = ρ0·exp(−y/H); the optical depth of the straight
 * ray from the camera to a fragment has a closed form, so valleys sink into the haze while the
 * peaks above them stay sharp, and climbing really does clear the view.
 *
 * It replaces three's FogExp2 maths for every built-in material (the scene still carries a
 * FogExp2: its `density` is now ρ0, the extinction per metre at sea level). Shaders written by
 * hand use HAZE_GLSL; hazeLocal() is the CPU mirror for things that only need "how thick here".
 */
export const HAZE_H = 1500;

export const HAZE_GLSL = /* glsl */ `
float hazeFactor(float density, float dist, float yFrag, float yCam) {
  float yc = max(yCam, -200.0), yf = max(yFrag, -200.0);
  float k = (yf - yc) / ${HAZE_H.toFixed(1)};
  float ec = exp(-yc / ${HAZE_H.toFixed(1)});
  float mean = abs(k) < 0.002 ? ec * (1.0 - 0.5 * k) : (ec - exp(-yf / ${HAZE_H.toFixed(1)})) / k;   // mean density along the ray / ρ0
  float tau = density * dist * mean;
  return 1.0 - exp(-tau * tau / (tau + 0.3));        // a thin veil is all but invisible: what is near stays crisp, what is far still fades
}`;

/** Extinction per metre at height y for sea-level density ρ0. */
export const hazeLocal = (density, y) => density * Math.exp(-Math.max(y, -200) / HAZE_H);

let installed = false;
export function installHaze() {
  if (installed) return;
  installed = true;
  ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying float vFogY;
#endif`;
  ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = length(mvPosition.xyz);
  vFogY = dot(viewMatrix[1].xyz, mvPosition.xyz) + cameraPosition.y;     // world height of this vertex
#endif`;
  ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogDensity;
  varying float vFogDepth;
  varying float vFogY;
  ${HAZE_GLSL}
#endif`;
  ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, hazeFactor(fogDensity, vFogDepth, vFogY, cameraPosition.y));
#endif`;
}
