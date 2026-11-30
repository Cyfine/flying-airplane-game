import { materials, box, propeller, pilot, scaffold, hinge } from '../modelKit.js';

/**
 * Gossamer Albatross (1979, pedalled across the English Channel). 30 m span, 100 kg with the
 * pilot, ~280 W of legs. At 20 km/h the power required P = D·V is tiny only because the
 * induced drag C_L²/(π e AR) is crushed by an aspect ratio of ~20 — and, low over water,
 * by ground effect. Hold Shift to pedal; "fuel" is stamina and comes back when you coast.
 */
const parts = {
  fuselage: { mass: 72, center: [0, -0.9, -0.93], half: [0.4, 0.9, 1.0], health: 30 },     // pod + pilot
  wingL:    { mass: 11, center: [-7.5, 0.6, 0], half: [7.5, 0.1, 0.8], health: 20 },
  wingR:    { mass: 11, center: [7.5, 0.6, 0], half: [7.5, 0.1, 0.8], health: 20 },
  canard:   { mass: 3, center: [0, 0.0, -4.6], half: [1.8, 0.05, 0.35], health: 15 },
  vstab:    { mass: 2, center: [0, -0.1, 2.0], half: [0.05, 0.6, 0.4], health: 15 },
};

export default {
  id: 'gossamer',
  name: 'Albatross',
  tagline: 'Human-powered: hold Shift to pedal, ~280 W. Aspect ratio 20 and ground effect do the rest.',
  stats: { speed: 0, agility: 0, stability: 3, glide: 4 },
  parts,
  mac: 1.5,
  surfaces: [
    { name: 'wingL', part: 'wingL', pos: [-7.0, 0.6, -0.38], normal: [0.03, 1, 0], area: 22.5, aspect: 20, cla: 5.8, incidence: 0.08, stall: 0.22, cd0: 0.009, chord: 1.5, mix: { roll: 0.06 } },
    { name: 'wingR', part: 'wingR', pos: [7.0, 0.6, -0.38], normal: [-0.03, 1, 0], area: 22.5, aspect: 20, cla: 5.8, incidence: 0.08, stall: 0.22, cd0: 0.009, chord: 1.5, mix: { roll: -0.06 } },
    { name: 'canard', part: 'canard', pos: [0, 0.0, -4.6], normal: [0, 1, 0], area: 3.6, aspect: 7, cla: 4.5, incidence: 0.16, stall: 0.3, cd0: 0.01, mix: { pitch: 0.18 } },
    { name: 'vstab', part: 'vstab', pos: [0, -0.1, 2.0], normal: [1, 0, 0], area: 1.0, aspect: 2, cla: 3, incidence: 0, stall: 0.4, cd0: 0.01, mix: { yaw: -0.4 } },
  ],
  probes: [
    { part: 'fuselage', kind: 'skid', pos: [0, -1.85, 0.1] },
    { part: 'fuselage', kind: 'hard', pos: [0, -1.2, -0.8] },
    { part: 'wingL', kind: 'skid', pos: [-14.8, 0.6, 0] },
    { part: 'wingR', kind: 'skid', pos: [14.8, 0.6, 0] },
    { part: 'canard', kind: 'hard', pos: [0, 0, -4.8] },
  ],
  engine: { kind: 'human', power: 265, eta: 0.85, staticThrust: 70, endurance: 140 },
  bodyDrag: { forward: 0.12, side: 0.6, vertical: 1.0 },
  floatArea: 0.12,
  trimSpeed: 6,
  maxG: 2,
  vne: 10,
  aeroelastic: { fh: 1.2 },   // first wing-bending frequency (Hz); torsion stiffness is set by the divergence target
  law: 'DIRECT',     // as built: an all-moving canard and wires that warp the wing (L → NORMAL to try it with a computer)
  fbw: { pMax: 0.3, kq: 3, kp: 2, recovery: false },
  start: { speed: 6.5, agl: 4, overWater: true, throttle: 0.9, fallbackSpeed: 7, fallbackAgl: 25 },
  eye: [0, -0.67, -0.4],   // low enough under the boom that it stays outside the camera's near plane on an upright screen (tools/cockpit-test.mjs)
  camera: { dist: 26, height: 5 },
  wingtips: [[-14.9, 0.6, 0.4], [14.9, 0.6, 0.4]],
  smokePos: [0, -0.5, 1.6],

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const f = g.fuselage;
    f.add(box(0.75, 1.5, 1.7, m.glass, ...at('fuselage', 0, -1.05, 0.15)));                  // clear Mylar pod
    const p = pilot(m);
    p.pilot.position.set(...at('fuselage', 0, -1.1, 0.25));
    f.add(p.pilot);
    f.add(box(0.06, 0.06, 6.8, m.white, ...at('fuselage', 0, -0.25, -1.2)));                   // boom to the canard
    f.add(box(0.05, 1.3, 0.05, m.white, ...at('fuselage', 0, 0.05, 0)));
    const { prop, disc } = propeller(m, 1.7);
    prop.position.set(...at('fuselage', 0, -0.35, 1.25)); disc.position.set(...at('fuselage', 0, -0.35, 1.27));
    f.add(prop, disc);
    const hinges = [];
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const w = g['wing' + side];
      w.add(box(15, 0.08, 1.5, m.white, ...at('wing' + side, s * 7.5, 0.6, 0)));
      for (let i = 1; i < 10; i++) w.add(box(0.03, 0.1, 1.52, m.red, ...at('wing' + side, s * i * 1.5, 0.61, 0)));    // ribs
      w.add(box(0.02, 0.02, 0.02, m.dark, ...at('wing' + side, s * 14.9, 0.6, 0)));
    }
    const el = hinge(g.canard, at('canard', 0, 0, -4.6), 'x', { pitch: 0.4, roll: 0 });
    el.obj.add(box(3.6, 0.05, 0.6, m.white, 0, 0, 0));
    g.vstab.add(box(0.04, 1.1, 0.7, m.white, ...at('vstab', 0, -0.1, 2.0)));
    hinges.push(el);
    return { root, parts: g, prop, disc, hinges, pilot: p.pilot, pilotHair: p.hair };
  },
};
