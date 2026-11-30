import { Vector3, Quaternion, Object3D } from 'three';
import { PHYSICS } from '../config.js';

const _r = new Vector3(), _vp = new Vector3(), _n = new Vector3(), _t = new Vector3(), _a = new Vector3();
const _b = new Vector3(), _c = new Vector3(), _w = new Vector3(), _qi = new Quaternion(), _qd = new Quaternion();

/**
 * A rigid box: 8 corner probes, impulse-based contacts with restitution + Coulomb friction,
 * buoyancy and drag in water. Good enough for wreckage, cheap enough for dozens of bodies.
 */
class Body {
  constructor(o) {
    this.object = o.object;
    this.mass = o.mass;
    this.half = o.half.clone();
    this.pos = o.pos.clone();
    this.quat = o.quat.clone();
    this.vel = o.vel.clone();
    this.angVel = o.angVel.clone();
    const { x, y, z } = this.half, m = this.mass;
    this.invI = new Vector3(3 / (m * (y * y + z * z)), 3 / (m * (x * x + z * z)), 3 / (m * (x * x + y * y)));
    this.corners = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) this.corners.push(new Vector3(sx * x, sy * y, sz * z));
    this.restitution = o.restitution ?? 0.25;
    this.friction = o.friction ?? 0.6;
    this.volume = this.mass / (o.density ?? 450);   // effective displacement (hollow parts float)
    this.burn = o.burn ?? 0;
    this.burnPoint = o.burnPoint ?? new Vector3();
    this.kind = o.kind ?? 'part';
    this.shared = !!o.shared;       // geometry and material belong to someone else
    this.ev = o.ev ?? 0;            // which crash it came from
    this.sleepTimer = 0;
    this.asleep = false;
    this.wet = false;
    this.age = 0;
  }

  /** world-space inverse inertia applied to v (in place) */
  applyInvI(v) {
    _qi.copy(this.quat).invert();
    v.applyQuaternion(_qi);
    v.set(v.x * this.invI.x, v.y * this.invI.y, v.z * this.invI.z);
    return v.applyQuaternion(this.quat);
  }

  applyImpulse(j, r) {
    this.vel.addScaledVector(j, 1 / this.mass);
    this.angVel.add(this.applyInvI(_w.crossVectors(r, j)));
  }
}

export class DebrisSystem {
  constructor(scene, world, effects, water) {
    this.scene = scene;
    this.world = world;
    this.fx = effects;
    this.water = water;
    this.bodies = [];
    this.max = 90;
    /** ImpactSystem, when there is one: pits where pieces land, tracks where they slide, ground-dependent grip and bounce. */
    this.impacts = null;
  }

  get count() { return this.bodies.length; }

  /**
   * @param object Object3D whose local origin will be placed at the box centre
   */
  spawn(o) {
    const holder = new Object3D();
    holder.add(o.object);
    this.scene.add(holder);
    const b = new Body({ ...o, object: holder });
    this.bodies.push(b);
    // room is made at the expense of scenery first (fallen trees, rocks, clods), wreckage last
    const scenery = (x) => x.kind === 'tree' || x.kind === 'rock' || x.kind === 'clod';
    while (this.bodies.length > this.max) {
      this.remove(this.bodies.find((x) => x !== b && scenery(x) && x.asleep) ?? this.bodies.find((x) => x !== b && scenery(x)) ?? this.bodies.find((x) => x.asleep) ?? this.bodies[0]);
    }
    return b;
  }

  remove(b) {
    const i = this.bodies.indexOf(b);
    if (i >= 0) this.bodies.splice(i, 1);
    this.scene.remove(b.object);
    // tree geometry/materials are shared; aircraft parts own theirs
    if (b.kind !== 'tree' && !b.shared) b.object.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
  }

  clearFar(center, dist) {
    for (const b of [...this.bodies]) if (b.pos.distanceTo(center) > dist) this.remove(b);
  }

  step(dt) {
    const g = PHYSICS.gravity, w = this.world;
    const ice = w.iceFactor > 0.7;
    for (const b of this.bodies) {
      b.age += dt;
      if (b.burn > 0) {
        b.burn -= dt;
        if (!b.wet || b.pos.y > w.waterHeight(b.pos.x, b.pos.z) + 0.5) {
          const p = _a.copy(b.burnPoint).applyQuaternion(b.quat).add(b.pos);
          if (Math.random() < 0.6) this.fx.burn(p, b.vel, Math.min(1, b.burn / 6 + 0.3));
        }
      }
      if (b.asleep) continue;

      // integrate (semi-implicit)
      b.vel.y -= g * dt;
      b.vel.multiplyScalar(1 - 0.02 * dt);
      b.angVel.multiplyScalar(1 - 0.08 * dt);
      b.pos.addScaledVector(b.vel, dt);
      _qd.set(b.angVel.x, b.angVel.y, b.angVel.z, 0).multiply(b.quat);
      b.quat.x += 0.5 * dt * _qd.x; b.quat.y += 0.5 * dt * _qd.y; b.quat.z += 0.5 * dt * _qd.z; b.quat.w += 0.5 * dt * _qd.w;
      b.quat.normalize();

      // water: per-corner buoyancy + drag
      const waterY = w.waterHeight(b.pos.x, b.pos.z);
      const groundY = w.groundHeight(b.pos.x, b.pos.z);
      const liquid = !ice && waterY > groundY;
      if (liquid) {
        let submerged = 0;
        for (const c of b.corners) {
          const p = _a.copy(c).applyQuaternion(b.quat).add(b.pos);
          const depth = waterY - p.y;
          if (depth <= 0) continue;
          submerged++;
          const frac = Math.min(depth / (2 * b.half.y + 0.2), 1);
          _r.subVectors(p, b.pos);
          _vp.crossVectors(b.angVel, _r).add(b.vel);
          _b.set(0, PHYSICS.rhoWater * g * (b.volume / 8) * frac, 0).addScaledVector(_vp, -40 * b.mass / 8 * frac * 0.12);
          b.applyImpulse(_b.multiplyScalar(dt), _r);
        }
        const entering = submerged > 0 && !b.wet;
        b.wet = submerged > 0;
        if (entering && b.vel.length() > 4) {
          if (this.impacts) this.impacts.waterEntry(b.pos, b.mass, b.vel.length(), b.kind);
          else { this.fx.splash(b.pos, Math.min(b.vel.length(), 40) * 0.6); this.water?.addRipple(b.pos.x, b.pos.z, Math.min(1.8, b.mass / 150)); }
          b.burn = Math.min(b.burn, 0.5);
        }
      }

      // ground (and ice) contacts
      let contacts = 0;
      const G = this.impacts && !liquid ? this.impacts.groundFor(b).G : null;
      for (const c of b.corners) {
        const p = _a.copy(c).applyQuaternion(b.quat).add(b.pos);
        let surface = w.groundHeight(p.x, p.z);
        let iceHit = false;
        if (ice && waterY > surface) { surface = waterY; iceHit = true; }
        const pen = surface - p.y;
        if (pen <= 0) continue;
        contacts++;
        if (iceHit) _n.set(0, 1, 0); else w.groundNormal(p.x, p.z, _n);
        _r.subVectors(p, b.pos);
        _vp.crossVectors(b.angVel, _r).add(b.vel);
        const vn = _vp.dot(_n);
        if (vn < 0) {
          const e = vn < -2 ? b.restitution * (G ? G.bounce : 1) : 0;
          _c.crossVectors(_r, _n);
          const denom = 1 / b.mass + _n.dot(_t.crossVectors(b.applyInvI(_c), _r));
          const jn = (-(1 + e) * vn) / denom;
          b.applyImpulse(_b.copy(_n).multiplyScalar(jn), _r);
          // Coulomb friction, clamped to the normal impulse
          _vp.crossVectors(b.angVel, _r).add(b.vel);
          _t.copy(_vp).addScaledVector(_n, -_vp.dot(_n));
          const vt = _t.length();
          if (vt > 1e-4) {
            _t.divideScalar(vt);
            _c.crossVectors(_r, _t);
            const dT = 1 / b.mass + _t.dot(_w.crossVectors(b.applyInvI(_c), _r));
            const mu = iceHit ? 0.06 : b.friction * (G ? G.grip : 1);
            const jt = Math.min(vt / dT, mu * jn);
            b.applyImpulse(_b.copy(_t).multiplyScalar(-jt), _r);
          }
          if (G && !iceHit && -vn > 3) this.impacts.debrisHit(b, p, _n, -vn, _t.copy(_vp).addScaledVector(_n, -_vp.dot(_n)));
          else if (-vn > 6 && Math.random() < 0.5) this.fx.dust(p, b.vel, Math.min(2, -vn / 10));
        }
        b.pos.addScaledVector(_n, pen * 0.4);   // positional correction
      }

      if (G && contacts > 0) this.impacts.debrisSlide(b);
      // sleep when settled
      if (contacts > 0 && b.vel.lengthSq() < 0.05 && b.angVel.lengthSq() < 0.05) {
        b.sleepTimer += dt;
        if (b.sleepTimer > 1.5) { b.asleep = true; b.vel.set(0, 0, 0); b.angVel.set(0, 0, 0); }
      } else b.sleepTimer = 0;
    }
  }

  sync() {
    for (const b of this.bodies) {
      b.object.position.copy(b.pos);
      b.object.quaternion.copy(b.quat);
    }
  }
}
