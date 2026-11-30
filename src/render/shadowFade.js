/**
 * The sun's shadow map covers a square around what the camera is looking at. Left alone, that square
 * has an edge: inside it the trees cast shadows, outside they do not, and from high up or from a
 * camera standing well back the ground shows a hard-edged dark square that travels with the aircraft.
 * So the shadows are faded out toward the rim of the map, on a circle: there is no edge to see,
 * distant shadows simply are not drawn.
 */
import { ShaderChunk } from 'three';

let done = false;
export function installShadowFade() {
  if (done) return;
  done = true;
  const src = ShaderChunk.shadowmap_pars_fragment, ret = 'return mix( 1.0, shadow, shadowIntensity );';
  // every variant of the directional/spot lookup (the cube lookups for point lights take other coordinates and are left alone)
  let out = '', at = 0;
  for (;;) {
    const fn = src.indexOf('float getShadow(', at);
    if (fn < 0) break;
    const r = src.indexOf(ret, fn);
    if (r < 0) break;
    out += src.slice(at, r) + `float rim = length( ( shadowCoord.xy - 0.5 ) * 2.0 );
			return mix( 1.0, shadow, shadowIntensity * ( 1.0 - smoothstep( 0.6, 0.96, rim ) ) );`;
    at = r + ret.length;
  }
  ShaderChunk.shadowmap_pars_fragment = out + src.slice(at);
}
