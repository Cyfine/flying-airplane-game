import { materials, box, propeller, pilot, scaffold, hinge } from '../modelKit.js';

/**
 * Wright Flyer, 1903. Canard elevator in front, wing warping for roll, twin pushers turning
 * opposite ways (so no torque), engine offset right and pilot lying offset left to balance.
 * Statically UNSTABLE in pitch — the first aeroplane already needed the pilot as its flight
 * computer. It diverges slowly enough (T₂ ≈ 1 s at 50 km/h) that a human can keep up. Just.
 */
const parts = {
  fuselage: { mass: 215, center: [-0.2, 0.3, -1.12], half: [1.0, 0.9, 1.1], health: 90 },
  engine:   { mass: 95, center: [0.55, 0.35, 0.35], half: [0.35, 0.3, 0.4], health: 70 },
  wingL:    { mass: 32, center: [-3.3, 0.9, 0.1], half: [3.0, 0.95, 1.0], health: 55 },
  wingR:    { mass: 32, center: [3.3, 0.9, 0.1], half: [3.0, 0.95, 1.0], health: 55 },
  canard:   { mass: 14, center: [0, 0.4, -3.1], half: [1.2, 0.35, 0.4], health: 45 },
  vstab:    { mass: 9, center: [0, 0.9, 2.9], half: [0.4, 0.9, 0.3], health: 45 },
};

export default {
  id: 'wright',
  name: 'Flyer 1903',
  tagline: 'The first aeroplane: canard, wing warping, 12 hp. Unstable in pitch — you are the flight computer.',
  stats: { speed: 1, agility: 1, stability: 1, glide: 2 },
  parts,
  mac: 2.0,
  surfaces: [
    { name: 'wingL', part: 'wingL', pos: [-3.2, 0.9, -0.42], normal: [0, 1, 0], area: 23.7, aspect: 6.4, cla: 4.4, incidence: 0.07, stall: 0.25, cd0: 0.024, chord: 2.0, mix: { roll: 0.07 } },
    { name: 'wingR', part: 'wingR', pos: [3.2, 0.9, -0.42], normal: [0, 1, 0], area: 23.7, aspect: 6.4, cla: 4.4, incidence: 0.07, stall: 0.25, cd0: 0.024, chord: 2.0, mix: { roll: -0.07 } },
    { name: 'canard', part: 'canard', pos: [0, 0.4, -3.1], normal: [0, 1, 0], area: 4.4, aspect: 5, cla: 3.6, incidence: -0.03, stall: 0.33, cd0: 0.02, mix: { pitch: 0.24 } },
    { name: 'vstab', part: 'vstab', pos: [0, 0.9, 2.9], normal: [1, 0, 0], area: 1.9, aspect: 2.5, cla: 3.0, incidence: 0, stall: 0.36, cd0: 0.015, mix: { yaw: -0.4 } },
  ],
  probes: [
    { part: 'fuselage', kind: 'skid', pos: [-0.5, -0.35, -1.6] },
    { part: 'fuselage', kind: 'skid', pos: [0.5, -0.35, -1.6] },
    { part: 'fuselage', kind: 'skid', pos: [-0.5, -0.35, 1.4] },
    { part: 'fuselage', kind: 'skid', pos: [0.5, -0.35, 1.4] },
    { part: 'fuselage', kind: 'hard', pos: [0, 0.4, -0.3] },
    { part: 'canard', kind: 'hard', pos: [0, 0.2, -3.3] },
    { part: 'wingL', kind: 'hard', pos: [-6.1, 0.05, 0.1] },
    { part: 'wingR', kind: 'hard', pos: [6.1, 0.05, 0.1] },
    { part: 'wingL', kind: 'hard', pos: [-6.1, 1.85, 0.1] },
    { part: 'wingR', kind: 'hard', pos: [6.1, 1.85, 0.1] },
    { part: 'vstab', kind: 'hard', pos: [0, 0.1, 2.9] },
  ],
  engine: { kind: 'prop', propD: 2.44, props: 2, pusher: true, propDir: 0, power: 9000, idleRpm: 120, maxRpm: 350, burnFull: 0.4, burnIdle: 0.05 },   // 12 hp, two 8 ft pushers turning opposite ways
  bodyDrag: { forward: 0.75, side: 2.5, vertical: 4.0 },
  trimSpeed: 14,
  maxG: 2.5,
  manual: { vFull: 16 },     // wing warping by hip cradle: not much leverage
  vne: 24,
  aeroelastic: { fh: 3 },   // first wing-bending frequency (Hz); torsion stiffness is set by the divergence target
  assist: false,
  fbw: { pMax: 0.5 },
  start: { speed: 14.5, agl: 45, throttle: 1 },
  eye: [-0.6, 0.55, 0.1],
  camera: { dist: 16, height: 3.6 },
  wingtips: [[-6.2, 0.9, 0.9], [6.2, 0.9, 0.9]],
  smokePos: [0, 0.9, 3.2],
  engineSmokePos: [0.55, 0.6, 0.4],

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const f = g.fuselage;
    // skids and the cradle the pilot lies in, hip in the cradle (warping is by hip motion!)
    for (const x of [-0.5, 0.5]) f.add(box(0.07, 0.07, 4.2, m.brown, ...at('fuselage', x, -0.3, -0.2)));
    f.add(box(0.7, 0.08, 0.9, m.brown, ...at('fuselage', -0.45, 0.06, 0.05)));
    const p = pilot(m);
    p.pilot.rotation.x = -Math.PI / 2;           // lying prone, head forward
    p.pilot.position.set(...at('fuselage', -0.45, 0.2, -0.3));
    f.add(p.pilot);
    // canard outriggers
    for (const x of [-0.5, 0.5]) f.add(box(0.05, 0.05, 2.6, m.brown, ...at('fuselage', x, 0.35, -2.0)));
    const e = g.engine;
    e.add(box(0.55, 0.45, 0.7, m.darkGrey, ...at('engine', 0.55, 0.35, 0.35)));
    e.add(box(0.12, 0.5, 0.12, m.metal, ...at('engine', 0.55, 0.75, 0.15)));
    // twin pushers behind the wing, chains crossed so they turn opposite ways
    const props = [], discs = [];
    for (const x of [-1.7, 1.7]) {
      const { prop, disc } = propeller(m, 1.3);
      prop.position.set(...at('engine', x, 0.9, 1.35)); disc.position.set(...at('engine', x, 0.9, 1.37));
      e.add(prop, disc); props.push(prop); discs.push(disc);
      e.add(box(0.05, 0.05, 1.0, m.dark, ...at('engine', x * 0.5, 0.9, 0.9)));
    }
    const hinges = [];
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const w = g['wing' + side];
      w.add(box(6.2, 0.07, 2.0, m.white, ...at('wing' + side, s * 3.3, 0.0, 0.1)));
      w.add(box(6.2, 0.07, 2.0, m.white, ...at('wing' + side, s * 3.3, 1.8, 0.1)));
      for (let i = 0; i < 5; i++) {
        const x = s * (0.5 + i * 1.4);
        w.add(box(0.05, 1.8, 0.05, m.brown, ...at('wing' + side, x, 0.9, -0.8)));
        w.add(box(0.05, 1.8, 0.05, m.brown, ...at('wing' + side, x, 0.9, 0.95)));
      }
      // warping: the outer trailing edges twist (drawn as a flexing tip panel)
      const h = hinge(w, at('wing' + side, s * 5.3, 1.8, 1.1), 'x', { roll: s * 0.3 });
      h.obj.add(box(1.8, 0.05, 0.25, m.white, 0, 0, 0));
      hinges.push(h);
    }
    // biplane canard on its own hinge
    const el = hinge(g.canard, at('canard', 0, 0.4, -3.1), 'x', { pitch: 0.6 });
    el.obj.add(box(2.4, 0.05, 0.75, m.white, 0, -0.25, 0), box(2.4, 0.05, 0.75, m.white, 0, 0.3, 0));
    hinges.push(el);
    const ru = hinge(g.vstab, at('vstab', 0, 0.9, 2.9), 'y', { yaw: -0.6 });
    ru.obj.add(box(0.05, 1.7, 0.6, m.white, -0.25, 0, 0), box(0.05, 1.7, 0.6, m.white, 0.25, 0, 0));
    hinges.push(ru);
    for (const x of [-0.5, 0.5]) g.vstab.add(box(0.04, 0.04, 2.2, m.brown, ...at('vstab', x, 0.9, 1.8)));
    return { root, parts: g, props, discs, hinges, pilot: p.pilot, pilotHair: p.hair };
  },
};
