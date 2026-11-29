import { Mesh, SphereGeometry, ShaderMaterial, BackSide } from 'three';
import { SKY_GLSL } from './Seasons.js';

/** Gradient sky dome with an HDR sun disc (values > 1 feed the bloom pass). */
export class Sky {
  constructor(seasonUniforms) {
    const material = new ShaderMaterial({
      uniforms: {
        uZenith: seasonUniforms.uZenith, uHorizon: seasonUniforms.uHorizon,
        uSun: seasonUniforms.uSun, uSunDir: seasonUniforms.uSunDir,
        uAlt: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * p;
          // pin to the far plane
          #ifdef USE_REVERSED_DEPTH_BUFFER
            gl_Position.z = gl_Position.w * 1e-7;
          #else
            gl_Position.z = gl_Position.w * 0.99999;
          #endif
        }`,
      fragmentShader: /* glsl */ `
        ${SKY_GLSL}
        varying vec3 vDir;
        uniform float uAlt;   // 0 near the ground → 1 in the stratosphere
        void main() {
          vec3 d = normalize(vDir);
          vec3 c = skyColor(d);
          // high up: thin air scatters less, the zenith goes indigo; below, a sea of cloud
          c = mix(c, vec3(0.06, 0.13, 0.36), uAlt * smoothstep(0.02, 0.7, d.y));
          c = mix(c, vec3(0.93, 0.95, 0.98) + 0.04 * sin(d.x * 90.0) * sin(d.z * 70.0), uAlt * smoothstep(0.0, -0.06, d.y));
          float s = dot(d, uSunDir);
          c += uSun * smoothstep(0.99955, 0.99985, s) * 30.0;   // sun disc
          gl_FragColor = vec4(c, 1.0);
        }`,
      side: BackSide,
      depthWrite: false,
    });
    this.mesh = new Mesh(new SphereGeometry(9000, 32, 16), material);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
  }

  update(cameraPosition) {
    this.mesh.position.copy(cameraPosition);
    const t = Math.min(1, Math.max(0, (cameraPosition.y - 6000) / 9000));
    this.mesh.material.uniforms.uAlt.value = t * t * (3 - 2 * t);
  }
}
