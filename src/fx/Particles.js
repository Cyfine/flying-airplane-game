import {
  InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, BufferAttribute,
  Mesh, ShaderMaterial, AdditiveBlending, NormalBlending, Vector2, Color, DynamicDrawUsage,
} from 'three';

const STRIDE = 22; // pos3 vel3 time2 size2 col0 4 col1 4 phys4 (drag, gravity, spin, seed)

/**
 * Stateless GPU particles: the CPU writes a particle ONCE at birth into a ring buffer;
 * the vertex shader integrates drag + gravity in closed form. No per-frame CPU loop,
 * no per-frame upload except the newly written span.
 */
export class ParticleSystem {
  constructor({ max = 12000, additive = false, softness = 2.5 } = {}) {
    this.max = max;
    this.data = new Float32Array(max * STRIDE);
    for (let i = 0; i < max; i++) this.data[i * STRIDE + 6] = -1e9;  // birth far in the past
    this.buffer = new InstancedInterleavedBuffer(this.data, STRIDE, 1);
    this.buffer.setUsage(DynamicDrawUsage);
    const geo = new InstancedBufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (name, size, offset) => geo.setAttribute(name, new InterleavedBufferAttribute(this.buffer, size, offset));
    attr('aPos', 3, 0); attr('aVel', 3, 3); attr('aTime', 2, 6); attr('aSize', 2, 8);
    attr('aCol0', 4, 10); attr('aCol1', 4, 14); attr('aPhys', 4, 18);
    geo.instanceCount = max;

    this.uniforms = {
      uTime: { value: 0 }, tDepth: { value: null }, uResolution: { value: new Vector2(1, 1) },
      uNear: { value: 1 }, uFar: { value: 10000 }, uSoft: { value: softness },
      uFogColor: { value: new Color() }, uFogDensity: { value: 0 },
    };
    this.material = new ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true, depthWrite: false,
      blending: additive ? AdditiveBlending : NormalBlending,
      defines: additive ? { ADDITIVE: 1 } : {},
      vertexShader: /* glsl */ `
        attribute vec3 aPos, aVel;
        attribute vec2 aTime, aSize;
        attribute vec4 aCol0, aCol1, aPhys;
        uniform float uTime;
        varying vec4 vColor;
        varying vec2 vUv;
        varying float vViewZ, vSeed, vT;
        void main() {
          float age = uTime - aTime.x;
          if (age < 0.0 || age > aTime.y) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float t = age / aTime.y;
          float drag = aPhys.x;
          vec3 g = vec3(0.0, -9.81 * aPhys.y, 0.0);
          vec3 p;
          if (drag > 0.001) {
            float k = (1.0 - exp(-drag * age)) / drag;     // exact solution of dv/dt = g - drag v
            p = aPos + aVel * k + g * (age - k) / drag;
          } else {
            p = aPos + aVel * age + 0.5 * g * age * age;
          }
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float size = mix(aSize.x, aSize.y, sqrt(t));
          float a = aPhys.z * age + aPhys.w * 6.2831;
          vec2 c = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy;
          mv.xy += c * size;
          vColor = mix(aCol0, aCol1, t);
          vColor.a *= smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.6, 1.0, t));
          vUv = position.xy + 0.5;
          vViewZ = -mv.z;
          vSeed = aPhys.w;
          vT = t;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        #include <packing>
        uniform sampler2D tDepth;
        uniform vec2 uResolution;
        uniform float uNear, uFar, uSoft, uFogDensity;
        uniform vec3 uFogColor;
        varying vec4 vColor;
        varying vec2 vUv;
        varying float vViewZ, vSeed, vT;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          vec2 q = vUv * 2.0 - 1.0;
          float d = length(q);
          // billowy edge: radius modulated by value noise -> smoke/fire look without textures
          float n = vnoise(q * 2.5 + vSeed * 40.0 + vT * 1.5) * 0.5 + vnoise(q * 5.0 - vSeed * 13.0) * 0.25;
          float shape = smoothstep(1.0, 0.35, d + (n - 0.35) * 0.6);
          if (shape < 0.01) discard;
          float scene = -perspectiveDepthToViewZ(texture2D(tDepth, gl_FragCoord.xy / uResolution).x, uNear, uFar);
          float soft = clamp((scene - vViewZ) / uSoft, 0.0, 1.0);
          float fogF = 1.0 - exp(-uFogDensity * vViewZ);      // uFogDensity: haze extinction at the camera's height
          float a = vColor.a * shape * soft;
          #ifdef ADDITIVE
            gl_FragColor = vec4(vColor.rgb * (1.0 - fogF), a);
          #else
            gl_FragColor = vec4(mix(vColor.rgb * (0.8 + 0.4 * n), uFogColor, fogF), a);
          #endif
        }`,
    });
    this.mesh = new Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 7 : 6;
    this.head = 0;
    this.dirtyFrom = -1;
    this.dirtyTo = -1;
    this.wrapped = false;
    this.time = 0;
  }

  /**
   * @param p position (Vector3), v velocity (Vector3)
   * @param o {life, size:[a,b], c0:[r,g,b,a], c1:[r,g,b,a], drag, gravity, spin}
   */
  emit(p, v, o) {
    const i = this.head;
    const k = i * STRIDE, d = this.data;
    d[k] = p.x; d[k + 1] = p.y; d[k + 2] = p.z;
    d[k + 3] = v.x; d[k + 4] = v.y; d[k + 5] = v.z;
    d[k + 6] = this.time; d[k + 7] = o.life;
    d[k + 8] = o.size[0]; d[k + 9] = o.size[1];
    d[k + 10] = o.c0[0]; d[k + 11] = o.c0[1]; d[k + 12] = o.c0[2]; d[k + 13] = o.c0[3];
    d[k + 14] = o.c1[0]; d[k + 15] = o.c1[1]; d[k + 16] = o.c1[2]; d[k + 17] = o.c1[3];
    d[k + 18] = o.drag ?? 0; d[k + 19] = o.gravity ?? 0; d[k + 20] = o.spin ?? 0; d[k + 21] = Math.random();
    if (this.dirtyFrom < 0) this.dirtyFrom = i;
    this.dirtyTo = i;
    this.head = (i + 1) % this.max;
    if (this.head === 0) this.wrapped = true;
  }

  update(time, pipeline, fog) {
    this.time = time;
    this.uniforms.uTime.value = time;
    if (this.dirtyFrom >= 0) {
      const b = this.buffer;
      b.clearUpdateRanges();
      if (this.wrapped || this.dirtyTo < this.dirtyFrom) b.addUpdateRange(0, this.max * STRIDE);
      else b.addUpdateRange(this.dirtyFrom * STRIDE, (this.dirtyTo - this.dirtyFrom + 1) * STRIDE);
      b.needsUpdate = true;
      this.dirtyFrom = this.dirtyTo = -1;
      this.wrapped = false;
    }
    if (pipeline) {
      this.uniforms.tDepth.value = pipeline.depthTexture;
      this.uniforms.uResolution.value.copy(pipeline.resolution);
    }
    if (fog) { this.uniforms.uFogColor.value.copy(fog.color); this.uniforms.uFogDensity.value = fog.local ?? fog.density; }
  }

  setCamera(camera) {
    this.uniforms.uNear.value = camera.near;
    this.uniforms.uFar.value = camera.far;
  }
}
