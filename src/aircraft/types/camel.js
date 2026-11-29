import { materials, box, taper, wheel, cone, propeller, pilot, scaffold, hinge } from '../modelKit.js';

/**
 * Sopwith Camel, 1917. A Clerget ROTARY engine: the whole crankcase spins with the propeller,
 * ~20 kg·m² at 1250 rpm ≈ 2,600 N·m·s of angular momentum along the nose. Gyroscopic
 * precession then couples yaw into pitch (yaw right → nose drops, yaw left → nose rises) and
 * the reaction torque rolls you left. Short-coupled, CG near the neutral point: twitchy.
 */
const parts = {
  fuselage: { mass: 300, center: [0, 0.2, 0.25], half: [0.45, 0.55, 2.3], health: 120 },
  engine:   { mass: 190, center: [0, 0.2, -1.55], half: [0.5, 0.5, 0.35], health: 90 },
  wingL:    { mass: 45, center: [-2.2, 0.75, -0.1], half: [2.1, 0.8, 0.75], health: 80 },
  wingR:    { mass: 45, center: [2.2, 0.75, -0.1], half: [2.1, 0.8, 0.75], health: 80 },
  hstab:    { mass: 14, center: [0, 0.35, 3.9], half: [1.3, 0.05, 0.45], health: 60 },
  vstab:    { mass: 8, center: [0, 0.75, 4.0], half: [0.05, 0.45, 0.4], health: 60 },
  gearL:    { mass: 14, center: [-0.75, -0.6, -0.9], half: [0.15, 0.45, 0.3], health: 70 },
  gearR:    { mass: 14, center: [0.75, -0.6, -0.9], half: [0.15, 0.45, 0.3], health: 70 },
};

export default {
  id: 'camel',
  name: 'Camel',
  tagline: 'Rotary engine: 140 kg of spinning crankcase. Gyroscopic precession — right turns drop the nose.',
  stats: { speed: 2, agility: 5, stability: 1, glide: 1 },
  parts,
  mac: 1.45,
  surfaces: [
    { name: 'wingL', part: 'wingL', pos: [-2.1, 0.75, -0.42], normal: [0.04, 1, 0], area: 10.7, aspect: 4.7, oswald: 0.65, cla: 4.3, incidence: 0.035, stall: 0.27, cd0: 0.022, chord: 1.45, mix: { roll: 0.09 } },
    { name: 'wingR', part: 'wingR', pos: [2.1, 0.75, -0.42], normal: [-0.04, 1, 0], area: 10.7, aspect: 4.7, oswald: 0.65, cla: 4.3, incidence: 0.035, stall: 0.27, cd0: 0.022, chord: 1.45, mix: { roll: -0.09 } },
    { name: 'hstab', part: 'hstab', pos: [0, 0.35, 3.85], normal: [0, 1, 0], area: 2.4, aspect: 3.5, cla: 3.6, incidence: 0, stall: 0.34, cd0: 0.012, downwash: true, mix: { pitch: -0.24 } },
    { name: 'vstab', part: 'vstab', pos: [0, 0.75, 4.0], normal: [1, 0, 0], area: 0.9, aspect: 1.6, cla: 2.8, incidence: 0, stall: 0.38, cd0: 0.012, mix: { yaw: -0.42 } },
  ],
  probes: [
    { part: 'gearL', kind: 'gear', pos: [-0.75, -1.15, -0.9] },
    { part: 'gearR', kind: 'gear', pos: [0.75, -1.15, -0.9] },
    { part: 'fuselage', kind: 'tail', pos: [0, -0.15, 4.2], steer: 0 },
    { part: 'engine', kind: 'hard', pos: [0, 0.2, -2.05], prop: true },
    { part: 'fuselage', kind: 'hard', pos: [0, -0.3, 0.3] },
    { part: 'fuselage', kind: 'hard', pos: [0, 0.75, 0.4] },
    { part: 'wingL', kind: 'hard', pos: [-4.25, 0.0, -0.1] },
    { part: 'wingR', kind: 'hard', pos: [4.25, 0.0, -0.1] },
    { part: 'wingL', kind: 'hard', pos: [-4.25, 1.5, -0.1] },
    { part: 'wingR', kind: 'hard', pos: [4.25, 1.5, -0.1] },
    { part: 'hstab', kind: 'hard', pos: [-1.3, 0.35, 3.9] },
    { part: 'hstab', kind: 'hard', pos: [1.3, 0.35, 3.9] },
  ],
  engine: { kind: 'prop', propD: 2.6, power: 97000, idleRpm: 500, maxRpm: 1250, burnFull: 0.7, burnIdle: 0.08, rotary: 20 },   // Clerget 9B, 130 hp
  bodyDrag: { forward: 0.5, side: 2.0, vertical: 2.6 },
  trimSpeed: 38,
  maxG: 5.5,
  manual: { vFull: 40 },
  vne: 72,
  aeroelastic: { fh: 5, vdRatio: 2.1 },   // first wing-bending frequency (Hz); torsion stiffness is set by the divergence target
  assist: false,
  fbw: { pMax: 2.4 },
  start: { speed: 42, agl: 300 },
  eye: [0, 1.05, 0.55],
  camera: { dist: 12, height: 3.0 },
  wingtips: [[-4.2, 0.75, 0.2], [4.2, 0.75, 0.2]],
  smokePos: [0, 0.4, 4.3],
  engineSmokePos: [0, 0.4, -1.4],

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const f = g.fuselage;
    f.add(box(0.9, 1.0, 1.9, m.teal, ...at('fuselage', 0, 0.2, -0.45)));
    f.add(taper(box(0.85, 0.9, 3.1, m.teal, ...at('fuselage', 0, 0.25, 2.0)), 0.25, 0.35, 0.15));
    f.add(box(0.95, 0.25, 0.9, m.brown, ...at('fuselage', 0, 0.78, -0.75)));            // the "hump" over the guns
    f.add(box(0.06, 0.06, 0.8, m.dark, ...at('fuselage', -0.16, 0.95, -0.8)), box(0.06, 0.06, 0.8, m.dark, ...at('fuselage', 0.16, 0.95, -0.8)));
    const windshield = box(0.5, 0.25, 0.05, m.glass, ...at('fuselage', 0, 1.0, -0.2));
    f.add(windshield);
    const p = pilot(m);
    p.pilot.position.set(...at('fuselage', 0, 0.85, 0.45));
    f.add(p.pilot);
    f.add(box(0.06, 0.3, 0.06, m.dark, ...at('fuselage', 0, -0.05, 4.2)));
    const e = g.engine;
    e.add(cone(0.55, 0.55, 12, m.metal, ...at('engine', 0, 0.2, -1.6)));                  // cowling
    for (let i = 0; i < 9; i++) {                                                          // nine cylinders
      const a = (i / 9) * Math.PI * 2;
      e.add(box(0.14, 0.14, 0.32, m.darkGrey, ...at('engine', Math.cos(a) * 0.42, 0.2 + Math.sin(a) * 0.42, -1.7)));
    }
    const { prop, disc } = propeller(m, 1.3);
    prop.position.set(...at('engine', 0, 0.2, -1.95)); disc.position.set(...at('engine', 0, 0.2, -1.97));
    e.add(prop, disc);
    const hinges = [];
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const w = g['wing' + side];
      w.add(box(4.2, 0.1, 1.45, m.white, ...at('wing' + side, s * 2.2, 1.5, -0.1)));       // upper (flat)
      const lower = box(4.0, 0.1, 1.45, m.white, ...at('wing' + side, s * 2.15, 0.0, 0.05));
      lower.rotation.z = -s * 0.087;                                                       // lower: 5° dihedral
      w.add(lower);
      w.add(box(0.06, 1.5, 0.06, m.brown, ...at('wing' + side, s * 2.9, 0.75, -0.5)), box(0.06, 1.5, 0.06, m.brown, ...at('wing' + side, s * 2.9, 0.75, 0.4)));
      w.add(box(0.5, 0.11, 0.5, m.red, ...at('wing' + side, s * 3.2, 1.56, -0.1)));        // roundel
      const h = hinge(w, at('wing' + side, s * 3.0, 1.5, 0.62), 'x', { roll: s * 0.45 });
      h.obj.add(box(1.8, 0.07, 0.3, m.teal, 0, 0, 0.15));
      hinges.push(h);
    }
    g.hstab.add(box(2.6, 0.08, 0.6, m.white, ...at('hstab', 0, 0.35, 3.8)));
    const el = hinge(g.hstab, at('hstab', 0, 0.35, 4.1), 'x', { pitch: -0.5 });
    el.obj.add(box(2.4, 0.06, 0.35, m.teal, 0, 0, 0.17));
    g.vstab.add(box(0.07, 0.6, 0.5, m.white, ...at('vstab', 0, 0.65, 3.95)));
    const ru = hinge(g.vstab, at('vstab', 0, 0.7, 4.2), 'y', { yaw: -0.5 });
    ru.obj.add(box(0.06, 0.8, 0.45, m.red, 0, 0, 0.22));
    hinges.push(el, ru);
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const st = box(0.08, 0.9, 0.08, m.dark, 0, 0.15, 0);
      st.rotation.z = s * 0.25;
      g['gear' + side].add(st, wheel(0.33, 0.12, m.dark, s * 0.05, -0.25, 0));
    }
    return { root, parts: g, prop, disc, hinges, pilot: p.pilot, pilotHair: p.hair, windshield };
  },
};
