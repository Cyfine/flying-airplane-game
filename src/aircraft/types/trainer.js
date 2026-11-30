import { materials, box, taper, wheel, cone, propeller, pilot, scaffold, hinge } from '../modelKit.js';

/** The Aviator: forgiving taildragger trainer. Positive static margin ~15 % MAC. */
const DIH = 0.07;
const parts = {
  fuselage: { mass: 430, center: [0, 0.25, 0.9], half: [0.8, 0.85, 2.6], health: 160 },
  engine:   { mass: 240, center: [0, 0.15, -2.15], half: [0.8, 0.8, 0.55], health: 100 },
  wingL:    { mass: 70, center: [-3.0, 0.15, 0.15], half: [2.4, 0.09, 0.85], health: 100 },
  wingR:    { mass: 70, center: [3.0, 0.15, 0.15], half: [2.4, 0.09, 0.85], health: 100 },
  hstab:    { mass: 24, center: [0, 0.45, 4.1], half: [1.7, 0.06, 0.5], health: 70 },
  vstab:    { mass: 14, center: [0, 1.15, 4.15], half: [0.06, 0.7, 0.55], health: 70 },
  gearL:    { mass: 16, center: [-1.05, -0.95, -1.35], half: [0.2, 0.55, 0.32], health: 80 },
  gearR:    { mass: 16, center: [1.05, -0.95, -1.35], half: [0.2, 0.55, 0.32], health: 80 },
};

export default {
  id: 'trainer',
  name: 'Aviator',
  tagline: 'The little red one. Stable, honest, forgiving.',
  stats: { speed: 2, agility: 2, stability: 5, glide: 2 },
  parts,
  mac: 1.7,
  surfaces: [
    { name: 'wingL', part: 'wingL', pos: [-2.6, 0.15, -0.28], normal: [Math.sin(DIH), Math.cos(DIH), 0], area: 8.0, aspect: 7, cla: 4.8, incidence: 0.035, stall: 0.27, cd0: 0.011, mix: { roll: 0.075 } },
    { name: 'wingR', part: 'wingR', pos: [2.6, 0.15, -0.28], normal: [-Math.sin(DIH), Math.cos(DIH), 0], area: 8.0, aspect: 7, cla: 4.8, incidence: 0.035, stall: 0.27, cd0: 0.011, mix: { roll: -0.075 } },
    { name: 'hstab', part: 'hstab', pos: [0, 0.45, 4.0], normal: [0, 1, 0], area: 3.8, aspect: 4.5, cla: 3.8, incidence: 0, stall: 0.33, cd0: 0.01, downwash: true, mix: { pitch: -0.17 } },
    { name: 'vstab', part: 'vstab', pos: [0, 1.15, 4.1], normal: [1, 0, 0], area: 1.6, aspect: 2.2, cla: 3.0, incidence: 0, stall: 0.38, cd0: 0.01, mix: { yaw: -0.3 } },
  ],
  probes: [
    { part: 'gearL', kind: 'gear', pos: [-1.05, -1.6, -1.35] },
    { part: 'gearR', kind: 'gear', pos: [1.05, -1.6, -1.35] },
    { part: 'fuselage', kind: 'tail', pos: [0, -0.45, 4.3], steer: -0.3 },
    { part: 'engine', kind: 'hard', pos: [0, 0.15, -3.05], prop: true },
    { part: 'engine', kind: 'hard', pos: [0, -0.65, -2.2] },
    { part: 'fuselage', kind: 'hard', pos: [0, -0.62, -0.6] },
    { part: 'fuselage', kind: 'hard', pos: [0, -0.4, 2.4] },
    { part: 'fuselage', kind: 'hard', pos: [0, 1.25, -0.4] },
    { part: 'wingL', kind: 'hard', pos: [-5.35, 0.25, 0.15] },
    { part: 'wingR', kind: 'hard', pos: [5.35, 0.25, 0.15] },
    { part: 'wingL', kind: 'hard', pos: [-2.6, 0.1, 0.15] },
    { part: 'wingR', kind: 'hard', pos: [2.6, 0.1, 0.15] },
    { part: 'hstab', kind: 'hard', pos: [-1.7, 0.45, 4.1] },
    { part: 'hstab', kind: 'hard', pos: [1.7, 0.45, 4.1] },
    { part: 'vstab', kind: 'hard', pos: [0, 1.85, 4.3] },
  ],
  engine: { kind: 'prop', propD: 1.9, propFx: 0.4, maxThrust: 7600, vZeroThrust: 150, idleRpm: 700, maxRpm: 2700, burnFull: 0.55, burnIdle: 0.06 },
  bodyDrag: { forward: 0.42, side: 2.2, vertical: 3.0 },
  trimSpeed: 52,
  maxG: 4.5,
  vne: 100,   // never-exceed speed (m/s): flutter beyond
  aeroelastic: { fh: 5 },   // first wing-bending frequency (Hz); torsion stiffness is set by the divergence target
  law: 'NORMAL',
  fbw: { pMax: 1.9 },
  start: { speed: 58, agl: 160 },
  eye: [0, 1.68, 0.15],
  camera: { dist: 15, height: 3.6 },
  wingtips: [[-5.3, 0.2, 0.9], [5.3, 0.2, 0.9]],
  smokePos: [0, 0.3, 4.6],
  engineSmokePos: [0, 0.6, -2.0],

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const fus = g.fuselage;
    fus.add(box(1.6, 1.5, 2.8, m.red, ...at('fuselage', 0, 0.2, -0.3)));
    fus.add(taper(box(1.2, 1.15, 3.6, m.red, ...at('fuselage', 0, 0.3, 2.9)), 0.45, 0.4, 0.35));
    fus.add(box(1.66, 0.22, 2.9, m.white, ...at('fuselage', 0, -0.25, -0.3)));
    const windshield = box(1.3, 0.62, 0.1, m.glass, ...at('fuselage', 0, 1.18, -1.0));
    fus.add(windshield);
    const p = pilot(m);
    p.pilot.position.set(...at('fuselage', 0, 1.15, -0.1));
    fus.add(p.pilot);
    fus.add(wheel(0.16, 0.12, m.dark, ...at('fuselage', 0, -0.3, 4.3)));
    fus.add(box(0.08, 0.4, 0.08, m.dark, ...at('fuselage', 0, -0.05, 4.3)));

    const eng = g.engine;
    eng.add(box(1.6, 1.6, 1.0, m.white, ...at('engine', 0, 0.2, -2.15)));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      eng.add(box(0.22, 0.22, 0.6, m.dark, ...at('engine', Math.cos(a) * 0.82, 0.2 + Math.sin(a) * 0.82, -2.2)));
    }
    eng.add(cone(0.32, 0.7, 8, m.red, ...at('engine', 0, 0.2, -2.95)));
    const { prop, disc } = propeller(m);
    prop.position.set(...at('engine', 0, 0.2, -2.8));
    disc.position.set(...at('engine', 0, 0.2, -2.82));
    eng.add(prop, disc);

    const hinges = [];
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const w = g['wing' + side];
      w.add(box(4.8, 0.18, 1.7, m.red, ...at('wing' + side, s * 3.0, 0.15, 0.15)));
      w.add(box(0.5, 0.2, 1.72, m.white, ...at('wing' + side, s * 5.15, 0.15, 0.15)));
      const h = hinge(w, at('wing' + side, s * 4.0, 0.15, 1.0), 'x', { roll: s * 0.45 });
      h.obj.add(box(1.8, 0.1, 0.4, m.white, 0, 0, 0.2));
      hinges.push(h);
    }
    g.hstab.add(box(3.4, 0.12, 0.8, m.white, ...at('hstab', 0, 0.45, 4.0)));
    const el = hinge(g.hstab, at('hstab', 0, 0.45, 4.4), 'x', { pitch: -0.5 });
    el.obj.add(box(3.0, 0.08, 0.35, m.red, 0, 0, 0.17));
    g.vstab.add(box(0.12, 1.4, 1.0, m.red, ...at('vstab', 0, 1.15, 4.05)));
    const ru = hinge(g.vstab, at('vstab', 0, 1.1, 4.55), 'y', { yaw: -0.5 });
    ru.obj.add(box(0.08, 1.2, 0.35, m.white, 0, 0, 0.17));
    hinges.push(el, ru);

    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const strut = box(0.14, 1.05, 0.18, m.white, 0, 0.12, 0);
      strut.rotation.z = s * 0.2;
      g['gear' + side].add(strut, wheel(0.33, 0.22, m.dark, s * 0.08, -0.32, 0));
    }
    return { root, parts: g, prop, disc, hinges, pilot: p.pilot, pilotHair: p.hair, windshield };
  },
};
