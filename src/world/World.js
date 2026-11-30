import { Mesh, Vector3, Quaternion, Color } from 'three';
import { pineGeometry, broadleafGeometry, makeTreeMaterial } from './TreeField.js';
import { AirMass } from './AirMass.js';
import { seaIce } from './Water.js';
import { WORLD } from '../config.js';

const UP = new Vector3(0, 1, 0);

/**
 * The physics-facing facade. FlightModel and DebrisSystem only ever see this
 * interface — they don't know about chunks, workers, shaders or seasons.
 */
export class World {
  constructor({ terrain, water, seasons, treeField, effects }) {
    Object.assign(this, { terrain, water, seasons, treeField, effects });
    this.debris = null;
    this.treeGeo = [broadleafGeometry(), pineGeometry()];
    this.treeMat = [0, 1].map((t) => makeTreeMaterial(seasons.uniforms, t));
    this.brokenTrees = 0;
    this.air = new AirMass(terrain, water, seasons, WORLD.seed);
    this.here = new Vector3();
  }

  windAt(x, y, z, out) { return this.air.windAt(x, y, z, out); }
  gustField() { return this.air.gustField(); }
  gustAt(x, y, z, out) { return this.air.gustAt(x, y, z, out); }

  /** How frozen the water is at (x, z): winter × latitude. Warm seas never freeze. */
  iceAt(x, z) { return this.seasons.uniforms.uIce.value * seaIce(x, z); }
  /** …and where the aircraft is (main keeps `here` on it). */
  get iceFactor() { return this.iceAt(this.here.x, this.here.z); }
  groundHeight(x, z) { return this.terrain.groundHeight(x, z); }
  groundNormal(x, z, out) { return this.terrain.groundNormal(x, z, out); }
  waterHeight(x, z) { return this.water.heightAt(x, z); }
  forEachTreeNear(x, z, r, fn) { this.terrain.forEachTreeNear(x, z, r, fn); }
  /** What the ground is made of here (see Terrain.groundAt). */
  groundAt(x, z, out) { return this.terrain.groundAt(x, z, out); }

  /** Swap an instanced tree for a free rigid body that topples in the direction of impact (`swept`: carried off, nothing left to topple). */
  breakTree(tree, vel, swept = false) {
    tree.alive = false;
    this.treeField.remove(tree);
    this.terrain.scars.killTree(tree.x, tree.z);        // it stays down when the chunk comes back
    this.brokenTrees++;
    const u = this.seasons.uniforms;
    const leaf = tree.type === 1 ? u.uPine.value : (tree.rand > 0.55 ? u.uLeafB.value : u.uLeafA.value);
    this.effects.foliageBurst(new Vector3(tree.x, tree.y + tree.h * 0.6, tree.z), vel, new Color().copy(leaf));
    if (!this.debris || swept) return;
    const mesh = new Mesh(this.treeGeo[tree.type], this.treeMat[tree.type]);
    mesh.scale.setScalar(tree.scale);
    mesh.position.y = -tree.h / 2;
    mesh.rotation.y = tree.rot;
    mesh.castShadow = true;
    const dir = vel.clone().setY(0);
    const speed = dir.length();
    dir.normalize();
    const axis = new Vector3().crossVectors(UP, dir).normalize();
    this.debris.spawn({
      object: mesh, mass: 350 * tree.scale, half: new Vector3(tree.canopy * 0.45, tree.h / 2, tree.canopy * 0.45),
      pos: new Vector3(tree.x, tree.y + tree.h / 2 + 0.2, tree.z), quat: new Quaternion(),
      vel: dir.multiplyScalar(Math.min(6, speed * 0.08)).add(new Vector3(0, 1, 0)),
      angVel: axis.multiplyScalar(Math.min(2.5, 0.4 + speed * 0.025)),
      density: 600, friction: 0.8, restitution: 0.1, kind: 'tree',
    });
  }
}
