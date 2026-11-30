import { Vector3, Quaternion, Group, Mesh, SphereGeometry, MeshStandardMaterial, DoubleSide, BufferGeometry, Float32BufferAttribute, LineSegments, LineBasicMaterial } from 'three';
import { FlightModel } from './FlightModel.js';
import { Tf } from '../i18n/index.js';

const PART_ZH = { wingL: '左翼', wingR: '右翼', hstab: '平尾', vstab: '垂尾', canardL: '左鸭翼', canardR: '右鸭翼', elevonL: '左升降副翼', elevonR: '右升降副翼', wingInL: '左翼根', wingInR: '右翼根', wingOutL: '左翼外段', wingOutR: '右翼外段', strake: '边条' };
const _v = new Vector3(), _w = new Vector3(), _o = new Vector3(), _q = new Quaternion();
const Y = new Vector3(0, 1, 0);

/** Canopy on risers, built along +Y: attachment at the origin, dome downstream. */
function buildChute(riser) {
  const g = new Group();
  const r = 2.4, gores = 12;
  const canopy = new Mesh(new SphereGeometry(r, gores, 6, 0, Math.PI * 2, 0, Math.PI / 2), new MeshStandardMaterial({ color: 0xff6a2b, roughness: 0.85, side: DoubleSide }));
  canopy.position.y = riser;
  canopy.scale.y = 0.7;
  g.add(canopy);
  const pts = [];
  for (let i = 0; i < gores; i++) { const a = (i / gores) * Math.PI * 2; pts.push(0, 0, 0, Math.cos(a) * r, riser, Math.sin(a) * r); }
  const lg = new BufferGeometry(); lg.setAttribute('position', new Float32BufferAttribute(pts, 3));
  const lines = new LineSegments(lg, new LineBasicMaterial({ color: 0xe8e2d4, transparent: true, opacity: 0.7 }));
  g.add(lines);
  g.userData = { canopy, lines };
  g.visible = false;
  return g;
}
const PART_LABEL = {
  wingL: 'Left wing', wingR: 'Right wing', hstab: 'Tailplane', vstab: 'Fin', engine: 'Engine',
  gearL: 'Left gear', gearR: 'Right gear', gearN: 'Nose gear', floatL: 'Left float', floatR: 'Right float',
};

/**
 * Glue between physics (FlightModel), visuals (type.build()) and side effects
 * (particles, debris, audio, HUD). Physics runs at a fixed rate; rendering interpolates.
 */
export class Airplane {
  constructor({ scene, world, effects, debris, water, audio, hud, seasonUniforms, type }) {
    Object.assign(this, { scene, world, effects, debris, water, audio, hud, seasonUniforms });
    this.fm = new FlightModel(world, {
      crash: (e) => this.onCrash(e),
      partLost: (name, center, vel, angVel) => this.onPartLost(name, center, vel, angVel),
      structure: (kind, part) => this.onStructure(kind, part),
      fcs: (kind, data) => this.onFcs(kind, data),
      splash: (p, speed) => {
        if (speed < 3) return;
        this.effects.splash(p, Math.min(speed, 45) * 0.5);
        this.water.addRipple(p.x, p.z, Math.min(2.2, speed / 18));
        this.audio?.splash(Math.min(1, speed / 30));
      },
      touchdown: (probe, vn) => this.onTouchdown(probe, vn),
      treeHit: (tree, p, vel) => this.onTreeHit(tree, p, vel),
      chute: (kind) => this.hud?.toast(kind === 'torn' ? Tf`Chute torn off — too fast (${(this.fm.chute.load / 1000).toFixed(0)} kN) · 速度太大，伞被撕掉` : 'Recovered — chute jettisoned · 已改出，自动抛伞', kind === 'torn' ? 'bad' : 'good'),
      recovered: () => { if (this.fm.chute.state !== 'jettisoned') this.hud?.toast('Recovered · 已改出 → 改平', 'good'); },
      scrape: (p, speed) => { if (speed > 5) this.effects.dust(p, this.fm.vel, 1); this.audio?.thud(Math.min(1, speed / 30)); },
    });
    this.type = type;
    this.model = null;
    this.prevPos = new Vector3();
    this.prevQuat = new Quaternion();
    this.renderPos = new Vector3();
    this.renderQuat = new Quaternion();
    this.wreckFocus = null;
    this.score = 0;
    this.orbs = 0;
    this.distance = 0;
    this.hairTime = 0;
    this.smokeOn = false;
    this.fm.setType(type);
  }

  get crashed() { return this.fm.state === 'crashed'; }
  get position() { return this.fm.pos; }

  setType(type) {
    this.type = type;
    this.fm.setType(type);
  }

  /** No throttle given: a start in the air begins in steady flight, trimmed, with the power that holds it (FlightModel.reset). */
  reset(origin, heading, speed, throttle) {
    if (this.model) {
      this.scene.remove(this.model.root);
      this.model.root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    }
    this.model = this.type.build();
    this.scene.add(this.model.root);
    if (this.chuteMesh) { this.scene.remove(this.chuteMesh); this.chuteMesh.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); this.chuteMesh = null; }
    if (this.type.spinChute) { this.chuteMesh = buildChute(this.type.spinChute.riser ?? 14); this.scene.add(this.chuteMesh); }
    this.fm.reset(origin, heading, speed, throttle);
    this.prevPos.copy(this.fm.pos);
    this.prevQuat.copy(this.fm.quat);
    this.wreckFocus = null;
    this.structHit = false;        // has the airframe yielded, fluttered or broken on this flight?
    this.landedBonusGiven = false;
    this.airborneTime = 0;
    this.syncVisual(1);
  }

  bodyToWorld(arr, out) { return this.fm.toWorld(_v.set(arr[0], arr[1], arr[2]), out); }

  fixedUpdate(dt) {
    this.prevPos.copy(this.fm.pos);
    this.prevQuat.copy(this.fm.quat);
    if (this.crashed) return;
    this.fm.step(dt);
    if (this.crashed) return;

    const t = this.fm.telemetry, type = this.type, fm = this.fm;
    this.distance += t.groundspeed * dt;
    if (!t.onGround && !t.inWater) this.airborneTime += dt;

    const eng = fm.parts.engine;
    if (eng?.attached && type.engineSmokePos && eng.health < eng.maxHealth * 0.75 && Math.random() < 0.25) {
      this.effects.engineSmoke(this.bodyToWorld(type.engineSmokePos, _w), fm.vel, 1 - eng.health / eng.maxHealth);
    }
    if (t.afterburner && (type.nozzle || type.nozzles)) {
      const back = _o.set(0, 0, 1).applyQuaternion(fm.quat);
      for (const nz of type.nozzles ?? [type.nozzle]) this.effects.afterburner(this.bodyToWorld(nz, _w), back, fm.vel, (fm.spool - 0.85) / 0.15);
    }
    if (this.smokeOn && type.smokePos) this.effects.smokeTrail(this.bodyToWorld(type.smokePos, _w), fm.vel);

    type.wingtips.forEach((tip, i) => {
      const wing = fm.parts[i === 0 ? 'wingL' : 'wingR'];
      if (!wing.attached) {
        if (Math.random() < 0.5) this.effects.burn(this.bodyToWorld([i === 0 ? -0.9 : 0.9, tip[1], 0.1], _w), fm.vel, 0.4);
      } else if (t.g > 3.2 && t.airspeed > 45) {
        this.effects.contrail(this.bodyToWorld(tip, _w), fm.vel, Math.min(1, (t.g - 3.2) / 2));
      }
    });

    // floats on the water: bow spray + a wake of ripples
    let wetFloats = 0;
    for (const pr of fm.probes) {
      if (pr.kind !== 'float' || !pr.wet || !fm.parts[pr.part].attached) continue;
      wetFloats++;
      if (t.groundspeed > 3 && Math.random() < 0.6) {
        const p = fm.toWorld(pr.pos, _w);
        this.effects.spray(_v.set(p.x, this.world.waterHeight(p.x, p.z) + 0.1, p.z), fm.vel, Math.min(1.2, t.groundspeed / 22));
      }
    }
    if (wetFloats) {
      this._wake = (this._wake ?? 0) + t.groundspeed * dt;
      if (this._wake > 9) { this._wake = 0; this.water.addRipple(fm.pos.x, fm.pos.z, Math.min(1.2, 0.2 + t.groundspeed / 30)); }
    }

    // skimming water / prop-wash dust (as before)
    const waterY = this.world.waterHeight(fm.pos.x, fm.pos.z);
    const groundY = this.world.groundHeight(fm.pos.x, fm.pos.z);
    const hOverWater = fm.pos.y - waterY;
    if (!wetFloats && waterY > groundY && this.world.iceFactor < 0.7 && hOverWater < 9 && t.airspeed > 20) {
      const k = 1 - hOverWater / 9;
      this.effects.spray(_v.set(fm.pos.x, waterY + 0.2, fm.pos.z), fm.vel, k);
      this._wake = (this._wake ?? 0) + fm.vel.length() * dt;
      if (this._wake > 14) { this._wake = 0; this.water.addRipple(fm.pos.x, fm.pos.z, 0.5 * k); }
    }
    const hOverGround = fm.pos.y - groundY;
    if (groundY >= waterY && hOverGround < 7 && (fm.rpm > 1200 || t.afterburner) && Math.random() < 0.5) {
      const snow = this.seasonUniforms.uSnowCover.value > 0.5;
      this.effects.dust(_v.set(fm.pos.x, groundY + 0.3, fm.pos.z), fm.vel, 1 - hOverGround / 7, snow ? [0.95, 0.96, 0.98] : [0.62, 0.55, 0.45]);
    }

    // landing bonus: stopped on wheels/floats after real flight
    const settled = t.airspeed < 8 && (t.onGround || wetFloats) && fm.probes.some((p) => (p.kind === 'gear' && p.contact) || (p.kind === 'float' && p.wet));
    if (!this.landedBonusGiven && this.airborneTime > 20 && settled) {
      this.landedBonusGiven = true;
      const butter = (this.lastTouchdown ?? 9) < 2;
      const where = wetFloats ? 'Water landing' : (this.world.iceFactor > 0.7 && waterY > groundY ? 'Ice landing' : 'Landed');
      this.hud?.toast(`${butter ? 'Butter! ' : ''}${where}  +${butter ? 800 : 500}`);
      this.score += butter ? 800 : 500;
    }
  }

  onTouchdown(probe, vn) {
    if (probe.kind === 'gear' || probe.kind === 'nose') {
      this.lastTouchdown = vn;
      if (vn > 0.5) this.audio?.thud(Math.min(1, vn / 7));
      if (vn > 1.5) this.effects.dust(this.fm.toWorld(probe.pos, _w), this.fm.vel, Math.min(2, vn / 3));
    }
  }

  onTreeHit(tree) {
    if (!tree.alive) return;
    tree.alive = false;
    this.world.breakTree(tree, this.fm.vel);
    this.audio?.crunch();
    this.hud?.shake(this.fm.mass > 3000 ? 0.15 : 0.35);
  }

  spawnPartDebris(name, center, vel, angVel, extra = {}) {
    const g = this.model.parts[name];
    if (!g || !g.parent) return null;
    g.parent.remove(g);
    g.position.set(0, 0, 0);
    g.quaternion.identity();
    const spec = this.type.parts[name];
    return this.debris.spawn({
      object: g, mass: spec.mass, half: new Vector3(...spec.half),
      pos: center, quat: this.fm.quat, vel, angVel,
      burn: extra.burn ?? 0, burnPoint: new Vector3(), density: extra.density ?? (name.startsWith('float') ? 250 : 420), kind: name,
    });
  }

  onFcs(kind, data) {
    if (kind === 'degraded') { this.hud?.toast(data === 'sensor' ? '传感器不一致 → 飞控降级，保护没了（L 回 NORMAL）' : '飞出包线 → 飞控降级，交还给你（L 回 NORMAL）', 'bad'); this.hud?.cards.trigger('degrade'); }
    if (kind === 'floor') this.hud?.toast('α-floor：迎角太大，自动加满油门', 'warn');
    if (kind === 'trim') this.hud?.toast(Tf`已配平到 ${Math.round(data * 3.6)} km/h`, 'info');
  }

  onStructure(kind, part) {
    const name = PART_ZH[part] ?? part;
    this.structHit = true;
    // toy layer: the airframe bending and breaking is on by default — say once that it can be switched off
    if (this.hud && this.hud.mode !== 'pro' && !this.hud.toldDamageOff) {
      this.hud.toldDamageOff = true;
      this.hud.hint('飞机会弯、会断，是真的结构物理。嫌太脆？Esc → 设置里可以关掉', 9000);
    }
    if (kind === 'yield') { this.hud?.toast(Tf`${name}永久变形了，会一直往一边偏`, 'warn'); this.audio?.creak(1.4); this.hud?.cards.trigger('structure'); }
    if (kind === 'fail') { this.hud?.toast(Tf`${name}结构断裂！`, 'bad'); this.hud?.cards.trigger('structure'); this.hud?.shake(0.6); }
    if (kind === 'flutter') { this.hud?.toast('颤振！超过 V_NE，马上减速', 'bad'); this.hud?.cards.trigger('flutter'); }
  }

  onPartLost(name, center, vel, angVel) {
    this.spawnPartDebris(name, center, vel, angVel.clone().add(_v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(4)), {
      burn: name.startsWith('wing') && this.type.engine.kind !== 'none' ? 5 : 0,
    });
    this.effects.burn(center, vel, 1);
    this.audio?.crunch();
    this.hud?.toast(`${PART_LABEL[name] ?? name} lost!`, 'warn');
    this.hud?.shake(0.6);
  }

  onCrash({ at, vel, velIn, angVel, overWater }) {
    const hasFuel = this.type.engine.kind !== 'none';
    const fuelScale = hasFuel ? 0.6 + this.fm.fuel / 100 * 0.6 : 0.15;
    const sizeScale = Math.cbrt(this.fm.mass / 900);
    const speedScale = Math.min(1.4, 0.5 + vel.length() / 60);
    this.effects.explosion(at, vel, (overWater ? 0.6 : 1) * fuelScale * speedScale * sizeScale, overWater);
    // the ground (or the water) takes its share first: crater, ejecta, whatever the impact sets loose
    const hit = this.fm.partNames.filter((n) => this.fm.parts[n].attached).map((n) => ({ kind: n, mass: this.type.parts[n].mass }));
    const rep = this.world.impacts?.crash({ at, vel: velIn ?? vel, parts: hit, overWater, fuel: hasFuel ? this.fm.fuel / 100 : 0 }) ?? null;
    this.impact = rep;
    this.impactVel = (velIn ?? vel).clone();      // which way it was going: the camera sets up across it
    if (rep?.water) this.hud?.cards.trigger('splash'); else if (rep?.crater) this.hud?.cards.trigger('crater');
    if (overWater && !rep) this.water.addRipple(at.x, at.z, 2.5);
    this.audio?.explosion(overWater ? 0.7 : Math.min(1.3, 0.4 + fuelScale));
    this.hud?.shake(1.5);
    for (const name of this.fm.partNames) {
      const p = this.fm.parts[name];
      if (!p.attached) continue;
      const c = this.fm.toWorld(p.center, new Vector3());
      const v = this.fm.pointVelocity(c, new Vector3());
      const out = _o.subVectors(c, at);
      if (out.lengthSq() < 0.01) out.set(Math.random() - 0.5, 1, Math.random() - 0.5);
      out.normalize().multiplyScalar((6 + Math.random() * 10) * speedScale * (hasFuel ? 1 : 0.4)).add(_w.set(0, 4 + Math.random() * 6, 0));
      if (rep?.G) {
        // off the ground: the normal speed mostly stays in the crater, friction takes its cut of the rest (a dive stops, a flat arrival slides on)
        const n = rep.normal, vn = v.dot(n);
        if (vn < 0) {
          const e = 0.25 * rep.G.bounce;
          v.addScaledVector(n, -vn);
          const vt = v.length();
          v.multiplyScalar(vt > 0.1 ? 0.85 * Math.max(0, 1 - 0.6 * rep.G.grip * (1 + e) * -vn / vt) : 0).addScaledVector(n, -vn * e);
        } else v.multiplyScalar(0.85);
        v.add(out);
      } else v.multiplyScalar(0.55).add(out);
      const spin = angVel.clone().add(_w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(9));
      const burnable = hasFuel && !overWater;
      const body = this.spawnPartDebris(name, c, v, spin, {
        burn: !burnable ? (overWater ? 0.5 : 0) : (name === 'fuselage' || name === 'engine' ? 14 : name.startsWith('wing') ? 8 : 2),
      });
      p.attached = false;
      if (body && rep) body.ev = rep.ev;
      if (name === 'fuselage') this.wreckFocus = body;
    }
    this.hud?.toast(overWater ? 'Splashdown — R to fly again' : `Crashed (${this.fm.crashReason}) — R to fly again`, 'bad');
  }

  syncVisual(alpha) {
    if (this.crashed || !this.model) return;
    this.renderQuat.slerpQuaternions(this.prevQuat, this.fm.quat, alpha);
    this.renderPos.lerpVectors(this.prevPos, this.fm.pos, alpha);
    _o.copy(this.fm.cg).negate().applyQuaternion(this.renderQuat).add(this.renderPos);
    const root = this.model.root;
    root.position.copy(_o);
    root.quaternion.copy(this.renderQuat);

    const c = this.fm.act, m = this.model;
    for (const [i, p] of (m.props ?? (m.prop ? [m.prop] : [])).entries()) {
      // contra-rotating pairs (Wright Flyer) spin opposite ways
      p.rotation.z += (i % 2 ? -1 : 1) * (this.fm.rpm / 60) * 2 * Math.PI * (1 / 60) * 0.35;
    }
    for (const d of m.discs ?? (m.disc ? [m.disc] : [])) d.material.opacity = Math.min(0.28, Math.max(0, (this.fm.rpm - 900) / 4000));
    if (m.pilotRig && this.type.weightShift) {
      // hang glider: the pilot visibly swings under the wing as they shift their weight
      const ws = this.type.weightShift, c2 = this.fm.controls;
      m.pilotRig.position.set(c2.roll * ws.roll, 0, c2.pitch * ws.pitch);
    }
    for (const h of m.hinges) {
      const a = (h.mix.pitch ?? 0) * (c.pitch + this.fm.trim * 0.5) + (h.mix.roll ?? 0) * c.roll + (h.mix.yaw ?? 0) * c.yaw;
      h.obj.rotation[h.axis] = a;
    }
    // aeroelastic wings: the part groups visibly bend (about the strip) and twist
    const el = this.fm.elastic;
    if (el?.on || this._bent) {
      this._bent = el.on;
      for (const s of this.fm.surfaces) {
        const g = m.parts[s.part];
        if (!s.el || !g || !s.isWing) continue;
        g.rotation.z = el.on ? s.el.side * Math.atan(1.5 * s.el.h / s.el.y) : 0;
        g.rotation.x = el.on ? 1.5 * s.el.th : 0;
      }
    }
    const ch = this.chuteMesh, cs = this.fm.chute;
    if (ch) {
      ch.visible = cs.state === 'deployed';
      if (ch.visible) {
        const spec = this.type.spinChute;
        _w.set(...spec.pos).sub(this.fm.cg).applyQuaternion(this.renderQuat).add(this.renderPos);
        ch.position.copy(_w);
        ch.quaternion.copy(_q.setFromUnitVectors(Y, _v.copy(cs.dir).negate()));   // canopy streams downstream
        const s = 0.15 + 0.85 * cs.inflate;
        ch.userData.canopy.scale.set(s, 0.7 * s, s);
        ch.userData.canopy.position.y = (spec.riser ?? 14) * (0.4 + 0.6 * cs.inflate);
        ch.userData.lines.scale.set(s, 0.4 + 0.6 * cs.inflate, s);
      }
    }
    for (const bn of m.burners ?? (m.burner ? [m.burner] : [])) {
      const ab = this.fm.telemetry.afterburner ? (this.fm.spool - 0.85) / 0.15 : 0;
      bn.material.opacity = 0.15 + ab * 0.85 * (0.85 + Math.random() * 0.15);
      bn.scale.set(1, 0.4 + ab * 0.8, 1);
      bn.visible = this.fm.engineRunning;
    }
    for (const nz of m.tvcNozzles ?? []) {                // vectoring nozzles follow the actuators
      nz.rotation.x = -this.fm.act.pitch * this.type.tvc.pitch;
      nz.rotation.y = -this.fm.act.yaw * this.type.tvc.yaw;
    }
    if (m.pilotHair) {
      this.hairTime += 0.016 * (1 + this.fm.telemetry.airspeed / 20);
      m.pilotHair.children.forEach((h, i) => { if (i < 12) h.scale.y = 0.75 + Math.cos(this.hairTime * 6 + i * 0.7) * 0.25; });
    }
  }

  focus(out) {
    if (this.crashed && this.wreckFocus) return out.copy(this.wreckFocus.pos);
    return out.copy(this.renderPos);
  }
}
