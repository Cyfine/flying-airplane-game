import { Vector3, Quaternion } from 'three';
import { FlightModel } from './FlightModel.js';

const _o = new Vector3();

/**
 * A second aeroplane of the same type that receives exactly the pilot's stick inputs but flies
 * another control design. Start it, fly a manoeuvre, and the two drift apart: the difference
 * between two control philosophies, drawn in the sky. It is a ghost — no collisions with trees,
 * no damage, no fuel; if it hits something or wanders too far it snaps back to the player.
 */
export class Ghost {
  constructor(scene, world) {
    this.scene = scene;
    // same air and ground, but it must not break the player's trees
    this.world = Object.create(world, { forEachTreeNear: { value() {} } });
    this.fm = null;
    this.root = null;
    this.prevPos = new Vector3(); this.prevQuat = new Quaternion();
    this.sep = 0;
  }

  get active() { return !!this.fm; }

  start(player, design, model) {
    this.stop();
    const type = player.type;
    this.fm = new FlightModel(this.world, { crash: () => { this._lost = 0.6; } }, type);
    this.fm.structure.mode = 'off';
    this.fm.elastic.on = false;
    this.fm.fcs.setModel(model);
    this.fm.fcs.setLaw('NORMAL');
    this.fm.fcs.setDesign(design);
    const m = type.build();
    m.root.traverse((o) => {
      if (!o.material) return;
      o.material = o.material.clone();
      Object.assign(o.material, { transparent: true, opacity: 0.38, depthWrite: false });
      o.castShadow = false;
    });
    this.root = m.root;
    this.scene.add(this.root);
    this.sync(player.fm);
  }

  setDesign(design, model) { if (this.fm) { this.fm.fcs.setModel(model); this.fm.fcs.setDesign(design); } }

  /** Put the ghost back on top of the player: same position, attitude, speed, stick. */
  sync(pfm) {
    if (!this.fm) return;
    this.fm.copyStateFrom(pfm);
    this.prevPos.copy(this.fm.pos); this.prevQuat.copy(this.fm.quat);
    this._lost = 0;
    this.sep = 0;
  }

  /** One physics step with the player's raw inputs. */
  step(dt, pfm) {
    const fm = this.fm;
    if (!fm) return;
    if (this._lost > 0) { this._lost -= dt; if (this._lost <= 0) this.sync(pfm); return; }
    this.prevPos.copy(fm.pos); this.prevQuat.copy(fm.quat);
    Object.assign(fm.input, pfm.input);
    fm.controls.throttle = pfm.controls.throttle;
    fm.fuel = 100;
    fm.step(dt);
    this.sep = fm.pos.distanceTo(pfm.pos);
    if (this.sep > 2500 || pfm.state === 'crashed') this.sync(pfm);
  }

  render(alpha) {
    if (!this.root) return;
    const fm = this.fm;
    this.root.visible = !(this._lost > 0);
    this.root.quaternion.slerpQuaternions(this.prevQuat, fm.quat, alpha);
    _o.lerpVectors(this.prevPos, fm.pos, alpha);
    this.root.position.copy(fm.cg).negate().applyQuaternion(this.root.quaternion).add(_o);
  }

  stop() {
    if (this.root) {
      this.scene.remove(this.root);
      this.root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    }
    this.fm = null; this.root = null;
  }
}
