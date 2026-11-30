import { materials, box, taper, wheel, pilot, scaffold, hinge } from '../modelKit.js';

/**
 * Sailplane: aspect ratio ~29, no engine. Induced drag C_L²/(π e AR) is tiny, so the
 * glide ratio is ~40:1 — but only if you find rising air (thermals under cumulus,
 * ridge lift on windward slopes). Long wings = big roll inertia + visible adverse yaw:
 * the down-going aileron makes more induced drag and yaws the nose the wrong way.
 */
const DIH = 0.05;
const parts = {
  fuselage: { mass: 300, center: [0, 0.05, -0.3], half: [0.35, 0.45, 3.4], health: 120 },
  wingL:    { mass: 45, center: [-4.65, 0.35, -0.2], half: [4.35, 0.06, 0.45], health: 80 },
  wingR:    { mass: 45, center: [4.65, 0.35, -0.2], half: [4.35, 0.06, 0.45], health: 80 },
  hstab:    { mass: 8, center: [0, 1.45, 5.0], half: [1.4, 0.04, 0.3], health: 50 },
  vstab:    { mass: 8, center: [0, 0.8, 4.95], half: [0.04, 0.7, 0.4], health: 50 },
};

export default {
  id: 'glider',
  name: 'Sailplane',
  tagline: 'No engine. 40:1 glide. Climb in thermals under cumulus and on windward ridges.',
  stats: { speed: 1, agility: 1, stability: 4, glide: 5 },
  parts,
  mac: 0.9,
  surfaces: [
    { name: 'wingL', part: 'wingL', pos: [-3.9, 0.35, -0.42], normal: [Math.sin(DIH), Math.cos(DIH), 0], area: 5.6, aspect: 29, cla: 5.6, incidence: 0.06, stall: 0.22, cd0: 0.006, mix: { roll: 0.13 } },
    { name: 'wingR', part: 'wingR', pos: [3.9, 0.35, -0.42], normal: [-Math.sin(DIH), Math.cos(DIH), 0], area: 5.6, aspect: 29, cla: 5.6, incidence: 0.06, stall: 0.22, cd0: 0.006, mix: { roll: -0.13 } },
    { name: 'hstab', part: 'hstab', pos: [0, 1.45, 4.92], normal: [0, 1, 0], area: 1.5, aspect: 6, cla: 4.2, incidence: 0, stall: 0.3, cd0: 0.008, downwash: true, mix: { pitch: -0.22 } },
    { name: 'vstab', part: 'vstab', pos: [0, 0.8, 4.95], normal: [1, 0, 0], area: 1.0, aspect: 1.8, cla: 3.0, incidence: 0, stall: 0.36, cd0: 0.008, mix: { yaw: -0.4 } },
  ],
  probes: [
    { part: 'fuselage', kind: 'gear', pos: [0, -0.68, -0.3] },
    { part: 'fuselage', kind: 'skid', pos: [0, -0.4, -2.6] },
    { part: 'fuselage', kind: 'tail', pos: [0, -0.22, 5.0], steer: -0.2 },
    { part: 'fuselage', kind: 'hard', pos: [0, 0.0, -3.5] },
    { part: 'fuselage', kind: 'hard', pos: [0, 0.6, -1.4] },
    { part: 'wingL', kind: 'skid', pos: [-9.0, 0.48, -0.2] },
    { part: 'wingR', kind: 'skid', pos: [9.0, 0.48, -0.2] },
    { part: 'wingL', kind: 'hard', pos: [-4.5, 0.32, -0.2] },
    { part: 'wingR', kind: 'hard', pos: [4.5, 0.32, -0.2] },
    { part: 'hstab', kind: 'hard', pos: [-1.4, 1.45, 5.0] },
    { part: 'hstab', kind: 'hard', pos: [1.4, 1.45, 5.0] },
    { part: 'vstab', kind: 'hard', pos: [0, 1.5, 5.1] },
  ],
  engine: { kind: 'none' },
  bodyDrag: { forward: 0.07, side: 1.4, vertical: 2.0 },
  trimSpeed: 27,
  maxG: 5,
  manual: { vFull: 45 },
  vne: 75,   // never-exceed speed (m/s): flutter beyond
  aeroelastic: { fh: 2.5 },   // first wing-bending frequency (Hz); torsion stiffness is set by the divergence target
  law: 'NORMAL',
  fbw: { pMax: 0.9, kp: 4 },
  start: { speed: 30, agl: 520 },
  eye: [0, 0.9, -0.75],
  camera: { dist: 19, height: 3.2 },
  wingtips: [[-9.0, 0.45, 0.1], [9.0, 0.45, 0.1]],
  smokePos: [0, 1.4, 5.3],

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const f = g.fuselage;
    f.add(taper(box(0.75, 0.95, 2.8, m.white, ...at('fuselage', 0, 0.05, -1.6)), 0.45, 0.5, -0.05, -1));
    f.add(taper(box(0.75, 0.95, 1.4, m.white, ...at('fuselage', 0, 0.05, 0.5)), 0.55, 0.55, 0.15));
    f.add(taper(box(0.38, 0.45, 4.4, m.white, ...at('fuselage', 0, 0.22, 3.2)), 0.6, 0.7, 0.05));
    f.add(box(0.79, 0.14, 2.0, m.red, ...at('fuselage', 0, -0.2, -1.4)));
    const canopy = taper(box(0.62, 0.42, 1.6, m.glass, ...at('fuselage', 0, 0.62, -1.25)), 0.7, 0.6, 0, -1);
    f.add(canopy);
    const p = pilot(m);
    p.pilot.scale.setScalar(0.85);
    p.pilot.position.set(...at('fuselage', 0, 0.55, -1.0));
    f.add(p.pilot);
    f.add(wheel(0.3, 0.14, m.dark, ...at('fuselage', 0, -0.4, -0.3)));
    f.add(wheel(0.1, 0.08, m.dark, ...at('fuselage', 0, -0.12, 5.0)));

    const hinges = [];
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const w = g['wing' + side];
      w.add(taper(box(8.7, 0.12, 0.95, m.white, ...at('wing' + side, s * 4.65, 0.35, -0.2)), 1, 1, 0));
      w.add(box(0.6, 0.14, 0.7, m.red, ...at('wing' + side, s * 8.8, 0.36, -0.15)));
      const h = hinge(w, at('wing' + side, s * 6.6, 0.35, 0.25), 'x', { roll: s * 0.5 });
      h.obj.add(box(3.4, 0.07, 0.25, m.grey, 0, 0, 0.12));
      hinges.push(h);
    }
    g.hstab.add(box(2.8, 0.08, 0.55, m.white, ...at('hstab', 0, 1.45, 4.92)));
    const el = hinge(g.hstab, at('hstab', 0, 1.45, 5.2), 'x', { pitch: -0.5 });
    el.obj.add(box(2.6, 0.05, 0.22, m.red, 0, 0, 0.11));
    g.vstab.add(taper(box(0.08, 1.4, 0.9, m.white, ...at('vstab', 0, 0.8, 4.9)), 1, 1, 0));
    const ru = hinge(g.vstab, at('vstab', 0, 0.8, 5.35), 'y', { yaw: -0.5 });
    ru.obj.add(box(0.06, 1.2, 0.3, m.red, 0, 0, 0.15));
    hinges.push(el, ru);
    return { root, parts: g, hinges, pilot: p.pilot, pilotHair: p.hair, windshield: canopy };
  },
};
