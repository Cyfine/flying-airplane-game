import { Vector3, Quaternion, MathUtils } from 'three';
import { createNoise2D } from '../math/noise.js';

const _f = new Vector3(), _u = new Vector3(), _d = new Vector3(), _t = new Vector3(), _q = new Quaternion();
const UP = new Vector3(0, 1, 0);
const noise = createNoise2D(5);

export const CAMERA_MODES = ['Chase', 'Far chase', 'Cockpit', 'Cinematic'];

/**
 * Critically-damped follow camera with speed-dependent FOV, trauma-based shake,
 * mouse orbit, terrain clamping, a cinematic fly-by mode and a wreck orbit.
 */
export class CameraRig {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.mode = 0;
    this.pos = new Vector3(0, 200, 50);
    this.look = new Vector3();
    this.up = new Vector3(0, 1, 0);
    this.trauma = 0;
    this.time = 0;
    this.yawOff = 0; this.pitchOff = 0;
    this.dragging = false;
    this.cine = new Vector3();
    this.cineTimer = 0;
    this.orbitAngle = 0;
    this.baseFov = 58;     // settings: field of view
    this.shakeScale = 1;   // settings: camera shake on/off
  }

  next() { this.mode = (this.mode + 1) % CAMERA_MODES.length; this.cineTimer = 0; return CAMERA_MODES[this.mode]; }
  shake(amount) { this.trauma = Math.min(1.5, this.trauma + amount * this.shakeScale); }
  drag(dx, dy) { this.yawOff -= dx * 0.005; this.pitchOff = MathUtils.clamp(this.pitchOff + dy * 0.004, -0.6, 1.2); }

  update(dt, plane) {
    this.time += dt;
    const cam = this.camera;
    const q = plane.renderQuat;
    const P = plane.focus(_t).clone();
    const V = plane.fm.vel;
    const speed = V.length();
    if (!this.dragging) { this.yawOff *= Math.exp(-dt * 1.5); this.pitchOff *= Math.exp(-dt * 1.5); }

    let desired, lookAt, fov = this.baseFov, k = 7, near = 2;   // far plane is 130 km: keep the near plane out to save depth precision
    _f.set(0, 0, -1).applyQuaternion(q);
    const planeUp = _u.set(0, 1, 0).applyQuaternion(q);

    if (plane.crashed) {
      // slow orbit around the wreck
      this.orbitAngle += dt * 0.25;
      const r = 38 + this.pitchOff * 20;
      desired = P.clone().add(_d.set(Math.cos(this.orbitAngle + this.yawOff) * r, 14 + this.pitchOff * 25, Math.sin(this.orbitAngle + this.yawOff) * r));
      lookAt = P.clone();
      this.up.lerp(UP, 1 - Math.exp(-dt * 3));
      k = 2.5;
    } else if (this.mode === 2) {
      // cockpit: rigidly attached, eye just behind the pilot
      desired = _d.fromArray(plane.type.eye).sub(plane.fm.cg).applyQuaternion(q).add(plane.renderPos).clone();
      lookAt = desired.clone().addScaledVector(_f, 50).addScaledVector(planeUp, -0.8);
      _q.setFromAxisAngle(planeUp, this.yawOff);
      lookAt.sub(desired).applyQuaternion(_q).add(desired);
      this.up.copy(planeUp);
      fov = 70; k = 1000; near = 0.5;
    } else if (this.mode === 3) {
      // cinematic: plant a tripod ahead of the aircraft, follow with a long lens
      this.cineTimer -= dt;
      if (this.cineTimer <= 0 || this.cine.distanceTo(P) > 650) {
        const side = Math.random() < 0.5 ? -1 : 1;
        _d.copy(V).setY(0).normalize();
        this.cine.copy(P).addScaledVector(V, 3.5).add(_t.set(-_d.z * side * 45, 0, _d.x * side * 45));
        const g = Math.max(this.world.groundHeight(this.cine.x, this.cine.z), this.world.waterHeight(this.cine.x, this.cine.z));
        this.cine.y = Math.max(this.cine.y - 10 + Math.random() * 25, g + 4);
        this.cineTimer = 7;
        this.pos.copy(this.cine);
      }
      desired = this.cine.clone();
      lookAt = P.clone();
      this.up.copy(UP);
      fov = MathUtils.clamp(2400 / Math.max(30, this.cine.distanceTo(P)), 12, 55);
      k = 1000;
    } else {
      const far = this.mode === 1;
      const tc = plane.type.camera;
      const dist = tc.dist * (far ? 2 : 1) + speed * 0.04;
      const height = tc.height * (far ? 2.2 : 1);
      // camera up: mostly world-up, a little of the plane's bank for drama
      this.up.lerp(_d.copy(UP).lerp(planeUp, 0.3).normalize(), 1 - Math.exp(-dt * 4));
      const back = _d.copy(_f).multiplyScalar(-dist);
      _q.setFromAxisAngle(this.up, this.yawOff);
      back.applyQuaternion(_q);
      back.addScaledVector(this.up, height + this.pitchOff * dist * 0.8);
      desired = P.clone().add(back);
      lookAt = P.clone().addScaledVector(_f, 14).addScaledVector(this.up, 1.2);
      fov = this.baseFov + MathUtils.clamp((speed - plane.type.trimSpeed * 0.8) / (plane.type.trimSpeed * 1.2), 0, 1) * 16;
    }

    // exponential smoothing == critically damped first-order follow, frame-rate independent
    this.pos.lerp(desired, 1 - Math.exp(-dt * k));
    this.look.lerp(lookAt, 1 - Math.exp(-dt * Math.min(k * 1.6, 1000)));
    const ground = Math.max(this.world.groundHeight(this.pos.x, this.pos.z) + 1.6, this.world.waterHeight(this.pos.x, this.pos.z) + 1.2);
    if (this.mode !== 2 && this.pos.y < ground) this.pos.y = ground;

    cam.position.copy(this.pos);
    cam.up.copy(this.up);
    cam.lookAt(this.look);
    // trauma^2 shake (Squirrel Eiserloh's GDC talk): small hits barely register, big ones rattle
    this.trauma = Math.max(0, this.trauma - dt * 0.9);
    const s = this.trauma * this.trauma;
    if (s > 0) {
      cam.rotateX(noise(this.time * 25, 1) * 0.05 * s);
      cam.rotateY(noise(this.time * 25, 7) * 0.05 * s);
      cam.rotateZ(noise(this.time * 25, 13) * 0.07 * s);
    }
    if (Math.abs(cam.fov - fov) > 0.01 || cam.near !== near) {
      cam.fov += (fov - cam.fov) * (k >= 1000 ? 1 : 1 - Math.exp(-dt * 3));
      cam.near = near;
      cam.updateProjectionMatrix();
    }
  }
}
