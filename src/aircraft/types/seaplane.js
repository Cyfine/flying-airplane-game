import { materials, box, taper, cone, propeller, pilot, scaffold, hinge } from '../modelKit.js';

/**
 * High-wing floatplane. Floats are buoyant hulls with low drag along their length and a
 * strong "keel" across it: you taxi like a boat, accelerate onto the step, then lift off.
 * The high wing puts the CG well below the lift (pendulum-like roll stability) and the
 * floats add a lot of drag and side area — slow, steady, and it lives on lakes.
 */
const DIH = 0.03;
const parts = {
  fuselage: { mass: 520, center: [0, 0.4, 0.6], half: [0.75, 0.85, 2.8], health: 160 },
  engine:   { mass: 240, center: [0, 0.3, -2.2], half: [0.75, 0.75, 0.55], health: 100 },
  wingL:    { mass: 75, center: [-3.3, 1.4, 0.0], half: [2.7, 0.09, 0.85], health: 100 },
  wingR:    { mass: 75, center: [3.3, 1.4, 0.0], half: [2.7, 0.09, 0.85], health: 100 },
  hstab:    { mass: 24, center: [0, 0.65, 4.4], half: [1.8, 0.06, 0.5], health: 70 },
  vstab:    { mass: 14, center: [0, 1.45, 4.45], half: [0.06, 0.75, 0.55], health: 70 },
  floatL:   { mass: 70, center: [-1.3, -1.35, -0.2], half: [0.32, 0.3, 2.7], health: 120 },
  floatR:   { mass: 70, center: [1.3, -1.35, -0.2], half: [0.32, 0.3, 2.7], health: 120 },
};

export default {
  id: 'seaplane',
  name: 'Otter',
  tagline: 'Floatplane. Starts on a lake: throttle up, get on the step, lift off. Lands on water.',
  stats: { speed: 2, agility: 2, stability: 5, glide: 2 },
  parts,
  mac: 1.7,
  surfaces: [
    { name: 'wingL', part: 'wingL', pos: [-2.9, 1.4, -0.28], normal: [Math.sin(DIH), Math.cos(DIH), 0], area: 8.5, aspect: 7.2, cla: 4.8, incidence: 0.055, stall: 0.27, cd0: 0.011, mix: { roll: 0.08 } },
    { name: 'wingR', part: 'wingR', pos: [2.9, 1.4, -0.28], normal: [-Math.sin(DIH), Math.cos(DIH), 0], area: 8.5, aspect: 7.2, cla: 4.8, incidence: 0.055, stall: 0.27, cd0: 0.011, mix: { roll: -0.08 } },
    { name: 'hstab', part: 'hstab', pos: [0, 0.65, 4.3], normal: [0, 1, 0], area: 3.8, aspect: 4.5, cla: 3.8, incidence: 0, stall: 0.33, cd0: 0.01, downwash: true, mix: { pitch: -0.24 } },
    { name: 'vstab', part: 'vstab', pos: [0, 1.45, 4.45], normal: [1, 0, 0], area: 1.9, aspect: 2.0, cla: 3.0, incidence: 0, stall: 0.38, cd0: 0.01, mix: { yaw: -0.32 } },
  ],
  probes: [
    { part: 'floatL', kind: 'float', pos: [-1.3, -1.62, -2.4] },
    { part: 'floatL', kind: 'float', pos: [-1.3, -1.62, 0.1] },     // the step
    { part: 'floatR', kind: 'float', pos: [1.3, -1.62, -2.4] },
    { part: 'floatR', kind: 'float', pos: [1.3, -1.62, 0.1] },
    { part: 'floatL', kind: 'float', pos: [-1.3, -1.42, 1.9] },   // aft of the step: bottom raised
    { part: 'floatR', kind: 'float', pos: [1.3, -1.42, 1.9] },
    { part: 'engine', kind: 'hard', pos: [0, 0.3, -3.15], prop: true },
    { part: 'engine', kind: 'hard', pos: [0, -0.45, -2.2] },
    { part: 'fuselage', kind: 'hard', pos: [0, -0.42, 0.2] },
    { part: 'fuselage', kind: 'skid', pos: [0, 0.0, 4.5] },
    { part: 'fuselage', kind: 'hard', pos: [0, 1.4, -0.6] },
    { part: 'wingL', kind: 'hard', pos: [-5.95, 1.45, 0] },
    { part: 'wingR', kind: 'hard', pos: [5.95, 1.45, 0] },
    { part: 'wingL', kind: 'hard', pos: [-3.0, 1.35, 0] },
    { part: 'wingR', kind: 'hard', pos: [3.0, 1.35, 0] },
    { part: 'hstab', kind: 'hard', pos: [-1.8, 0.65, 4.4] },
    { part: 'hstab', kind: 'hard', pos: [1.8, 0.65, 4.4] },
    { part: 'vstab', kind: 'hard', pos: [0, 2.15, 4.6] },
  ],
  floatArea: 0.6,            // waterplane area per float probe, m² (sets the draft)
  engine: { kind: 'prop', propD: 2.2, propFx: 0.4, maxThrust: 9200, vZeroThrust: 140, idleRpm: 700, maxRpm: 2600, burnFull: 0.55, burnIdle: 0.06 },
  bodyDrag: { forward: 1.0, side: 3.2, vertical: 4.0 },
  trimSpeed: 46,
  maxG: 4,
  manual: { vFull: 50 },
  vne: 85,   // never-exceed speed (m/s): flutter beyond
  aeroelastic: { fh: 4.5 },   // first wing-bending frequency (Hz); torsion stiffness is set by the divergence target
  law: 'NORMAL',
  fbw: { pMax: 1.4 },
  start: { speed: 0, agl: 0, onWater: true, fallbackSpeed: 50, fallbackAgl: 150 },
  eye: [0, 1.65, -0.6],   // high enough over the cowling that none of it comes inside the camera's near plane (tools/cockpit-test.mjs)
  camera: { dist: 17, height: 4.2 },
  wingtips: [[-5.9, 1.45, 0.6], [5.9, 1.45, 0.6]],
  smokePos: [0, 0.6, 4.8],
  engineSmokePos: [0, 0.8, -2.1],

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const f = g.fuselage;
    f.add(box(1.5, 1.6, 2.8, m.teal, ...at('fuselage', 0, 0.45, -0.5)));
    f.add(taper(box(1.2, 1.2, 3.2, m.teal, ...at('fuselage', 0, 0.55, 2.4)), 0.4, 0.4, 0.3));
    f.add(box(1.55, 0.3, 2.82, m.white, ...at('fuselage', 0, 0.95, -0.5)));
    const windshield = box(1.3, 0.55, 0.1, m.glass, ...at('fuselage', 0, 1.0, -1.85));
    f.add(windshield);
    for (const s of [-1, 1]) f.add(box(0.05, 0.5, 1.0, m.glass, ...at('fuselage', s * 0.76, 0.9, -0.9)));
    const p = pilot(m);
    p.pilot.position.set(...at('fuselage', 0, 0.9, -0.9));
    f.add(p.pilot);

    const e = g.engine;
    e.add(box(1.4, 1.4, 1.0, m.white, ...at('engine', 0, 0.3, -2.2)));
    e.add(cone(0.3, 0.6, 8, m.teal, ...at('engine', 0, 0.3, -2.95)));
    const { prop, disc } = propeller(m, 1.45);
    prop.position.set(...at('engine', 0, 0.3, -2.8));
    disc.position.set(...at('engine', 0, 0.3, -2.82));
    e.add(prop, disc);

    const hinges = [];
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const w = g['wing' + side];
      w.add(box(5.4, 0.18, 1.7, m.white, ...at('wing' + side, s * 3.3, 1.4, 0.0)));
      w.add(box(0.5, 0.2, 1.72, m.orange, ...at('wing' + side, s * 5.8, 1.4, 0.0)));
      const strut = box(0.08, 1.5, 0.12, m.white, ...at('wing' + side, s * 2.0, 0.65, 0.0));
      strut.rotation.z = s * -0.85;
      w.add(strut);
      const h = hinge(w, at('wing' + side, s * 4.3, 1.4, 0.85), 'x', { roll: s * 0.45 });
      h.obj.add(box(2.0, 0.1, 0.4, m.orange, 0, 0, 0.2));
      hinges.push(h);
    }
    g.hstab.add(box(3.6, 0.12, 0.8, m.white, ...at('hstab', 0, 0.65, 4.3)));
    const el = hinge(g.hstab, at('hstab', 0, 0.65, 4.7), 'x', { pitch: -0.5 });
    el.obj.add(box(3.2, 0.08, 0.35, m.teal, 0, 0, 0.17));
    g.vstab.add(box(0.12, 1.5, 1.1, m.teal, ...at('vstab', 0, 1.45, 4.35)));
    const ru = hinge(g.vstab, at('vstab', 0, 1.4, 4.9), 'y', { yaw: -0.5 });
    ru.obj.add(box(0.08, 1.3, 0.35, m.white, 0, 0, 0.17));
    hinges.push(el, ru);

    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const fl = g['float' + side];
      fl.add(taper(box(0.62, 0.55, 3.6, m.white, ...at('float' + side, s * 1.3, -1.35, -0.6)), 0.55, 0.5, 0.12, -1));
      fl.add(taper(box(0.62, 0.55, 1.8, m.white, ...at('float' + side, s * 1.3, -1.3, 2.1)), 0.6, 0.45, 0.1));
      fl.add(box(0.64, 0.1, 5.2, m.orange, ...at('float' + side, s * 1.3, -1.12, -0.2)));
      for (const z of [-1.4, 0.8]) {
        const st = box(0.08, 1.1, 0.12, m.darkGrey, ...at('float' + side, s * 0.95, -0.55, z));
        st.rotation.z = s * 0.4;
        fl.add(st);
      }
    }
    return { root, parts: g, prop, disc, hinges, pilot: p.pilot, pilotHair: p.hair, windshield };
  },
};
