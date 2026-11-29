import {
  WebGLRenderTarget, HalfFloatType, UnsignedByteType, UnsignedIntType, FloatType, DepthTexture, LinearFilter, NearestFilter,
  ShaderMaterial, Mesh, BufferGeometry, BufferAttribute, OrthographicCamera, Scene, Vector2, AlwaysDepth,
} from 'three';

const FULLSCREEN_VS = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function fsTriangle() {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
  return g;
}

/**
 *  pass 1  opaque world  ──► rtScene (HDR colour + depth texture)
 *  pass 2  copy colour+depth ──► rtHdr, then water / particles / weather (layer 1)
 *          water reads rtScene colour (refraction) + depth (thickness, foam)
 *          particles read depth (soft edges)
 *  pass 3  bloom: bright-pass ½ → blur ½ → blur ¼
 *  pass 4  composite: ACES tone-map, grade, vignette → LDR, then FXAA → screen
 */
export class Pipeline {
  constructor(renderer) {
    this.renderer = renderer;
    this.resolution = new Vector2(1, 1);
    this.scale = 1;
    this.maxScale = 1;   // quality preset caps dynamic resolution
    const hdr = { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter };
    this.rtScene = new WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: true });
    // Reversed-Z only pays off in a float depth buffer: then a wave 60 km out still sorts correctly against the seabed under it.
    this.preciseDepth = renderer.capabilities.reversedDepthBuffer === true;
    const depthTex = () => {
      const d = new DepthTexture(1, 1, this.preciseDepth ? FloatType : UnsignedIntType);
      d.minFilter = d.magFilter = NearestFilter;
      return d;
    };
    this.rtScene.depthTexture = depthTex();
    this.rtHdr = new WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: true });
    this.rtHdr.depthTexture = depthTex();
    this.rtBright = new WebGLRenderTarget(1, 1, hdr);
    this.rtA = new WebGLRenderTarget(1, 1, hdr);
    this.rtB = new WebGLRenderTarget(1, 1, hdr);
    this.rtC = new WebGLRenderTarget(1, 1, hdr);
    this.rtD = new WebGLRenderTarget(1, 1, hdr);
    this.rtLdr = new WebGLRenderTarget(1, 1, { type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter });

    this.quadScene = new Scene();
    this.quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new Mesh(fsTriangle());
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);

    this.copyMat = new ShaderMaterial({
      uniforms: { tColor: { value: null }, tDepth: { value: null } },
      vertexShader: FULLSCREEN_VS,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor, tDepth;
        varying vec2 vUv;
        void main() { gl_FragColor = texture2D(tColor, vUv); gl_FragDepth = texture2D(tDepth, vUv).x; }`,
      depthTest: true, depthWrite: true, depthFunc: AlwaysDepth,
    });
    this.brightMat = new ShaderMaterial({
      uniforms: { tInput: { value: null }, uThreshold: { value: 1.6 } },
      vertexShader: FULLSCREEN_VS,
      fragmentShader: /* glsl */ `
        uniform sampler2D tInput; uniform float uThreshold; varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tInput, vUv).rgb;
          float l = max(c.r, max(c.g, c.b));
          gl_FragColor = vec4(c * smoothstep(uThreshold, uThreshold * 2.5, l) , 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.blurMat = new ShaderMaterial({
      uniforms: { tInput: { value: null }, uDir: { value: new Vector2() } },
      vertexShader: FULLSCREEN_VS,
      fragmentShader: /* glsl */ `
        uniform sampler2D tInput; uniform vec2 uDir; varying vec2 vUv;
        void main() {   // 9-tap Gaussian folded into 5 bilinear fetches
          vec3 c = texture2D(tInput, vUv).rgb * 0.2270270270;
          c += texture2D(tInput, vUv + uDir * 1.3846153846).rgb * 0.3162162162;
          c += texture2D(tInput, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
          c += texture2D(tInput, vUv + uDir * 3.2307692308).rgb * 0.0702702703;
          c += texture2D(tInput, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
          gl_FragColor = vec4(c, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.compositeMat = new ShaderMaterial({
      uniforms: {
        tInput: { value: null }, tBloomA: { value: null }, tBloomB: { value: null },
        uExposure: { value: 0.95 }, uBloom: { value: 0.55 }, uVignette: { value: 0.32 }, uDamage: { value: 0 },
      },
      vertexShader: FULLSCREEN_VS,
      fragmentShader: /* glsl */ `
        uniform sampler2D tInput, tBloomA, tBloomB;
        uniform float uExposure, uBloom, uVignette, uDamage;
        varying vec2 vUv;
        vec3 aces(vec3 x) {    // Narkowicz ACES fit
          return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
        }
        void main() {
          vec3 c = texture2D(tInput, vUv).rgb;
          c += (texture2D(tBloomA, vUv).rgb * 0.6 + texture2D(tBloomB, vUv).rgb * 0.9) * uBloom;
          c = aces(c * uExposure);
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, 1.08);                                        // gentle saturation
          vec2 q = vUv - 0.5;
          c *= 1.0 - uVignette * dot(q, q) * 1.6;
          c = mix(c, vec3(l * 1.1, l * 0.35, l * 0.3), uDamage * 0.35 * smoothstep(0.1, 0.5, length(q)));
          c = pow(c, vec3(1.0 / 2.2));                                      // linear -> display
          gl_FragColor = vec4(c, l);                                        // luma in alpha for FXAA
        }`,
      depthTest: false, depthWrite: false,
    });
    this.fxaaMat = new ShaderMaterial({
      uniforms: { tInput: { value: null }, uTexel: { value: new Vector2() } },
      vertexShader: FULLSCREEN_VS,
      fragmentShader: /* glsl */ `
        uniform sampler2D tInput; uniform vec2 uTexel; varying vec2 vUv;
        // Compact FXAA (luma-based edge detection + directional blur)
        void main() {
          float lNW = texture2D(tInput, vUv + vec2(-1.0, -1.0) * uTexel).a;
          float lNE = texture2D(tInput, vUv + vec2( 1.0, -1.0) * uTexel).a;
          float lSW = texture2D(tInput, vUv + vec2(-1.0,  1.0) * uTexel).a;
          float lSE = texture2D(tInput, vUv + vec2( 1.0,  1.0) * uTexel).a;
          vec4 cM = texture2D(tInput, vUv);
          float lM = cM.a;
          float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
          float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
          vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
          float reduce = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
          float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + reduce);
          dir = clamp(dir * rcp, -8.0, 8.0) * uTexel;
          vec3 a = 0.5 * (texture2D(tInput, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tInput, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
          vec3 b = a * 0.5 + 0.25 * (texture2D(tInput, vUv - dir * 0.5).rgb + texture2D(tInput, vUv + dir * 0.5).rgb);
          float lB = dot(b, vec3(0.299, 0.587, 0.114));
          gl_FragColor = vec4((lB < lMin || lB > lMax) ? a : b, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
  }

  get depthTexture() { return this.rtScene.depthTexture; }
  get sceneTexture() { return this.rtScene.texture; }

  setSize(w, h, pixelRatio) {
    this.cssW = w; this.cssH = h; this.pixelRatio = pixelRatio;
    const W = Math.max(1, Math.round(w * pixelRatio * this.scale));
    const H = Math.max(1, Math.round(h * pixelRatio * this.scale));
    this.resolution.set(W, H);
    this.rtScene.setSize(W, H);
    this.rtHdr.setSize(W, H);
    this.rtLdr.setSize(W, H);
    this.rtBright.setSize(W >> 1, H >> 1);
    this.rtA.setSize(W >> 1, H >> 1);
    this.rtB.setSize(W >> 1, H >> 1);
    this.rtC.setSize(W >> 2, H >> 2);
    this.rtD.setSize(W >> 2, H >> 2);
    this.fxaaMat.uniforms.uTexel.value.set(1 / W, 1 / H);
  }

  /** Dynamic resolution: trade pixels for frame-rate when the GPU struggles. */
  adapt(frameMs) {
    this.ema = this.ema == null ? frameMs : this.ema * 0.95 + frameMs * 0.05;
    this.cool = (this.cool ?? 0) - 1;
    if (this.cool > 0) return;
    let s = this.scale;
    if (this.ema > 21 && s > 0.55) s -= 0.1;
    else if (this.ema < 14.5 && s < this.maxScale) s += 0.05;
    s = Math.min(s, this.maxScale);
    if (s !== this.scale) {
      this.scale = Math.round(s * 100) / 100;
      this.setSize(this.cssW, this.cssH, this.pixelRatio);
      this.cool = 90;
    }
  }

  pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  render(scene, camera) {
    const r = this.renderer;
    r.shadowMap.needsUpdate = true;

    camera.layers.set(0);
    r.setRenderTarget(this.rtScene);
    r.clear();
    r.render(scene, camera);

    r.setRenderTarget(this.rtHdr);
    r.clear();
    this.copyMat.uniforms.tColor.value = this.rtScene.texture;
    this.copyMat.uniforms.tDepth.value = this.rtScene.depthTexture;
    this.pass(this.copyMat, this.rtHdr);
    camera.layers.set(1);
    r.autoClear = false;
    r.setRenderTarget(this.rtHdr);
    r.render(scene, camera);
    r.autoClear = true;
    camera.layers.set(0);

    this.brightMat.uniforms.tInput.value = this.rtHdr.texture;
    this.pass(this.brightMat, this.rtBright);
    const b = this.blurMat.uniforms;
    b.tInput.value = this.rtBright.texture; b.uDir.value.set(1 / this.rtA.width, 0); this.pass(this.blurMat, this.rtA);
    b.tInput.value = this.rtA.texture; b.uDir.value.set(0, 1 / this.rtA.height); this.pass(this.blurMat, this.rtB);
    b.tInput.value = this.rtB.texture; b.uDir.value.set(2 / this.rtC.width, 0); this.pass(this.blurMat, this.rtC);
    b.tInput.value = this.rtC.texture; b.uDir.value.set(0, 2 / this.rtC.height); this.pass(this.blurMat, this.rtD);

    const c = this.compositeMat.uniforms;
    c.tInput.value = this.rtHdr.texture; c.tBloomA.value = this.rtB.texture; c.tBloomB.value = this.rtD.texture;
    this.pass(this.compositeMat, this.rtLdr);
    this.fxaaMat.uniforms.tInput.value = this.rtLdr.texture;
    this.pass(this.fxaaMat, null);
  }
}
