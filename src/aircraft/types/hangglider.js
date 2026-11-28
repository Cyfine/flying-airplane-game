import { materials, box, panel, pilot, scaffold } from '../modelKit.js';
import { Group } from 'three';

/**
 * Hang glider. NO control surfaces at all: the pilot hangs from the keel and moves their body.
 * Stick back = push the bar out = body moves aft = CG aft = nose up. Stick right = body right.
 * Pitch stability comes from sweep + washout: the swept-back tips fly at lower incidence and
 * act as the tail. Low, heavy pilot = pendulum stability in roll.
 */
const parts = {
  fuselage: { mass: 88, center: [0, -1.25, -0.42], half: [0.35, 0.7, 0.9], health: 60 },   // control frame + pilot
  wingL:    { mass: 16, center: [-2.3, 0.1, -0.1], half: [2.4, 0.15, 1.6], health: 40 },
  wingR:    { mass: 16, center: [2.3, 0.1, -0.1], half: [2.4, 0.15, 1.6], health: 40 },
};

export default {
  id: 'hangglider',
  name: 'Hang glider',
  tagline: 'No control surfaces. You steer by moving your body — the CG is the stick.',
  stats: { speed: 1, agility: 2, stability: 3, glide: 3 },
  parts,
  mac: 1.6,
  surfaces: [
    { name: 'wingL', part: 'wingL', pos: [-1.7, 0.05, -0.55], normal: [0.04, 1, 0], area: 5.4, aspect: 6.5, cla: 4.6, incidence: 0.09, stall: 0.3, cd0: 0.014, chord: 1.9 },
    { name: 'wingR', part: 'wingR', pos: [1.7, 0.05, -0.55], normal: [-0.04, 1, 0], area: 5.4, aspect: 6.5, cla: 4.6, incidence: 0.09, stall: 0.3, cd0: 0.014, chord: 1.9 },
    { name: 'wingTipL', part: 'wingL', pos: [-4.0, 0.2, 0.75], normal: [0.04, 1, 0], area: 1.6, aspect: 6.5, cla: 4.2, incidence: -0.02, stall: 0.32, cd0: 0.014, chord: 0.9 },
    { name: 'wingTipR', part: 'wingR', pos: [4.0, 0.2, 0.75], normal: [-0.04, 1, 0], area: 1.6, aspect: 6.5, cla: 4.2, incidence: -0.02, stall: 0.32, cd0: 0.014, chord: 0.9 },
    { name: 'keel', part: 'fuselage', pos: [0, -0.15, 1.25], normal: [1, 0, 0], area: 0.35, aspect: 1.5, cla: 2.5, incidence: 0, stall: 0.4, cd0: 0.01 },
  ],
  probes: [
    { part: 'fuselage', kind: 'skid', pos: [0, -1.95, 0.55] },     // feet: you land standing up
    { part: 'fuselage', kind: 'skid', pos: [-0.6, -1.75, -0.55] },
    { part: 'fuselage', kind: 'skid', pos: [0.6, -1.75, -0.55] },
    { part: 'fuselage', kind: 'hard', pos: [0, 0.05, -2.1] },
    { part: 'fuselage', kind: 'hard', pos: [0, -1.2, -0.6] },
    { part: 'wingL', kind: 'hard', pos: [-4.9, 0.3, 0.95] },
    { part: 'wingR', kind: 'hard', pos: [4.9, 0.3, 0.95] },
  ],
  engine: { kind: 'none' },
  weightShift: { pilotMass: 80, pitch: 0.42, roll: 0.45 },
  bodyDrag: { forward: 0.32, side: 0.9, vertical: 1.1, cp: 0.1 },
  trimSpeed: 10.5,
  maxG: 5,
  vne: 24,
  aeroelastic: { fh: 3.5 },   // first wing-bending frequency (Hz); torsion stiffness is set by the divergence target
  assist: false,
  fbw: { pMax: 0.6 },
  start: { speed: 11, agl: 320 },
  eye: [0, -1.05, -0.7],
  camera: { dist: 10, height: 2.6 },
  wingtips: [[-4.9, 0.3, 1.0], [4.9, 0.3, 1.0]],
  smokePos: [0, -1.4, 0.9],

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const sail = (side) => {
      const s = side;
      // a swept Rogallo half: nose, tip, keel trailing edge (+ a coloured leading-edge strip)
      const P = (x, y, z) => at('wing' + (s < 0 ? 'L' : 'R'), x, y, z);
      const w = g['wing' + (s < 0 ? 'L' : 'R')];
      w.add(panel([P(0, 0.12, -2.15), P(s * 5.0, 0.32, 0.95), P(s * 1.6, 0.06, 1.15), P(0, 0.02, 1.45)], s < 0 ? m.yellow : m.red));
      w.add(panel([P(0, 0.13, -2.12), P(s * 5.0, 0.33, 0.92), P(s * 4.2, 0.32, 0.6), P(0, 0.13, -1.7)], m.white));
      w.add(box(0.06, 0.06, 0.06, m.dark, ...P(s * 5.0, 0.32, 0.95)));
    };
    sail(-1); sail(1);
    const f = g.fuselage;
    f.add(box(0.05, 0.05, 3.6, m.metal, ...at('fuselage', 0, 0.05, -0.3)));                // keel tube
    // A-frame control bar
    for (const s of [-1, 1]) {
      const d = box(0.04, 1.75, 0.04, m.metal, ...at('fuselage', s * 0.32, -0.8, -0.3));
      d.rotation.z = -s * 0.35; f.add(d);
    }
    f.add(box(1.25, 0.05, 0.05, m.metal, ...at('fuselage', 0, -1.6, -0.3)));
    // the pilot hangs on a strap, inside a rig that slides with the weight shift
    const rig = new Group();
    rig.position.set(0, 0, 0);
    const strap = box(0.03, 1.0, 0.03, m.dark, ...at('fuselage', 0, -0.55, 0.05));
    const p = pilot(m);
    p.pilot.rotation.x = -Math.PI / 2;
    p.pilot.position.set(...at('fuselage', 0, -1.2, 0.1));
    rig.add(strap, p.pilot, box(0.5, 0.35, 1.6, m.navy, ...at('fuselage', 0, -1.25, 0.35)));
    f.add(rig);
    return { root, parts: g, hinges: [], pilot: p.pilot, pilotHair: p.hair, pilotRig: rig };
  },
};
