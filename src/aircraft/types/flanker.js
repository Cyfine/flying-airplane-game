import { Mesh, CylinderGeometry, MeshBasicMaterial, AdditiveBlending, Color, Group } from 'three';
import { materials, box, taper, wheel, cone, panel, scaffold, hinge } from '../modelKit.js';

/**
 * Flanker (Su-27 family, with the later ±15° thrust-vectoring nozzles). Big LERX keep vortex
 * lift alive to high α, twin tails, all-moving tailerons, slightly negative static margin.
 * The famous Cobra was first flown on a plain Su-27 WITHOUT vectoring: switch the computer off
 * (L → DIRECT) at ~400 km/h and pull — the nose goes past vertical and comes back by itself,
 * because at very high α the wing's centre of pressure sits behind the CG.
 * The vectoring moment is part of the aero model, so the flight computer's B matrix uses it.
 */
const parts = {
  fuselage: { mass: 11000, center: [0, 0, -0.7], half: [1.4, 1.0, 9.0], health: 400 },
  engine:   { mass: 6000, center: [0, -0.3, 5.5], half: [2.0, 0.8, 4.0], health: 260 },
  wingL:    { mass: 1600, center: [-4.6, 0.1, 2.3], half: [3.2, 0.15, 2.6], health: 200 },
  wingR:    { mass: 1600, center: [4.6, 0.1, 2.3], half: [3.2, 0.15, 2.6], health: 200 },
  hstabL:   { mass: 300, center: [-3.1, -0.25, 9.0], half: [1.8, 0.08, 1.3], health: 120 },
  hstabR:   { mass: 300, center: [3.1, -0.25, 9.0], half: [1.8, 0.08, 1.3], health: 120 },
  vstabL:   { mass: 250, center: [-2.1, 1.8, 8.6], half: [0.1, 1.6, 1.3], health: 120 },
  vstabR:   { mass: 250, center: [2.1, 1.8, 8.6], half: [0.1, 1.6, 1.3], health: 120 },
  gearN:    { mass: 200, center: [0, -1.5, -6.5], half: [0.25, 0.8, 0.4], health: 120 },
  gearL:    { mass: 400, center: [-2.3, -1.6, 2.4], half: [0.35, 0.9, 0.5], health: 140 },
  gearR:    { mass: 400, center: [2.3, -1.6, 2.4], half: [0.35, 0.9, 0.5], health: 140 },
};

export default {
  id: 'flanker',
  name: 'Flanker',
  tagline: 'Thrust vectoring and huge LERX. Computer off and full aft stick at 400 km/h: the Cobra.',
  stats: { speed: 5, agility: 5, stability: 2, glide: 1 },
  parts,
  mac: 5.0,
  mcrit: 0.85,
  mmo: 2.2,
  actuatorRate: 5,
  surfaces: [
    { name: 'wingL', part: 'wingL', pos: [-4.2, 0.1, 1.65], normal: [0, 1, 0], area: 26, aspect: 3.5, cla: 3.6, incidence: 0.01, stall: 0.42, cd0: 0.008, chord: 5.0, mix: { roll: 0.08 } },
    { name: 'wingR', part: 'wingR', pos: [4.2, 0.1, 1.65], normal: [0, 1, 0], area: 26, aspect: 3.5, cla: 3.6, incidence: 0.01, stall: 0.42, cd0: 0.008, chord: 5.0, mix: { roll: -0.08 } },
    { name: 'lerx', part: 'fuselage', pos: [0, 0.1, -3.6], normal: [0, 1, 0], area: 7, aspect: 1.2, cla: 2.2, incidence: 0, stall: 0.85, cd0: 0.004, chord: 4.0 },
    { name: 'hstabL', part: 'hstabL', pos: [-3.1, -0.25, 8.8], normal: [0, 1, 0], area: 6.1, aspect: 2.6, cla: 3.4, incidence: 0, stall: 0.42, cd0: 0.008, downwash: true, chord: 2.4, mix: { pitch: -0.34, roll: 0.12 } },
    { name: 'hstabR', part: 'hstabR', pos: [3.1, -0.25, 8.8], normal: [0, 1, 0], area: 6.1, aspect: 2.6, cla: 3.4, incidence: 0, stall: 0.42, cd0: 0.008, downwash: true, chord: 2.4, mix: { pitch: -0.34, roll: -0.12 } },
    { name: 'vstabL', part: 'vstabL', pos: [-2.1, 1.8, 8.6], normal: [1, 0, 0], area: 7.5, aspect: 1.4, cla: 2.8, incidence: 0, stall: 0.42, cd0: 0.008, mix: { yaw: -0.3 } },
    { name: 'vstabR', part: 'vstabR', pos: [2.1, 1.8, 8.6], normal: [1, 0, 0], area: 7.5, aspect: 1.4, cla: 2.8, incidence: 0, stall: 0.42, cd0: 0.008, mix: { yaw: -0.3 } },
  ],
  tvc: { pitch: 0.26, yaw: 0.26, arm: 10.5 },
  probes: [
    { part: 'gearN', kind: 'nose', pos: [0, -2.45, -6.5], steer: 0.5 },
    { part: 'gearL', kind: 'gear', pos: [-2.3, -2.55, 2.6] },
    { part: 'gearR', kind: 'gear', pos: [2.3, -2.55, 2.6] },
    { part: 'fuselage', kind: 'hard', pos: [0, -0.2, -10.8] },
    { part: 'fuselage', kind: 'hard', pos: [0, -1.0, -2.0] },
    { part: 'fuselage', kind: 'hard', pos: [0, 1.2, -5.5] },
    { part: 'engine', kind: 'hard', pos: [0, -1.1, 6.5] },
    { part: 'engine', kind: 'hard', pos: [0, -0.4, 10.6] },
    { part: 'wingL', kind: 'hard', pos: [-7.4, 0.1, 3.6] },
    { part: 'wingR', kind: 'hard', pos: [7.4, 0.1, 3.6] },
    { part: 'vstabL', kind: 'hard', pos: [-2.4, 3.4, 9.6] },
    { part: 'vstabR', kind: 'hard', pos: [2.4, 3.4, 9.6] },
  ],
  engine: { kind: 'jet', dryThrust: 150000, abThrust: 245000, spool: 2.4, idle: 0.06, burnFull: 0.3, burnIdle: 0.04, burnAb: 0.7 },
  bodyDrag: { forward: 1.9, side: 26, vertical: 40, cp: 2.4 },
  trimSpeed: 140,
  maxG: 9,
  vne: 390,
  aeroelastic: { fh: 6, vdRatio: 2.6 },   // torsion/bending ≥ 2.5 keeps the modes apart (flutter); first wing-bending frequency (Hz); torsion stiffness is set by the divergence target
  law: 'NORMAL',     // as built: fly-by-wire
  fbw: { alphaMax: 0.45, pMax: 4.2, kq: 6, kp: 6, kr: 3 },
  start: { speed: 200, agl: 1500 },
  eye: [0, 1.45, -5.6],   // high enough over the nose that none of it comes inside the camera's near plane (tools/cockpit-test.mjs)
  camera: { dist: 36, height: 7.5 },
  wingtips: [[-7.4, 0.1, 4.2], [7.4, 0.1, 4.2]],
  smokePos: [0, 0, 11],
  nozzles: [[-0.95, -0.35, 11.0], [0.95, -0.35, 11.0]],
  engineSmokePos: [0, 0.2, 7],

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const f = g.fuselage;
    f.add(taper(box(1.8, 1.7, 7, m.blue, ...at('fuselage', 0, 0.3, -6.0)), 0.55, 0.6, -0.05, -1));
    f.add(cone(0.55, 2.2, 10, m.white, ...at('fuselage', 0, 0.2, -10.4)));
    f.add(box(2.6, 1.3, 7.5, m.blue, ...at('fuselage', 0, 0, 1.0)));
    const canopy = taper(box(0.9, 0.7, 2.6, m.glass, ...at('fuselage', 0, 1.35, -5.6)), 0.6, 0.6, 0, -1);
    f.add(canopy);
    // LERX: the leading-edge root extensions that keep the vortices (and the lift) at high α
    for (const s of [-1, 1]) f.add(panel([at('fuselage', s * 0.9, 0.25, -7.5), at('fuselage', s * 2.1, 0.12, -0.6), at('fuselage', s * 1.2, 0.2, -0.6)], m.white));
    const e = g.engine;
    e.add(box(4.0, 1.4, 8.5, m.blue, ...at('engine', 0, -0.35, 5.4)));
    // intakes under the LERX
    for (const s of [-1, 1]) e.add(box(1.2, 1.1, 3, m.darkGrey, ...at('engine', s * 1.25, -1.0, 0.2)));
    const burners = [], tvcNozzles = [];
    for (const s of [-1, 1]) {
      const nz = new Group();
      nz.position.set(...at('engine', s * 0.95, -0.35, 9.9));
      nz.add(cone(0.55, 1.2, 10, m.darkGrey, 0, 0, 0.4, false));
      const burner = new Mesh(new CylinderGeometry(0.45, 0.05, 3.4, 10, 1, true), new MeshBasicMaterial({ color: new Color(3.5, 1.6, 0.6), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }));
      burner.rotation.x = -Math.PI / 2; burner.position.set(0, 0, 2.6); burner.layers.set(1);
      nz.add(burner);
      e.add(nz); burners.push(burner); tvcNozzles.push(nz);
    }
    const hinges = [];
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const w = g['wing' + side];
      w.add(panel([at('wing' + side, s * 1.3, 0.1, -0.6), at('wing' + side, s * 7.4, 0.1, 3.3), at('wing' + side, s * 7.4, 0.1, 4.5), at('wing' + side, s * 1.3, 0.1, 5.2)], m.blue));
      w.add(box(0.15, 0.15, 1.2, m.white, ...at('wing' + side, s * 7.45, 0.1, 3.9)));
      const h = hinge(w, at('wing' + side, s * 5.0, 0.1, 4.6), 'x', { roll: s * 0.4 });
      h.obj.add(box(2.6, 0.08, 0.5, m.white, 0, 0, 0.2));
      hinges.push(h);
      // all-moving taileron: the whole slab is the hinge
      const t = hinge(g['hstab' + side], at('hstab' + side, s * 1.7, -0.25, 8.6), 'x', { pitch: -0.5, roll: s * 0.25 });
      t.obj.add(panel([[-s * 1.5, 0, -1.2], [s * 2.0, 0, 0.6], [s * 2.0, 0, 1.5], [-s * 1.5, 0, 1.6]], m.blue));
      hinges.push(t);
      g['vstab' + side].add(panel([at('vstab' + side, s * 2.1, 0.2, 7.3), at('vstab' + side, s * 2.1, 3.4, 9.3), at('vstab' + side, s * 2.1, 3.4, 10.0), at('vstab' + side, s * 2.1, 0.2, 10.0)], m.white));
      const r = hinge(g['vstab' + side], at('vstab' + side, s * 2.1, 1.8, 9.85), 'y', { yaw: -0.5 });
      r.obj.add(box(0.06, 2.6, 0.4, m.navy, 0, 0, 0.2));
      hinges.push(r);
    }
    g.gearN.add(box(0.16, 1.0, 0.16, m.dark, ...at('gearN', 0, 0, 0)), wheel(0.32, 0.25, m.dark, ...at('gearN', 0, -0.6, 0)));
    for (const [side, s] of [['L', -1], ['R', 1]]) g['gear' + side].add(box(0.2, 1.1, 0.2, m.dark, ...at('gear' + side, 0, 0, 0)), wheel(0.48, 0.3, m.dark, ...at('gear' + side, s * 0.1, -0.7, 0.2)));
    return { root, parts: g, hinges, windshield: canopy, burners, tvcNozzles };
  },
};
