import { Vector3, PointLight, Mesh, RingGeometry, MeshBasicMaterial, AdditiveBlending, DoubleSide } from 'three';
import { ParticleSystem } from './Particles.js';

const _v = new Vector3(), _p = new Vector3();
const rnd = (a, b) => a + Math.random() * (b - a);
function randomDir(out, upBias = 0) {
  const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
  return out.set(s * Math.cos(th), u + upBias, s * Math.sin(th)).normalize();
}

/** Effect recipes built on two particle systems (additive fire/sparks, alpha smoke/water/dust). */
export class Effects {
  constructor(scene) {
    this.add = new ParticleSystem({ max: 14000, additive: true, softness: 1.5 });
    this.alpha = new ParticleSystem({ max: 20000, additive: false, softness: 3 });
    this.systems = [this.add, this.alpha];
    this.flash = new PointLight(0xffaa55, 0, 260, 1.6);
    scene.add(this.flash);
    this.flashLife = 0;
    this.shockwaves = [];
    this.scene = scene;
    this.time = 0;
  }

  get liveEstimate() { return this.systems.reduce((n, s) => n + Math.min(s.max, s.head), 0); }

  explosion(pos, vel, scale = 1, overWater = false) {
    const n = Math.round(160 * scale);
    for (let i = 0; i < n; i++) {   // fireball core
      randomDir(_v, 0.3).multiplyScalar(rnd(4, 22) * scale).addScaledVector(vel, 0.3);
      this.add.emit(pos, _v, {
        life: rnd(0.6, 1.6), size: [rnd(2, 4) * scale, rnd(6, 11) * scale],
        c0: [5, 2.6, 0.9, 0.9], c1: [1.4, 0.3, 0.05, 0], drag: 2.2, gravity: -0.15, spin: rnd(-2, 2),
      });
    }
    for (let i = 0; i < n * 0.8; i++) {   // sparks / embers
      randomDir(_v, 0.5).multiplyScalar(rnd(15, 55) * scale).addScaledVector(vel, 0.4);
      this.add.emit(pos, _v, {
        life: rnd(0.8, 2.6), size: [0.35, 0.1], c0: [12, 7, 2.5, 1], c1: [4, 1, 0.2, 0], drag: 0.8, gravity: 1, spin: 0,
      });
    }
    for (let i = 0; i < n; i++) {   // rolling smoke column
      randomDir(_v, 0.8).multiplyScalar(rnd(2, 12) * scale).addScaledVector(vel, 0.15);
      _p.copy(pos).addScaledVector(randomDir(_v.clone(), 0), rnd(0, 4) * scale);
      this.alpha.emit(_p, _v, {
        life: rnd(4, 9), size: [rnd(4, 7) * scale, rnd(16, 30) * scale],
        c0: [0.12, 0.1, 0.09, 0.85], c1: [0.42, 0.4, 0.4, 0], drag: 0.9, gravity: -0.12, spin: rnd(-0.4, 0.4),
      });
    }
    if (overWater) this.splash(pos, 50 * scale);
    this.flash.position.copy(pos);
    this.flash.intensity = 5e4 * scale;
    this.flashLife = 0.9;
    this.shockwave(pos, 70 * scale);
  }

  shockwave(pos, radius) {
    const m = new Mesh(new RingGeometry(0.85, 1, 48), new MeshBasicMaterial({
      color: 0xffe2c0, transparent: true, opacity: 0.6, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
    }));
    m.position.copy(pos);
    m.rotation.x = -Math.PI / 2;
    m.layers.set(1);
    this.scene.add(m);
    this.shockwaves.push({ mesh: m, age: 0, life: 0.7, radius });
  }

  /** Trailing fire + smoke from burning wreckage. */
  burn(pos, vel, intensity = 1) {
    _v.copy(vel).multiplyScalar(0.3).add(randomDir(_p, 0.6).multiplyScalar(2));
    if (Math.random() < 0.7 * intensity) {
      this.add.emit(pos, _v, { life: rnd(0.3, 0.7), size: [1.4 * intensity, 3 * intensity], c0: [7, 3.2, 0.8, 1], c1: [1.5, 0.3, 0.05, 0], drag: 2, gravity: -0.6, spin: 1 });
    }
    _v.set(rnd(-1, 1), rnd(2, 5), rnd(-1, 1)).addScaledVector(vel, 0.2);
    this.alpha.emit(pos, _v, { life: rnd(3, 6), size: [2 * intensity, 10 * intensity], c0: [0.1, 0.09, 0.08, 0.7], c1: [0.45, 0.45, 0.46, 0], drag: 0.6, gravity: -0.08, spin: rnd(-0.5, 0.5) });
  }

  /** Damaged engine: thin grey smoke, darker with damage. */
  engineSmoke(pos, vel, damage) {
    _v.copy(vel).multiplyScalar(0.1).add(randomDir(_p, 0.2).multiplyScalar(1));
    const g = 0.5 - damage * 0.4;
    this.alpha.emit(pos, _v, { life: rnd(1.2, 2.2), size: [0.5, 2.2 + 2.5 * damage], c0: [g, g, g, 0.3 * damage + 0.1], c1: [0.6, 0.6, 0.62, 0], drag: 1.5, gravity: -0.05, spin: rnd(-1, 1) });
  }

  splash(pos, strength) {
    const n = Math.min(260, Math.round(strength * 4));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = rnd(0.2, 1);
      _v.set(Math.cos(a) * r * strength * 0.25, rnd(0.4, 1) * strength * 0.5, Math.sin(a) * r * strength * 0.25);
      _p.set(pos.x, Math.max(pos.y, 0) + 0.2, pos.z);
      this.alpha.emit(_p, _v, { life: rnd(1, 2.4), size: [rnd(0.6, 1.4), rnd(2, 4.5)], c0: [0.92, 0.96, 1, 0.9], c1: [0.85, 0.9, 0.95, 0], drag: 0.6, gravity: 1, spin: rnd(-1, 1) });
    }
    for (let i = 0; i < n / 3; i++) {   // mist
      _v.set(rnd(-1, 1) * strength * 0.12, rnd(0.2, 0.6) * strength * 0.2, rnd(-1, 1) * strength * 0.12);
      this.alpha.emit(_p.set(pos.x, Math.max(pos.y, 0) + 0.5, pos.z), _v, { life: rnd(2, 4), size: [3, 12], c0: [0.9, 0.93, 0.96, 0.35], c1: [0.9, 0.93, 0.96, 0], drag: 1.2, gravity: 0.02, spin: 0 });
    }
  }

  /** The crown thrown up around a cavity of radius R opening in the water: a ring of drops leaning outward, their speed set by √(gR). */
  splashCrown(pos, R) {
    const n = Math.round(Math.min(420, 50 + 60 * R)), c = Math.sqrt(9.81 * R), big = Math.min(2.2, 0.6 + R * 0.2);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, up = rnd(1.2, 2.6) * c, out = rnd(0.35, 0.9) * c;
      _p.set(pos.x + Math.cos(a) * R * 0.7, pos.y + 0.2, pos.z + Math.sin(a) * R * 0.7);
      _v.set(Math.cos(a) * out, up, Math.sin(a) * out);
      this.alpha.emit(_p, _v, { life: rnd(0.9, 1.5) * 2 * up / 9.81, size: [rnd(0.5, 1.1) * big, rnd(1.6, 3.4) * big], c0: [0.92, 0.96, 1, 0.9], c1: [0.86, 0.91, 0.96, 0], drag: 0.25, gravity: 1, spin: rnd(-1, 1) });
    }
    for (let i = 0; i < n / 4; i++) {   // mist
      _v.set(rnd(-1, 1) * c * 0.5, rnd(0.3, 1) * c * 0.5, rnd(-1, 1) * c * 0.5);
      this.alpha.emit(_p.set(pos.x, pos.y + 0.5, pos.z), _v, { life: rnd(2.5, 5), size: [3 * big, 13 * big], c0: [0.9, 0.93, 0.96, 0.32], c1: [0.9, 0.93, 0.96, 0], drag: 1.1, gravity: 0.02, spin: 0 });
    }
  }

  /** …and the column that shoots up from the middle when the cavity closes (a Worthington jet). */
  splashJet(pos, R) {
    const n = Math.round(Math.min(260, 30 + 40 * R)), c = Math.sqrt(9.81 * R), big = Math.min(2.2, 0.6 + R * 0.2);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.25 * R, up = rnd(1.5, 4.2) * c;
      _p.set(pos.x + Math.cos(a) * r, pos.y + 0.2, pos.z + Math.sin(a) * r);
      _v.set(Math.cos(a) * rnd(0, 0.18) * c, up, Math.sin(a) * rnd(0, 0.18) * c);
      this.alpha.emit(_p, _v, { life: rnd(0.8, 1.2) * 2 * up / 9.81, size: [rnd(0.6, 1.2) * big, rnd(1.5, 3) * big], c0: [0.94, 0.97, 1, 0.92], c1: [0.88, 0.92, 0.97, 0], drag: 0.15, gravity: 1, spin: rnd(-1, 1) });
    }
  }

  /** Low-level spray: the plane's wake when skimming water. */
  spray(pos, vel, strength) {
    for (let i = 0; i < 3; i++) {
      _v.set(rnd(-3, 3), rnd(2, 6) * strength, rnd(-3, 3)).addScaledVector(vel, 0.35);
      this.alpha.emit(pos, _v, { life: rnd(0.6, 1.4), size: [0.5, 3 * strength], c0: [0.95, 0.97, 1, 0.55], c1: [0.95, 0.97, 1, 0], drag: 1.4, gravity: 0.6, spin: 1 });
    }
  }

  dust(pos, vel, strength, color = [0.62, 0.55, 0.45]) {
    for (let i = 0; i < 2; i++) {
      _v.set(rnd(-2, 2), rnd(0.5, 3), rnd(-2, 2)).addScaledVector(vel, 0.25);
      this.alpha.emit(pos, _v, { life: rnd(1.2, 3), size: [1, 6 * strength], c0: [...color, 0.5], c1: [...color, 0], drag: 1.6, gravity: -0.02, spin: 0.5 });
    }
  }

  /** Afterburner: shock-diamond-ish blue core fading to orange, blown back at exhaust speed. */
  afterburner(pos, back, vel, strength) {
    for (let i = 0; i < 3; i++) {
      _v.copy(back).multiplyScalar(rnd(60, 110)).add(vel).add(randomDir(_p, 0).multiplyScalar(3));
      this.add.emit(pos, _v, { life: rnd(0.08, 0.16), size: [1.1 * strength, 0.3], c0: [2.5, 3.2, 8, 1], c1: [6, 2.2, 0.5, 0], drag: 4, gravity: 0, spin: 0 });
    }
  }

  /** Airshow smoke generator. */
  smokeTrail(pos, vel, color = [0.95, 0.95, 0.97]) {
    _v.copy(vel).multiplyScalar(0.05).add(randomDir(_p, 0).multiplyScalar(0.6));
    this.alpha.emit(pos, _v, { life: rnd(6, 9), size: [0.8, rnd(6, 9)], c0: [...color, 0.75], c1: [...color, 0], drag: 1.2, gravity: -0.01, spin: rnd(-0.3, 0.3) });
  }

  /** Wingtip vapour under high G. */
  contrail(pos, vel, strength) {
    _v.copy(vel).multiplyScalar(0.92);
    this.alpha.emit(pos, _v, { life: 0.9, size: [0.25, 1.1], c0: [1, 1, 1, 0.5 * strength], c1: [1, 1, 1, 0], drag: 3, gravity: 0, spin: 0 });
  }

  sparkle(pos, color = [6, 4, 1.2]) {
    for (let i = 0; i < 60; i++) {
      randomDir(_v, 0).multiplyScalar(rnd(6, 20));
      this.add.emit(pos, _v, { life: rnd(0.5, 1.2), size: [0.8, 0.1], c0: [...color, 1], c1: [color[0] * 0.3, color[1] * 0.3, color[2] * 0.3, 0], drag: 2.5, gravity: 0.2, spin: 2 });
    }
  }

  /** Leaves / needles bursting from a snapped tree. */
  foliageBurst(pos, vel, color) {
    for (let i = 0; i < 70; i++) {
      randomDir(_v, 0.2).multiplyScalar(rnd(2, 9)).addScaledVector(vel, 0.25);
      _p.copy(pos).add(randomDir(new Vector3(), 0).multiplyScalar(rnd(0, 3)));
      this.alpha.emit(_p, _v, { life: rnd(1.5, 3.5), size: [0.4, 0.3], c0: [color.r, color.g, color.b, 1], c1: [color.r * 0.8, color.g * 0.8, color.b * 0.8, 0], drag: 1.8, gravity: 0.35, spin: rnd(-6, 6) });
    }
  }

  update(dt, time, pipeline, fog, camera) {
    this.time = time;
    for (const s of this.systems) { s.update(time, pipeline, fog); s.setCamera(camera); }
    if (this.flashLife > 0) {
      this.flashLife -= dt;
      this.flash.intensity *= Math.exp(-dt * 6);
      if (this.flashLife <= 0) this.flash.intensity = 0;
    }
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.age += dt;
      const t = s.age / s.life;
      s.mesh.scale.setScalar(2 + t * s.radius);
      s.mesh.material.opacity = 0.6 * (1 - t) * (1 - t);
      if (t >= 1) { this.scene.remove(s.mesh); s.mesh.geometry.dispose(); s.mesh.material.dispose(); this.shockwaves.splice(i, 1); }
    }
  }
}
