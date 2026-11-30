import {
  WebGLRenderer, Scene, PerspectiveCamera, HemisphereLight, DirectionalLight, FogExp2, Vector3,
  PCFShadowMap, NoToneMapping, ArrowHelper, Mesh, SphereGeometry, MeshBasicMaterial,
} from 'three';
import { WORLD, PHYSICS, GAMEPLAY } from './config.js';
import { Seasons } from './world/Seasons.js';
import { Sky } from './world/Sky.js';
import { Water } from './world/Water.js';
import { Terrain } from './world/Terrain.js';
import { TreeField } from './world/TreeField.js';
import { Clouds, Weather, Orbs, Lenticulars, Plumes } from './world/Atmosphere.js';
import { World } from './world/World.js';
import { installHaze, hazeLocal } from './world/Haze.js';
import { Effects } from './fx/Effects.js';
import { DebrisSystem } from './physics/Debris.js';
import { ImpactSystem } from './physics/ImpactSystem.js';
import { Airplane } from './aircraft/Airplane.js';
import { AIRCRAFT, byId } from './aircraft/types/index.js';
import { CameraRig, CAMERA_MODES } from './camera/CameraRig.js';
import { CRASH_SHOTS } from './camera/Director.js';
import { installShadowFade } from './render/shadowFade.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { Input } from './core/Input.js';
import { Hud } from './ui/Hud.js';
import { Pipeline } from './render/Pipeline.js';
import { Settings, QUALITY } from './ui/Settings.js';
import { Menu } from './ui/Menu.js';
import { WorldMap } from './ui/WorldMap.js';
import { FcsPanel } from './ui/FcsPanel.js';
import { TouchControls } from './ui/Touch.js';
import { Ghost } from './aircraft/Ghost.js';
import { benchRun } from './aircraft/FcsBench.js';
import { presetDesign, presetById, encodeDesign, decodeDesign } from './aircraft/fcsDesigns.js';
import { LANDFORMS } from './world/worldgen.js';
import { isa } from './aircraft/atmosphere.js';
import { lockedReason } from './ui/planeCards.js';
import { Tf, both, installI18n, setLang, missing, guessed } from './i18n/index.js';

const FX_LAYER = 1;
const FIXED_DT = 1 / PHYSICS.hz;

class Game {
  constructor(container) {
    // ---------------------------------------------------------------- renderer
    this.renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, reversedDepthBuffer: true });   // 2 m … 130 km in one depth buffer needs reversed-Z (used where the browser has EXT_clip_control)
    this.renderer.setPixelRatio(1);
    this.renderer.toneMapping = NoToneMapping;
    installShadowFade();
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.info.autoReset = false;
    this.renderer.setClearColor(0x000000, 1);
    container.appendChild(this.renderer.domElement);
    this.pipeline = new Pipeline(this.renderer);
    this.preciseDepth = this.pipeline.preciseDepth;

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(60, 1, 2, 130000);

    // ---------------------------------------------------------------- world
    this.seasons = new Seasons();
    const u = this.seasons.uniforms;
    installHaze();
    this.scene.fog = new FogExp2(0xffffff, WORLD.fogDensity);
    this.hemi = new HemisphereLight(0xffffff, 0x444444, 1);
    this.sun = new DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -180, right: 180, top: 180, bottom: -180, near: 10, far: 1400 });   // shadows are whole to 108 m and gone by 173 (shadowFade.js)
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.hemi, this.sun, this.sun.target);

    this.sky = new Sky(u);
    this.water = new Water(u);
    this.water.preciseDepth = this.pipeline.preciseDepth;
    this.water.mesh.layers.set(FX_LAYER);
    const cap = (2 * WORLD.unloadRadius + 1) ** 2 * WORLD.maxTreesPerChunk;
    this.trees = new TreeField(u, cap);
    this.terrain = new Terrain(this.scene, u, this.trees);
    this.water.levelFn = (x, z) => this.terrain.heightfield.waterLevel(x, z);
    this.clouds = new Clouds(u);
    this.lens = new Lenticulars(u);
    this.plumes = new Plumes();
    this.weather = new Weather(u);
    this.weather.mesh.layers.set(FX_LAYER);
    this.orbs = new Orbs(this.terrain);
    this.orbs.halo.layers.set(FX_LAYER);
    this.effects = new Effects(this.scene);
    for (const s of this.effects.systems) s.mesh.layers.set(FX_LAYER);
    this.scene.add(this.sky.mesh, this.water.mesh, this.water.lakeGroup, ...this.trees.meshes, ...this.trees.shadowMeshes, this.clouds.mesh, this.lens.mesh, this.plumes.mesh, this.weather.mesh,
      this.orbs.mesh, this.orbs.halo, ...this.effects.systems.map((s) => s.mesh));

    this.world = new World({ terrain: this.terrain, water: this.water, seasons: this.seasons, treeField: this.trees, effects: this.effects });
    this.debris = new DebrisSystem(this.scene, this.world, this.effects, this.water);
    this.world.debris = this.debris;

    // ---------------------------------------------------------------- player & UI
    this.settings = new Settings();
    const urlLang = new URLSearchParams(location.search).get('lang');      // ?lang=zh / ?lang=en: a link can pick the language
    if (urlLang === 'zh' || urlLang === 'en') this.settings.set('lang', urlLang);
    installI18n(document.body, this.settings.get('lang'));                  // before any UI is built: it translates text as it lands
    this.i18n = { missing, guessed };                                       // strings that reached the screen without an English entry
    this.hud = new Hud(document.body);
    this.audio = new AudioEngine('music/');
    // what hits the ground marks it: craters, tracks, slides (and remembers them between visits)
    this.impacts = new ImpactSystem({
      world: this.world, terrain: this.terrain, effects: this.effects, debris: this.debris, water: this.water, audio: this.audio, seed: WORLD.seed,
      notify: (kind, data) => this.onImpactNotice(kind, data),
    });
    this.world.impacts = this.impacts;
    this.debris.impacts = this.impacts;
    let saved = null;
    try { saved = localStorage.getItem('aircraft'); } catch { /* storage unavailable */ }
    if (lockedReason(byId(saved), this.settings)) saved = null;
    this.plane = new Airplane({
      scene: this.scene, world: this.world, effects: this.effects, debris: this.debris, water: this.water,
      audio: this.audio, hud: this.hud, seasonUniforms: u, type: byId(saved),
    });
    this.hud.buildPicker(AIRCRAFT, this.plane.type.id, this.settings, (id) => this.selectType(id));
    this.menu = new Menu(document.body, this.settings, {
      types: AIRCRAFT, currentType: () => this.plane.type.id,
      onRespawn: () => this.respawn(), onAircraft: (id) => this.selectType(id),
      onSmooth: () => { const n = this.terrain.scars.count; this.impacts.clear(); this.hud.toast(n ? Tf`抹平了 ${n} 处痕迹` : '地面本来就是平的', 'info'); },
    });
    this.menu.onClose = () => { if (this.state === 'paused') { this.state = 'playing'; this.last = performance.now(); this.audio.setPaused(false); } };
    this.hud.$('bMenu').addEventListener('click', (e) => { e.stopPropagation(); this.openMenu('main'); });
    this.hud.$('bInst').addEventListener('click', (e) => { e.stopPropagation(); this.toggleInstruments(); });
    this.hud.$('bMap').addEventListener('click', (e) => { e.stopPropagation(); this.openMap(); });
    this.map = new WorldMap(document.body, {
      terrain: this.terrain, settings: this.settings,
      onTravel: (x, z) => { this.teleport(x, z); this._region = null; this.hud.toast('到了 · 按 N 再看地图', 'info'); },
      onClose: () => { if (this.state === 'paused' && !this.menu.isOpen) { this.state = 'playing'; this.last = performance.now(); this.audio.setPaused(false); } },
    });
    this.hud.$('hSettings').addEventListener('click', (e) => { e.stopPropagation(); this.menu.open('settings', { standalone: true }); });
    this.hud.$('hKeys').addEventListener('click', (e) => { e.stopPropagation(); this.menu.open('controls', { standalone: true }); });
    this.hud.$('hLang').addEventListener('click', (e) => { e.stopPropagation(); this.settings.set('lang', this.settings.get('lang') === 'zh' ? 'en' : 'zh'); });
    this.hud.bindLab({
      onCg: (v) => { this.plane.fm.setCgShift(v); this.plane.fm.analyze(); },
      onLaw: (law) => this.setLaw(law),
      onSensor: (k) => {
        const fm = this.plane.fm, s = fm.fcs.sensor;
        if (k === 'noise') { s.noise = !s.noise; this.hud.toast(s.noise ? '陀螺噪声：开（σ ≈ 0.2°/s）' : '陀螺噪声：关', 'info'); }
        if (k === 'notch') { s.notch = !s.notch; this.hud.toast(s.notch ? '结构陷波：开' : '结构陷波：关——飞控会去"纠正"机翼振动', s.notch ? 'info' : 'warn'); }
        if (k === 'tailor') { const on = fm.elastic.kappa !== fm.elastic.kappa0; fm.elastic.setTailoring(on); this.hud.toast(on ? '复合材料剪裁：开' : '剪裁关：前掠翼弯一点就扭一点', on ? 'info' : 'warn'); }
        if (k === 'ael') this.settings.set('aeroelastic', !this.settings.get('aeroelastic'));
        this.hud.cards.trigger('aeroelastic');
      },
      onModel: (m) => { this.settings.set('fcsModel', m); this.hud.toast(Tf`Flight computer model: ${{ oracle: '上帝视角 oracle', nominal: 'A 名义模型', adaptive: 'B 自适应 RLS', indi: 'C INDI' }[m]}`, 'info'); this.hud.cards.trigger('damaged'); },
      onDamage: (role) => {
        const fm = this.plane.fm;
        if (role === 'repair') { for (const s of fm.surfaces) { s.loss = 0; s.twist = 0; s.yield = 0; s.fatigue = 0; } this.hud.toast('修复完成 · repaired', 'good'); return; }
        const s = fm.pickSurface(role);
        if (!s) { this.hud.toast('这架飞机没有这个舵面', 'info'); return; }
        fm.damageSurface(s.name, { wingtip: 0.4, pitch: 0.5, yaw: 0.7 }[role]);
        this.hud.toast(Tf`${s.name} 被打掉 ${Math.round(fm.surfaces.find((x) => x === s).loss * 100)}%`, 'bad');
        this.hud.cards.trigger('damaged');
      },
    });
    this.rig = new CameraRig(this.camera, this.world, this.seasons.uniforms.uSunDir.value);
    if (this.pipeline.preciseDepth) this.rig.cockpitNear = 0.2;   // a reversed depth buffer does not care how close the near plane is
    this.hud.shakeFn = (a) => this.rig.shake(a);
    this.input = new Input(this.renderer.domElement);
    // ---- flight-control workbench: designs, test bench, ghost aircraft; sticks for touch screens
    this.ghost = new Ghost(this.scene, this.world);
    this.fcsPanel = new FcsPanel(document.body, {
      onDesign: (d, id) => this.setFcsDesign(d, id),
      onLaw: (law) => this.setLaw(law),
      onModel: (m) => { this.settings.set('fcsModel', m); this.syncFcsPanel(); this.queueBench(); },
      onGhost: (id) => this.setGhost(id),
      onGhostSync: () => this.ghost.sync(this.plane.fm),
      onSave: () => this.hud.toast('已存为"我的设计"', 'good'),
      onBench: () => this.queueBench(0),
    });
    this.hud.$('bFcs').addEventListener('click', (e) => { e.stopPropagation(); this.fcsPanel.toggle(); });
    if (TouchControls.wanted()) {
      this.touch = new TouchControls(document.body, this.input);
      // first time on a touch screen: start with the design that levels itself when you let go
      try {
        if (!localStorage.getItem('flying-airplane.touch') && this.settings.get('fcsPreset') === 'default') this.settings.set('fcsPreset', 'easy');
        localStorage.setItem('flying-airplane.touch', '1');
      } catch { /* storage unavailable */ }
    }
    {
      const id = this.settings.get('fcsPreset');
      this.fcsCustom = decodeDesign(this.settings.get('fcsCustom'));
      const custom = id === 'custom' && this.fcsCustom;
      this.setFcsDesign(custom || presetDesign(id), custom ? 'custom' : presetById(id).id, true);
    }
    this.input.onDrag = (dx, dy) => this.rig.drag(dx, dy, this.plane);
    this.seasons.onChange((p) => { this.audio.playMusic(p.music); this.hud.toast(p.name, 'season'); });

    this.makeForceArrows();
    this.spawn();
    this.state = 'loading';
    this.warnings = { stall: false, pullUp: false };
    this.time = 0;
    this.acc = 0;
    this.last = performance.now();
    this.fps = 60;

    this.hud.el.go.addEventListener('click', () => this.start());
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.settings.subscribe((k, v) => this.applySetting(k, v));
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  /** Pick a low valley and the heading with the clearest 2 km ahead. */
  clearestHeading(x, z, range = 2200) {
    let best = 0, bestMax = Infinity;
    for (let a = 0; a < 12; a++) {
      const h = (a / 12) * Math.PI * 2;
      let max = -Infinity;
      for (let d = 100; d < range; d += 100) max = Math.max(max, this.terrain.heightfield.height(x - Math.sin(h) * d, z - Math.cos(h) * d));
      if (max < bestMax) { bestMax = max; best = h; }
    }
    return { heading: best, maxAhead: bestMax };
  }

  /** A lake big enough to take off from: deep point whose longest open-water run is > 900 m. */
  findLake(x0, z0) {
    const hf = this.terrain.heightfield;
    let best = null;
    for (let r = 0; r < 6000 && !best; r += 200) {
      for (let a = 0; a < 6.28; a += 0.35) {
        const x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r;
        const level = hf.waterLevel(x, z);                 // the sea, or a perched lake
        if (hf.height(x, z) > level - 6) continue;
        const wet = (px, pz) => hf.height(px, pz) < hf.waterLevel(px, pz) - 1.5;
        for (let k = 0; k < 16; k++) {
          const h = (k / 16) * Math.PI * 2;
          let run = 0;
          while (run < 1500 && wet(x - Math.sin(h) * run, z - Math.cos(h) * run)) run += 50;
          let back = 0;
          while (back < 300 && wet(x + Math.sin(h) * back, z + Math.cos(h) * back)) back += 50;
          if (run >= 900 && back >= 50 && (!best || run > best.run)) best = { x, z, heading: h, run, level };
        }
        if (best) break;
      }
    }
    return best;
  }

  /** Place the current aircraft for a fresh start near (x, z). */
  placeAircraft(x, z, preferHeading = null) {
    const type = this.plane.type, st = type.start;
    if (st.onWater) {
      const lake = this.findLake(x, z);
      if (lake) {
        const minY = Math.min(...this.plane.fm.probes.map((p) => p.pos.y));
        this.plane.reset(new Vector3(lake.x, lake.level - minY + 0.15, lake.z), lake.heading, 0, 0.15);
        return { pos: new Vector3(lake.x, lake.level + 2, lake.z), heading: lake.heading };
      }
    }
    if (st.overWater) {
      // skim the water: human-powered and ground-effect craft start a few metres over a lake
      const lake = this.findLake(x, z);
      if (lake) {
        this.plane.reset(new Vector3(lake.x, lake.level + st.agl, lake.z), lake.heading, st.speed);
        return { pos: new Vector3(lake.x, lake.level + 2, lake.z), heading: lake.heading };
      }
    }
    const { heading, maxAhead } = preferHeading == null ? this.clearestHeading(x, z) : { heading: preferHeading, maxAhead: -Infinity };
    let maxH = Math.max(this.terrain.heightfield.height(x, z), 0, maxAhead * 0.6);
    for (let d = -600; d < 1200; d += 100) maxH = Math.max(maxH, this.terrain.groundHeight(x - Math.sin(heading) * d, z - Math.cos(heading) * d));
    const agl = st.onWater || st.overWater ? st.fallbackAgl : st.agl;
    const speed = st.onWater ? st.fallbackSpeed : st.speed;
    const pos = new Vector3(x, maxH + agl, z);
    this.plane.reset(pos, heading, speed);
    return { pos, heading };
  }

  spawn() {
    const base = this.terrain.findSpawn(0, 0);
    this.spawnPoint = this.placeAircraft(base.x, base.z);
    this.snapCamera();
  }

  /** Fast travel: start the current aircraft afresh near (x, z). */
  teleport(x, z, heading = null) {
    this.spawnPoint = this.placeAircraft(x, z, heading);
    this.debris.clearFar(this.plane.fm.pos, 3000);
    this.snapCamera();
    this._te = null;
  }

  snapCamera() {
    const fm = this.plane.fm;
    const back = new Vector3(0, 0, 1).applyQuaternion(fm.quat).setY(0).normalize();
    this.rig.pos.copy(fm.pos).addScaledVector(back, this.plane.type.camera.dist * 2).add(new Vector3(0, this.plane.type.camera.height * 2, 0));
  }

  respawn() {
    const fm = this.plane.fm;
    const p = (this.plane.crashed && this.plane.wreckFocus ? this.plane.wreckFocus.pos : fm.pos).clone();
    const heading = Math.atan2(-fm.vel.x, -fm.vel.z) || this.spawnPoint.heading;
    // come back in from behind the wreck so you can see it
    p.x += Math.sin(heading) * 500;
    p.z += Math.cos(heading) * 500;
    this.placeAircraft(p.x, p.z, this.plane.type.start.onWater ? null : heading);
    this.debris.clearFar(this.plane.fm.pos, 3000);
    this.snapCamera();
  }

  // ---------------------------------------------------------------- settings & layers
  applySetting(k, v) {
    if (k === 'quality') {
      const q = QUALITY[v];
      this.quality = q;
      this.pipeline.maxScale = q.maxScale;
      this.pipeline.scale = Math.min(this.pipeline.scale, q.maxScale);
      this.terrain.maxLod = q.lod;
      this.renderer.shadowMap.enabled = q.shadows;
      this.sun.castShadow = q.shadows;
      if (this.sun.shadow.mapSize.x !== q.shadowMap) {
        this.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
        this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
      }
      this.scene.traverse((o) => { if (o.material && !Array.isArray(o.material)) o.material.needsUpdate = true; });
      this.resize();
    }
    if (k === 'fov') this.rig.baseFov = v;
    if (k === 'shake') this.rig.shakeScale = v ? 1 : 0;
    if (k === 'master' || k === 'music' || k === 'sfx') this.audio.setVolumes({ [k]: v });
    if (k === 'invertPitch') this.input.invert = v;
    if (k === 'cards') this.cardsOn = v;
    if (k === 'lang') { setLang(v); const b = this.hud.$('hLang'); b.textContent = v === 'zh' ? 'English' : '中文'; b.lang = v === 'zh' ? 'en' : 'zh-CN'; }
    if (k === 'structure') { this.plane.fm.structure.mode = v; if (v !== 'off' && this.state === 'playing') this.hud.cards.trigger('structure'); }
    if (k === 'fcsModel') this.plane.fm.fcs.setModel(v);
    if (k === 'turbulence') this.world.air.turbulence = v ? 1 : 0;
    if (k === 'aeroelastic') { this.plane.fm.elastic.on = v; if (v && this.state === 'playing') this.hud.cards.trigger('aeroelastic'); }
    if (k === 'hud') {
      // The first time anyone opens the instruments is the reveal: animate it, explain it, unlock the X-29.
      const reveal = v === 'pro' && !this.settings.get('discovered') && this.state === 'playing';
      this.hud.setMode(v, { reveal });
      if (reveal) {
        this.settings.set('discovered', true);
        this.hud.refreshPicker(this.plane.type.id);
        setTimeout(() => this.hud.cards.trigger('reveal'), 900);
      }
    }
  }

  toggleInstruments() {
    if (this.state !== 'playing') return;
    this.settings.set('hud', this.settings.get('hud') === 'pro' ? 'simple' : 'pro');
  }

  openMap() {
    if (this.map.isOpen) { this.map.close(); return; }
    if (this.state !== 'playing') return;
    this.state = 'paused'; this.audio.setPaused(true);
    const fm = this.plane.fm;
    this.map.open({ x: fm.pos.x, z: fm.pos.z, heading: Math.atan2(-fm.vel.x, -fm.vel.z) || 0 });
  }

  /** Exploration: name the country you fly into, tick new landforms and landmarks off the list. */
  explore(dt) {
    if ((this._exploreTick = (this._exploreTick ?? 0) - dt) > 0 || this.plane.crashed) return;
    this._exploreTick = 0.8;
    const p = this.plane.fm.pos, hf = this.terrain.heightfield;
    const reg = hf.regionAt(p.x, p.z);
    if (reg.weight > 0.62 && reg.land.id !== this._region) {
      const first = this._region == null;
      this._region = reg.land.id;
      const found = new Set(this.settings.get('landforms').split(',').filter(Boolean));
      if (!found.has(reg.land.id)) {
        found.add(reg.land.id);
        this.settings.set('landforms', [...found].join(','));
        this.plane.score += 200;
        this.hud.toast(Tf`新地貌：${both(reg.land.zh, reg.land.en)} · ${found.size} / ${LANDFORMS.length}`, 'good');
        this.audio.chime();
      } else if (!first) this.hud.toast(both(reg.land.zh, reg.land.en, ' · '), 'info');
    }
    const seen = (this._seenMarks ??= new Set());
    for (const lm of this.landmarks ?? []) {
      const k = `${Math.round(lm.x)},${Math.round(lm.z)}`;
      if (seen.has(k) || Math.hypot(lm.x - p.x, lm.z - p.z) > Math.min(lm.R, 1600) + 500) continue;
      seen.add(k);
      this.plane.score += 300;
      this.hud.toast(Tf`地标：${both(lm.zh, lm.en)}${lm.top > 300 ? ` · ${Math.round(lm.top)} m` : ''}`, 'good');
      this.audio.chime();
    }
  }

  openMenu(view) {
    if (this.state === 'playing') { this.state = 'paused'; this.audio.setPaused(true); this.menu.open(view); }
  }

  setLaw(law) {
    this.plane.fm.fcs.setLaw(law);
    this.hud.toast(`Control law: ${law}`, law === 'NORMAL' ? 'info' : law === 'SAS' ? 'warn' : 'bad');
    this.hud.cards.trigger('law_' + law);
    this.syncFcsPanel();
  }

  // ---------------------------------------------------------------- flight-control workbench
  /** Install a control design (aircraft/fcsDesigns.js) on the aircraft. It acts in the NORMAL law. */
  setFcsDesign(design, presetId, quiet = false) {
    const fcs = this.plane.fm.fcs;
    fcs.setDesign(design);
    this.fcsPresetId = presetId;
    if (presetId === 'custom') this.fcsCustom = fcs.design;
    if (!quiet) {
      this.settings.set('fcsPreset', presetId);
      if (presetId === 'custom') this.settings.set('fcsCustom', encodeDesign(fcs.design));       // your own design survives a reload
      else if (this.state === 'playing') this.hud.toast(Tf`飞控：${presetById(presetId).name}`, 'info');
      if (fcs.design.plant.delay >= 0.12) this.hud.cards.trigger('pio');
    }
    this.syncFcsPanel();
    this.queueBench();
  }

  syncFcsPanel() {
    const fm = this.plane.fm, f = fm.fcs;
    this._fcsSeen = f.law + (f.degraded ?? '');
    this.fcsPanel?.sync({
      design: f.design, presetId: this.fcsPresetId, law: f.law, model: this.settings.get('fcsModel'), fcs: f,
      typeName: this.plane.type.name ?? this.plane.type.id, custom: this.fcsCustom ?? null, degraded: f.degraded,
      unstable: (fm.trimInfo?.margin ?? 1) < 0,
    });
  }

  /** A second aircraft flying another design on the same stick inputs (null = off). */
  setGhost(id) {
    this.ghostId = id || null;
    if (this.ghostId) this.ghost.start(this.plane, presetDesign(this.ghostId), this.settings.get('fcsModel')); else this.ghost.stop();
    this.fcsPanel.setGhost(this.ghostId);
  }

  /** Re-fly the bench test soon (it runs on a clone, a few milliseconds per frame). */
  queueBench(delay = 350) {
    if (!this.fcsPanel?.isOpen || !this.fcsPanel.expanded) return;
    this._benchAt = performance.now() + delay;
  }

  pumpBench() {
    const now = performance.now();
    if (this._benchAt && now >= this._benchAt) {
      this._benchAt = 0;
      const fm = this.plane.fm, speed = Math.max(fm.telemetry.airspeed, 0.9 * fm.type.trimSpeed);
      this._bench = benchRun(fm.type, fm.fcs.design, { speed, alt: fm.pos.y, model: this.settings.get('fcsModel'), cgShift: fm.cgShift }, 16);
      this.fcsPanel.benchBusy(speed);
    }
    if (!this._bench) return;
    let r;
    do { r = this._bench.next(); } while (!r.done && performance.now() - now < 5);
    if (r.done) { this._bench = null; this.fcsPanel.showBench(r.value); }
  }

  /** Teach at the moment it happens: each card fires once, the first time its event occurs. */
  checkCards() {
    const fm = this.plane.fm, t = fm.telemetry, c = this.hud.cards, type = this.plane.type;
    if (this.plane.crashed || this.state !== 'playing') return;
    if (this.settings.get('hud') !== 'pro' || !this.cardsOn) { this.toyHints(); return; }
    const since = this.time - (this._typeTime ?? 0);
    if (since > 5) c.trigger(type.id === 'x29' ? 'x29' : 'law_NORMAL');
    if (type.id === 'x29' && since > 35) c.trigger('fsw');
    if (t.stall) c.trigger('stall');
    if (fm.fcs.protect.alpha) c.trigger('alphaLimit');
    if (fm.fcs.protect.g) c.trigger('gLimit');
    if (fm.fcs.protect.bank) c.trigger('bank');
    const sp = fm.speeds(1);
    if (!t.onGround && t.agl > 40 && t.airspeed < sp.vmd * 0.85 && t.ps < -1 && fm.engine.kind !== 'none') c.trigger('backside');
    const air = this.world.air.last;
    if (air.thermal > 1.2 && !t.onGround) c.trigger('thermal');
    if (air.wave > 1.5 && !t.onGround) c.trigger('wave');
    if (air.rotor > 2.2 && !t.onGround) c.trigger('rotor');
    if (air.ridge > 1.6 && !t.onGround && t.agl < 500) c.trigger('ridge');
    const gnd = fm.pos.y - t.agl;
    if (gnd > 1000 && t.agl < 600 && since > 8) c.trigger('densityAlt', { alt: Math.round(gnd / 10) * 10, pct: Math.round(100 * isa(gnd).rho / 1.225) });
    if (t.mach > (type.mcrit ?? 0.72)) c.trigger('transonic');
    if (!t.onGround && !t.inWater && t.agl < 5 && t.airspeed > 20) c.trigger('groundEffect');
    if (fm.prop?.dir && !t.onGround && since > 6 && fm.controls.throttle > 0.85 && t.airspeed < 1.5 * sp.vs) c.trigger('propeller');
    if (t.gust > 1.3 && !t.onGround) c.trigger('turbulence');
    if (t.authority < 0.7) c.trigger('hinge');
    if (!t.onGround && fm.unsteady && fm.surfaces.some((s) => s.isWing && Math.abs(s.alpha) > s.stall + 0.04 && s.sep < 0.4)) c.trigger('dynStall');
    if (fm.engine.kind === 'jet' && fm.controls.throttle - fm.spool > 0.35) c.trigger('spool');
    if (since > 45 && Math.abs(t.ps) > 4) c.trigger('ps');
    if (this.warnings.departure) c.trigger('departure');
    if (fm.fcs.recovering) c.trigger('recovery');
    if (fm.fcs.rocking) c.trigger('deepStall');
    if (fm.structure.mode === 'fatigue' && fm.structure.maxFatigue > 0.2) c.trigger('fatigue');
    if (type.id === 'glider' && Math.abs(fm.controls.roll) > 0.5 && Math.abs(t.slip) > 0.04) c.trigger('adverseYaw');
  }

  /** Toy layer: a few friendly nudges, and a breadcrumb towards the instruments. */
  toyHints() {
    const t = this.plane.fm.telemetry, since = this.time - (this._typeTime ?? 0), seen = (this._hints ??= new Set());
    const once = (id, text, ms) => { if (!seen.has(id)) { seen.add(id); this.hud.hint(text, ms); } };
    if (since > 1 && since < 2) {
      if (this.plane.type.engine.kind === 'none') once('glider' + this._typeTime, '没有发动机：飞到积云下面，找上升的热气流', 6000);
      else if (this.plane.type.start.onWater) once('sea' + this._typeTime, '按住 Shift 加油门，冲出水面', 5000);
      else once('first', '按住 S 抬头，A / D 转弯', 4500);
    }
    // flown as built, without a computer: say so once per type, and how to get one
    const law = this.plane.type.law;
    if (since > 7 && since < 8 && law !== 'NORMAL' && this.plane.fm.fcs.law === law && this.plane.type.id !== 'hangglider') {
      once('law' + this.plane.type.id, law === 'SAS' ? '和真机一样：只有增稳阻尼，没有电传。按 L 切换飞控' : '和真机一样：钢索直连，没有计算机。按 L 换成电传', 6000);
    }
    if (this.time > 40) once('map', '世界很大，有 11 种地貌：按 N 看地图，点哪飞哪', 7000);
    if (this.settings.get('discovered')) return;
    if (t.stall) this._sawStall = true;
    else if (this._sawStall) once('whyStall', '想知道为什么会失速？按 Tab 看完整仪表', 7000);
    if (this.time > 150) once('peek', '右上角的「仪表」，能看到飞机在想什么', 6000);
  }

  selectType(id) {
    const type = byId(id);
    const locked = lockedReason(type, this.settings);
    if (locked) { if (this.settings.get('hud') === 'pro') this.hud.toast(Tf`还没解锁：${locked}`, 'info'); else this.hud.hint(Tf`还没解锁：${locked}`, 3500); return; }
    try { localStorage.setItem('aircraft', type.id); } catch { /* ignore */ }
    this.hud.select(type);
    if (type === this.plane.type && this.state !== 'playing') return;
    const keepPos = this.state === 'playing' && !this.plane.crashed && !type.start.onWater && !type.start.overWater;
    const fm = this.plane.fm;
    const pos = fm.pos.clone(), heading = Math.atan2(-fm.vel.x, -fm.vel.z) || 0;
    this.plane.setType(type);
    this.syncFcsPanel(); this.queueBench();
    this.hud.resetLabSlider();
    this._typeTime = this.time;
    if (keepPos) {
      const ground = Math.max(this.terrain.groundHeight(pos.x, pos.z), 0);
      pos.y = Math.max(pos.y, ground + (type.start.agl ?? 120));   // e.g. the X-29 starts at test-range altitude
      this.plane.reset(pos, heading, type.start.speed);
    } else {
      this.spawnPoint = this.placeAircraft(pos.x, pos.z);
    }
    this.snapCamera();
    if (this.state === 'playing') this.hud.toast(`${type.name} — ${type.tagline}`, 'info');
    this._te = null;
  }

  start() {
    if (this.state === 'loading') return;
    this.audio.init();
    this.audio.playMusic(this.seasons.current.music);
    this.hud.hideStart();
    this.state = 'playing';
  }

  makeForceArrows() {
    for (const a of this.forceArrows ?? []) this.scene.remove(a);
    this._arrowType = this.plane.type;
    this.forceArrows = this.plane.fm.surfaces.map((s) => new ArrowHelper(new Vector3(0, 1, 0), new Vector3(), 1,
      s.part.startsWith('wing') ? 0x6dff8a : s.part === 'hstab' ? 0x66b3ff : 0xffd34d, 0.8, 0.5));
    this.forceArrows.push(new ArrowHelper(new Vector3(0, 0, -1), new Vector3(), 1, 0xff8a3d, 0.8, 0.5));
    this.forceArrows.push(new ArrowHelper(new Vector3(0, -1, 0), new Vector3(), 1, 0xffffff, 0.8, 0.5));
    this.cgMarker ??= new Mesh(new SphereGeometry(0.3, 12, 8), new MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    this.forceArrows.push(this.cgMarker);
    for (const a of this.forceArrows) { a.visible = false; a.renderOrder = 20; this.scene.add(a); }
    this.showForces ??= false;
  }

  updateForceArrows() {
    if (this._arrowType !== this.plane.type) this.makeForceArrows();
    const show = this.showForces && !this.plane.crashed;
    for (const a of this.forceArrows) a.visible = show;
    if (!show) return;
    const fm = this.plane.fm, scale = 1 / 450;
    const p = new Vector3(), d = new Vector3();
    fm.surfaces.forEach((s, i) => {
      const a = this.forceArrows[i];
      a.visible = fm.parts[s.part].attached;
      fm.toWorld(s.pos, p);
      const len = s.force.length() * scale;
      a.position.copy(p);
      if (len > 0.01) a.setDirection(d.copy(s.force).normalize());
      a.setLength(Math.max(0.2, len), Math.min(1.2, len * 0.3 + 0.3), 0.5);
      a.setColor(s.stalled ? 0xff3b3b : (s.part.startsWith('wing') ? 0x6dff8a : s.part === 'hstab' ? 0x66b3ff : 0xffd34d));
    });
    const thrust = this.forceArrows[fm.surfaces.length];
    fm.toWorld(new Vector3(0, 0.2, -3.2), p);
    thrust.position.copy(p);
    thrust.setDirection(d.set(0, 0, -1).applyQuaternion(fm.quat));
    thrust.setLength(Math.max(0.2, fm.telemetry.thrust * scale), 0.8, 0.5);
    const grav = this.forceArrows[fm.surfaces.length + 1];
    grav.position.copy(fm.pos);
    grav.setLength(fm.mass * PHYSICS.gravity * scale, 0.8, 0.5);
    this.cgMarker.position.copy(fm.pos);
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    const pr = Math.min(devicePixelRatio || 1, this.quality?.pixelRatio ?? 1.5);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.pipeline.setSize(w, h, pr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  handleActions() {
    this.input.pollPad();
    if (this.plane.crashed && this.input.wheel) { this.rig.director.zoom(this.input.wheel, this.plane); this.input.wheel = 0; }   // the wheel is the throttle in flight and the zoom over a wreck
    for (const a of this.input.takeActions()) {
      if (this.map.isOpen) { if (a === 'map' || a === 'menu') this.map.close(); continue; }
      if (this.menu.isOpen) { if (a === 'menu') this.menu.close(); continue; }
      if (a === 'menu' || a === 'help') { this.openMenu(a === 'help' ? 'controls' : 'main'); continue; }
      if (a === 'instruments') { this.toggleInstruments(); continue; }
      if (a === 'map') { this.openMap(); continue; }
      if (a === 'bench') { this.fcsPanel.toggle(); continue; }
      if (a === 'trim') {
        const f = this.plane.fm.fcs;
        if (f.design.pitch.speedStab && f.law === 'NORMAL') f.setTrim(); else if (this.state === 'playing') this.hud.hint('这套飞控不用配平：它没有速度稳定性（Boeing 风格才需要）', 3500);
        continue;
      }
      // (the control law is not in this list: some aircraft fly as built, without a computer, and L is how a player gives them one)
      if (['lab', 'forces', 'perf', 'chute', 'mfd'].includes(a) && this.settings.get('hud') !== 'pro') {
        if (this.state === 'playing') this.hud.hint('这个在完整仪表里：先按 Tab', 3000);
        continue;
      }
      if (a === 'camera') {
        // after a crash the key steps through what there is to look at
        if (this.plane.crashed) this.hud.toast(Tf`镜头：${CRASH_SHOTS[this.rig.director.next(this.plane)]}`, 'info');
        else this.hud.toast(`Camera: ${this.rig.next()}`, 'info');
      }
      if (a === 'respawn') this.respawn();
      if (a === 'mute') { this.audio.setMuted(!this.audio.muted); this.hud.toast(this.audio.muted ? 'Muted' : 'Sound on', 'info'); }
      if (a === 'perf') this.hud.togglePerf();
      if (a === 'forces') { this.showForces = !this.showForces; this.hud.toast(this.showForces ? 'Force vectors: green wings · blue tail · yellow fin · orange thrust · red = stalled' : 'Force vectors off', 'info'); }
      if (a === 'season') this.seasons.skip();
      if (a === 'assist') this.setLaw(this.plane.fm.fcs.law === 'NORMAL' ? 'SAS' : this.plane.fm.fcs.law === 'SAS' ? 'DIRECT' : 'NORMAL');
      if (a === 'lab') this.hud.toggleLab();
      if (a === 'mfd') this.hud.nextPage();
      if (a === 'chute' && this.state === 'playing') {
        const r = this.plane.fm.toggleChute();
        if (r === 'none') this.hud.toast('No spin chute on this aircraft · 只有 X-29 装了反尾旋伞', 'info');
        else if (r === 'deployed') { this.hud.toast('Spin chute deployed · 放伞', 'warn'); this.hud.cards.trigger('chute'); }
        else if (r === 'jettisoned') this.hud.toast('Chute jettisoned · 抛伞', 'info');
        else this.hud.toast('Chute already gone · 伞已用掉 (R 重来)', 'bad');
      }
      if (a.startsWith('plane') && AIRCRAFT[Number(a.slice(5)) - 1]) this.selectType(AIRCRAFT[Number(a.slice(5)) - 1].id);
      if (a === 'smoke') { this.plane.smokeOn = !this.plane.smokeOn; this.hud.toast(this.plane.smokeOn ? 'Smoke on' : 'Smoke off', 'info'); }
      if (a === 'invert') { this.settings.set('invertPitch', !this.settings.get('invertPitch')); this.hud.toast(this.input.invert ? '俯仰已反转：W 抬头' : '俯仰正常：S 抬头', 'info'); }
    }
  }

  fixedStep(dt) {
    this.world.here.copy(this.plane.fm.pos);
    this.input.apply(this.plane.fm.input);
    this.plane.fixedUpdate(dt);
    if (this.ghost.active) {
      if (this.ghost.fm.type !== this.plane.type) this.setGhost(this.ghostId); else this.ghost.step(dt, this.plane.fm);
    }
    this.debris.step(dt);
    this.impacts.update(dt);
    if ((this._melt = (this._melt ?? 0) + dt) > 6) { this._melt = 0; this.impacts.melt(); }
  }

  /** The ground itself did something: a slab released, a slope shed its rocks. */
  onImpactNotice(kind, d) {
    if (kind === 'slide') {
      this.audio.burst({ dur: 7, gain: 0.5, f0: 260, f1: 50, type: 'lowpass' });
      this.hud.toast('雪崩！撞击压垮了雪坡', 'bad');
      this.hud.cards.trigger('slide');
      this.hud.shake(0.5);
    } else if (kind === 'slideEnd') {
      this.hud.toast(Tf`雪崩停了：跑了 ${Math.round(d.run)} m，最快 ${Math.round(d.vmax * 3.6)} km/h，${Math.round(d.mass / 1000)} 吨雪`, 'info');
    } else if (kind === 'rockfall') {
      this.audio.burst({ dur: 2.5, gain: 0.35, f0: 500, f1: 80, type: 'lowpass' });
      this.hud.toast('落石！撞松了陡坡上的石头', 'warn');
      this.hud.cards.trigger('slide');
    }
  }

  /** Ground-proximity warning: integrate the current trajectory 4 s ahead. */
  computeWarnings() {
    const fm = this.plane.fm, t = fm.telemetry;
    this.warnings.stall = t.stall && !this.plane.crashed;
    let pull = false;
    if (!this.plane.crashed && !t.onGround && t.vs < -3 && t.airspeed > 30) {
      const p = fm.pos;
      for (let s = 0.5; s <= 4; s += 0.5) {
        const x = p.x + fm.vel.x * s, y = p.y + fm.vel.y * s, z = p.z + fm.vel.z * s;
        const g = Math.max(this.terrain.groundHeight(x, z), this.water.heightAt(x, z));
        if (y < g + 6) { pull = s < 3.5 && t.vs < -4; break; }
      }
    }
    this.warnings.pullUp = pull;
    const fcs = fm.fcs;
    const sm = fm.structure;
    this.warnings.overspeed = !this.plane.crashed && !t.onGround && ((sm.mode !== 'off' && (sm.eas ?? 0) > sm.vne) || t.mach > (fm.type.mmo ?? 9));
    this.warnings.overstress = !this.plane.crashed && sm.mode !== 'off' && sm.worst.r > 0.88;
    this.warnings.departure = !this.plane.crashed && !t.onGround && fcs.law !== 'NORMAL' && (fm.stability?.unstable ?? false)
      && (Math.hypot(t.p, t.q, t.r) > 1.4 || Math.abs(t.aoa) > 0.45);
  }

  frame(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.renderer.info.reset();

    if (this.state === 'loading') {
      const need = (2 * 2 + 1) ** 2;
      const near = [...this.terrain.chunks.values()].length;
      this.hud.setLoading(Math.min(1, near / need));
      if (near >= need) { this.state = 'ready'; this.hud.setLoading(1); }
    }
    this.handleActions();

    const running = this.state === 'playing';
    if (running) {
      this.acc += dt;
      let steps = 0;
      while (this.acc >= FIXED_DT && steps < 10) { this.fixedStep(FIXED_DT); this.acc -= FIXED_DT; steps++; }
      if (steps === 10) this.acc = 0;
      this.time += dt;
      this.seasons.update(dt);
      this.world.air.update(dt);
    }
    const alpha = running ? this.acc / FIXED_DT : 1;
    this.plane.syncVisual(alpha);
    this.ghost.render(alpha);
    this.pumpBench();
    this.touch?.update(this.plane.fm.controls.throttle);
    if ((this._fcsTick = (this._fcsTick ?? 0) - dt) <= 0) {
      this._fcsTick = 0.1;
      const f = this.plane.fm.fcs;
      if (this._fcsSeen !== f.law + (f.degraded ?? '')) this.syncFcsPanel();
      this.fcsPanel.tick(this.plane.fm, this.ghost.active ? this.ghost.sep : null);
      if (f.protect.ovr && Math.abs(this.plane.fm.telemetry.aoa) > 1.0) this.hud.cards.trigger('cobra');
    }
    this.debris.sync();

    // ---- per-frame world updates
    const focus = this.plane.focus(new Vector3());
    const u = this.seasons.uniforms;
    {
      const n = this.orbs.update(running ? dt : 0, this.plane.fm.pos, this.plane.fm.vel, running && !this.plane.crashed);
      if (n > 0) {
        this.plane.fm.fuel = Math.min(100, this.plane.fm.fuel + GAMEPLAY.orbFuel * n);
        this.plane.score += GAMEPLAY.orbScore * n;
        this.plane.orbs += n;
        this.effects.sparkle(this.orbs.lastCollected);
        this.audio.chime();
      }
    }
    this.rig.update(dt, this.plane);
    const cockpit = this.rig.mode === 2 && !this.plane.crashed;
    const pm = this.plane.model;
    if (pm.pilot) pm.pilot.visible = !cockpit;
    if (pm.windshield) pm.windshield.visible = !cockpit;
    this.terrain.pixelAngle.value = 2 * Math.tan(this.camera.fov * Math.PI / 360) / Math.max(1, this.pipeline.resolution.y);
    this.terrain.update(this.camera.position.x, this.camera.position.z, this.plane.fm.telemetry.groundspeed > 100 ? 10 : 6);
    // shadows are drawn around what is being looked at closely: the aircraft while the camera is with it, the camera's own foreground when it stands well back
    const sf = (this._shadowAt ??= new Vector3()).subVectors(focus, this.camera.position), sd = sf.length();
    sf.multiplyScalar(Math.min(sd, 130) / Math.max(sd, 1e-3)).add(this.camera.position);
    this.trees.updateShadowProxy(sf, this.terrain);
    this.trees.flush();
    this.sky.update(this.camera.position);
    this.water.update(this.camera, this.scene.fog);
    if ((this._lakeTick = (this._lakeTick ?? 0) - dt) <= 0) {
      this._lakeTick = 1.5;
      this.landmarks = this.terrain.heightfield.landmarksNear(this.camera.position.x, this.camera.position.z, 45000);
      this.water.setLakes(this.landmarks.filter((lm) => lm.lake).map((lm) => lm.lake), FX_LAYER);
    }
    if ((this._anchorTick = (this._anchorTick ?? 0) - dt) <= 0) {
      this._anchorTick = 1;
      this.cloudAnchors = this.world.air.thermalsNear(this.camera.position.x, this.camera.position.z, 3200)
        .filter((a) => a.w > 1.3).sort((a, b) => b.w - a.w).slice(0, 22)
        .map((a) => { const p = this.world.air.cloudTop(a.t, new Vector3()); return { x: p.x, y: p.y, z: p.z, size: 0.55 + a.w * 0.18 }; });
    }
    const air = this.world.air, hfm = this.terrain.heightfield;
    this.clouds.update(dt, this.camera.position, this.cloudAnchors, (x, z) => hfm.baseAt(x, z));
    this.lens.update(dt, air.lenticulars(this.camera.position.x, this.camera.position.z));
    const cp = this.camera.position;
    const volcanoes = (this.landmarks ?? []).filter((lm) => lm.type === 'volcano').sort((a, b) => Math.hypot(a.x - cp.x, a.z - cp.z) - Math.hypot(b.x - cp.x, b.z - cp.z));
    this.plumes.update(running ? dt : 0, volcanoes, Math.cos(u.uWindAz.value) * u.uWindSpeed.value, Math.sin(u.uWindAz.value) * u.uWindSpeed.value);
    this.weather.update(this.camera.position, this.seasons.weatherMix);
    this.effects.update(dt, this.time, this.pipeline, this.scene.fog, this.camera);
    this.water.material.uniforms.tScene.value = this.pipeline.sceneTexture;       // (uniform objects are shared with the lake material)
    this.water.material.uniforms.tDepth.value = this.pipeline.depthTexture;
    this.water.material.uniforms.uResolution.value.copy(this.pipeline.resolution);

    // lighting follows the season
    this.scene.fog.color.copy(u.uHorizon.value);
    this.scene.fog.density = u.uFog.value;                                          // sea-level haze; it thins with height by itself (Haze.js)
    this.scene.fog.local = hazeLocal(u.uFog.value, this.camera.position.y);
    this.hemi.color.copy(u.uHemiSky.value);
    this.hemi.groundColor.copy(u.uHemiGround.value);
    this.hemi.intensity = u.uHemiIntensity.value;
    this.sun.color.copy(u.uSun.value);
    this.sun.intensity = u.uSunIntensity.value;
    this.sun.target.position.copy(this._shadowAt);
    this.sun.position.copy(this._shadowAt).addScaledVector(u.uSunDir.value, 700);

    this.computeWarnings();
    // Small-perturbation analysis only means something near trim: freeze it outside the envelope.
    const ft = this.plane.fm.telemetry, inEnv = Math.abs(ft.aoa) < 0.45 && Math.abs(ft.slip) < 0.25 && !this.plane.fm.fcs.recovering;
    if ((this._stabTick = (this._stabTick ?? 0) - dt) <= 0 && !this.plane.crashed && inEnv) { this._stabTick = 0.2; this.plane.fm.analyze(); }
    this.checkCards();
    if (running) this.explore(dt);
    const fm = this.plane.fm;
    // Total-energy variometer: climb rate + rate of change of kinetic energy height (v²/2g),
    // so pulling up ("stick thermals") doesn't fool you — only real rising air beeps.
    const ke = (fm.telemetry.airspeed ** 2) / (2 * PHYSICS.gravity);
    const teNow = fm.pos.y + ke;
    if (this._te != null && dt > 0) this.teRate = (this.teRate ?? 0) * 0.85 + ((teNow - this._te) / dt) * 0.15;
    this._te = teNow;
    const vario = this.plane.type.engine.kind === 'none' && running ? this.teRate ?? 0 : null;
    this.audio.update(fm, this.plane.crashed, this.warnings, this.time, vario);
    if (running && !this.plane.crashed) {
      // the airframe talks before it breaks: groans past ~85 % of what a surface can take, buzz in flutter
      this._creakT = (this._creakT ?? 0) - dt;
      const r = fm.structure.worst.r;
      if (fm.structure.mode !== 'off' && r > 0.85 && this._creakT <= 0) { this.audio.creak(Math.min(1.6, (r - 0.8) * 4)); this._creakT = 0.2 + Math.random() * 0.5 / r; }
      if (fm.structure.flutter > 0 && this._creakT <= 0.15) { this.audio.buzz(fm.structure.flutter); this.rig.shake(0.05 + fm.structure.flutter * 0.08); this._creakT = 0.12; }
    }
    this.pipeline.compositeMat.uniforms.uDamage.value = this.plane.crashed ? 0 :
      (fm.parts.engine ? Math.max(0, 1 - (fm.parts.engine.attached ? fm.parts.engine.health / fm.parts.engine.maxHealth : 0) * 1.3) * 0.6 : 0) + (this.warnings.pullUp ? 0.4 : 0);
    this.updateForceArrows();
    this.hud.update({ plane: this.plane, camera: this.camera, seasons: this.seasons, warnings: this.warnings, camName: CAMERA_MODES[this.rig.mode], dt });

    if (this.debugCam) { this.camera.position.fromArray(this.debugCam.pos); this.camera.lookAt(...this.debugCam.look); }   // tools: look at a spot from a fixed place
    this.pipeline.render(this.scene, this.camera);
    this.pipeline.adapt(dt * 1000);

    this.fps = this.fps * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
    if ((this._perfTick = (this._perfTick ?? 0) + 1) % 15 === 0) {
      const i = this.renderer.info;
      this.hud.updatePerf({
        fps: this.fps.toFixed(0), 'draw calls': i.render.calls, triangles: (i.render.triangles / 1000).toFixed(0) + 'k',
        'render scale': this.pipeline.scale.toFixed(2), chunks: this.terrain.loadedCount, trees: this.trees.count,
        'chunk gen': this.terrain.stats.genMs.toFixed(0) + ' ms (worker)', debris: this.debris.count,
        'physics': `${PHYSICS.hz} Hz × ${PHYSICS.substeps}`, 'mass': `${fm.mass.toFixed(0)} kg`,
        'trim': `${(fm.trim).toFixed(3)} · law ${fm.fcs.law}`,
        'TE vario': `${(this.teRate ?? 0).toFixed(1)} m/s`,
      });
    }
  }
}

window.game = new Game(document.getElementById('app'));
