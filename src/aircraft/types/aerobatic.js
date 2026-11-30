import { materials, box, taper, wheel, cone, propeller, pilot, scaffold, hinge } from '../modelKit.js';

/**
 * Aerobatic monoplane: symmetric airfoil (zero incidence — flies inverted as well as upright),
 * huge ailerons (~400°/s roll), 315 hp on 760 kg (static thrust close to its weight), and a
 * deliberately small static margin (~7 % MAC): responsive, twitchy, and the stall
 * breaks sharply into a spin. Assist starts OFF.
 */
const parts = {
  fuselage: { mass: 392, center: [0, 0.2, 0.9], half: [0.6, 0.7, 2.4], health: 150 },
  engine:   { mass: 228, center: [0, 0.15, -1.9], half: [0.6, 0.6, 0.5], health: 100 },
  wingL:    { mass: 45, center: [-2.1, -0.2, 0.0], half: [1.7, 0.1, 0.75], health: 110 },
  wingR:    { mass: 45, center: [2.1, -0.2, 0.0], half: [1.7, 0.1, 0.75], health: 110 },
  hstab:    { mass: 18, center: [0, 0.35, 3.3], half: [1.4, 0.05, 0.45], health: 70 },
  vstab:    { mass: 10, center: [0, 0.95, 3.4], half: [0.05, 0.6, 0.45], health: 70 },
  gearL:    { mass: 12, center: [-0.95, -0.85, -1.1], half: [0.15, 0.45, 0.25], health: 80 },
  gearR:    { mass: 12, center: [0.95, -0.85, -1.1], half: [0.15, 0.45, 0.25], health: 80 },
};

export default {
  id: 'aerobatic',
  name: 'Extra',
  tagline: 'Symmetric wing, 400°/s roll, 315 hp on 760 kg. Barely stable — by design.',
  stats: { speed: 4, agility: 5, stability: 1, glide: 2 },
  parts,
  mac: 1.5,
  surfaces: [
    { name: 'wingL', part: 'wingL', pos: [-1.9, -0.2, -0.38], normal: [0, 1, 0], area: 5.0, aspect: 5.5, cla: 4.6, incidence: 0, stall: 0.3, cd0: 0.009, mix: { roll: 0.15 } },
    { name: 'wingR', part: 'wingR', pos: [1.9, -0.2, -0.38], normal: [0, 1, 0], area: 5.0, aspect: 5.5, cla: 4.6, incidence: 0, stall: 0.3, cd0: 0.009, mix: { roll: -0.15 } },
    { name: 'hstab', part: 'hstab', pos: [0, 0.35, 3.2], normal: [0, 1, 0], area: 3.6, aspect: 3.8, cla: 3.8, incidence: 0, stall: 0.35, cd0: 0.008, downwash: true, mix: { pitch: -0.3 } },
    { name: 'vstab', part: 'vstab', pos: [0, 0.95, 3.4], normal: [1, 0, 0], area: 1.5, aspect: 1.8, cla: 3.0, incidence: 0, stall: 0.4, cd0: 0.01, mix: { yaw: -0.42 } },
  ],
  probes: [
    { part: 'gearL', kind: 'gear', pos: [-0.95, -1.45, -1.1] },
    { part: 'gearR', kind: 'gear', pos: [0.95, -1.45, -1.1] },
    { part: 'fuselage', kind: 'tail', pos: [0, -0.3, 3.6], steer: -0.3 },
    { part: 'engine', kind: 'hard', pos: [0, 0.15, -2.75], prop: true },
    { part: 'engine', kind: 'hard', pos: [0, -0.5, -1.9] },
    { part: 'fuselage', kind: 'hard', pos: [0, -0.5, 0.3] },
    { part: 'fuselage', kind: 'hard', pos: [0, 1.1, -0.2] },
    { part: 'wingL', kind: 'hard', pos: [-3.8, -0.15, 0] },
    { part: 'wingR', kind: 'hard', pos: [3.8, -0.15, 0] },
    { part: 'hstab', kind: 'hard', pos: [-1.4, 0.35, 3.3] },
    { part: 'hstab', kind: 'hard', pos: [1.4, 0.35, 3.3] },
    { part: 'vstab', kind: 'hard', pos: [0, 1.6, 3.6] },
  ],
  engine: { kind: 'prop', propD: 2.0, power: 235000, idleRpm: 800, maxRpm: 2700, burnFull: 0.8, burnIdle: 0.08 },   // 315 hp through a 2 m propeller
  bodyDrag: { forward: 0.15, side: 1.8, vertical: 2.4 },
  trimSpeed: 60,
  maxG: 8,
  manual: { vFull: 80 },     // cables and spades: full travel up to about V_A, heavier beyond
  vne: 113,   // never-exceed speed (m/s): flutter beyond
  aeroelastic: { fh: 7 },   // first wing-bending frequency (Hz); torsion stiffness is set by the divergence target
  law: 'DIRECT',
  fbw: { pMax: 6, kp: 9, kq: 7 },
  start: { speed: 65, agl: 220 },
  eye: [0, 1.45, 0.25],
  camera: { dist: 12, height: 3.0 },
  wingtips: [[-3.8, -0.15, 0.4], [3.8, -0.15, 0.4]],
  smokePos: [0, 0.2, 3.9],
  engineSmokePos: [0, 0.5, -1.8],

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const f = g.fuselage;
    f.add(box(1.25, 1.25, 2.0, m.yellow, ...at('fuselage', 0, 0.15, -0.5)));
    f.add(taper(box(1.0, 1.0, 3.6, m.yellow, ...at('fuselage', 0, 0.2, 2.1)), 0.35, 0.45, 0.2));
    f.add(box(1.28, 0.25, 2.02, m.red, ...at('fuselage', 0, -0.25, -0.5)));
    f.add(taper(box(0.5, 0.18, 3.2, m.red, ...at('fuselage', 0, 0.75, 1.6)), 0.5, 1, -0.05));
    const canopy = taper(box(0.8, 0.5, 1.3, m.glass, ...at('fuselage', 0, 0.95, -0.2)), 0.7, 0.6, -0.1);
    f.add(canopy);
    const p = pilot(m);
    p.pilot.position.set(...at('fuselage', 0, 0.95, 0.0));
    f.add(p.pilot);
    f.add(wheel(0.13, 0.1, m.dark, ...at('fuselage', 0, -0.2, 3.6)));

    const e = g.engine;
    e.add(taper(box(1.25, 1.2, 1.0, m.red, ...at('engine', 0, 0.15, -1.9)), 1, 1, 0, 1));
    e.add(cone(0.35, 0.6, 8, m.white, ...at('engine', 0, 0.15, -2.65)));
    const { prop, disc } = propeller(m, 1.0);
    prop.position.set(...at('engine', 0, 0.15, -2.5));
    disc.position.set(...at('engine', 0, 0.15, -2.52));
    e.add(prop, disc);

    const hinges = [];
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const w = g['wing' + side];
      w.add(taper(box(3.4, 0.2, 1.5, m.yellow, ...at('wing' + side, s * 2.1, -0.2, -0.05)), 1, 1, 0));
      for (let i = 0; i < 3; i++) w.add(box(0.36, 0.21, 1.52, m.red, ...at('wing' + side, s * (1.0 + i * 0.95), -0.2, -0.05)));  // sunburst stripes
      const h = hinge(w, at('wing' + side, s * 2.2, -0.2, 0.7), 'x', { roll: s * 0.6 });
      h.obj.add(box(2.6, 0.1, 0.35, m.red, 0, 0, 0.17));
      hinges.push(h);
    }
    g.hstab.add(box(2.8, 0.1, 0.7, m.yellow, ...at('hstab', 0, 0.35, 3.15)));
    const el = hinge(g.hstab, at('hstab', 0, 0.35, 3.5), 'x', { pitch: -0.6 });
    el.obj.add(box(2.6, 0.08, 0.35, m.red, 0, 0, 0.17));
    g.vstab.add(box(0.1, 1.2, 0.8, m.yellow, ...at('vstab', 0, 0.95, 3.3)));
    const ru = hinge(g.vstab, at('vstab', 0, 0.95, 3.7), 'y', { yaw: -0.6 });
    ru.obj.add(box(0.07, 1.1, 0.4, m.red, 0, 0, 0.2));
    hinges.push(el, ru);
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const strut = box(0.16, 0.9, 0.22, m.yellow, 0, 0.1, 0);
      strut.rotation.z = s * 0.3;
      g['gear' + side].add(strut, wheel(0.28, 0.2, m.dark, s * 0.12, -0.32, 0));
    }
    return { root, parts: g, prop, disc, hinges, pilot: p.pilot, pilotHair: p.hair, windshield: canopy };
  },
};
