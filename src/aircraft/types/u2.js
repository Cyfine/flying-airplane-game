import { materials, box, taper, wheel, cone, panel, scaffold, hinge } from '../modelKit.js';

/**
 * U-2 "Dragon Lady" at 19 km. Up there the air is 9 % as dense: to make the same lift the
 * true airspeed must be ~3.4× higher, so the STALL speed (true) climbs toward the speed of
 * sound — while the Mach limit falls, and shock-induced separation lowers C_Lmax too. The
 * band between them is the coffin corner: on the speed tape the red stall band and the
 * barber pole squeeze together. Bank 30° (1.15 g) and the gap shrinks again. Fragile: +2.5 g.
 */
const parts = {
  fuselage: { mass: 5200, center: [0, 0, -2.85], half: [0.9, 1.0, 9.0], health: 220 },
  engine:   { mass: 2500, center: [0, 0, 3.0], half: [0.8, 0.8, 2.5], health: 160 },
  wingL:    { mass: 2000, center: [-8.2, 0.6, 0.6], half: [7.6, 0.2, 1.6], health: 140 },
  wingR:    { mass: 2000, center: [8.2, 0.6, 0.6], half: [7.6, 0.2, 1.6], health: 140 },
  hstab:    { mass: 250, center: [0, 0.6, 9.4], half: [3.0, 0.1, 0.9], health: 90 },
  vstab:    { mass: 250, center: [0, 2.2, 9.2], half: [0.1, 1.6, 1.1], health: 90 },
};

export default {
  id: 'u2',
  name: 'U-2',
  tagline: 'At 19 km the stall speed and the Mach limit squeeze together: the coffin corner.',
  stats: { speed: 3, agility: 1, stability: 3, glide: 4 },
  parts,
  mac: 3.0,
  mcrit: 0.6,
  mmo: 0.72,
  machStall: true,
  surfaces: [
    { name: 'wingL', part: 'wingL', pos: [-7.8, 0.6, -0.15], normal: [0, 1, 0], area: 46.5, aspect: 10.6, cla: 5.5, incidence: 0.03, stall: 0.2, cd0: 0.007, chord: 3.0, mix: { roll: 0.05 } },
    { name: 'wingR', part: 'wingR', pos: [7.8, 0.6, -0.15], normal: [0, 1, 0], area: 46.5, aspect: 10.6, cla: 5.5, incidence: 0.03, stall: 0.2, cd0: 0.007, chord: 3.0, mix: { roll: -0.05 } },
    { name: 'hstab', part: 'hstab', pos: [0, 0.6, 9.2], normal: [0, 1, 0], area: 11, aspect: 5, cla: 4, incidence: 0, stall: 0.3, cd0: 0.008, downwash: true, chord: 1.6, mix: { pitch: -0.28 } },
    { name: 'vstab', part: 'vstab', pos: [0, 2.2, 9.2], normal: [1, 0, 0], area: 7, aspect: 1.6, cla: 3, incidence: 0, stall: 0.36, cd0: 0.008, mix: { yaw: -0.35 } },
  ],
  probes: [
    { part: 'fuselage', kind: 'gear', pos: [0, -1.5, -2.6] },        // bicycle gear
    { part: 'fuselage', kind: 'tail', pos: [0, -1.2, 6.6], steer: -0.3 },
    { part: 'wingL', kind: 'skid', pos: [-15.6, 0.3, 0.8] },         // wingtip skids (the pogos fell off on take-off)
    { part: 'wingR', kind: 'skid', pos: [15.6, 0.3, 0.8] },
    { part: 'fuselage', kind: 'hard', pos: [0, 0, -9.6] },
    { part: 'fuselage', kind: 'hard', pos: [0, 1.1, -4.5] },
    { part: 'engine', kind: 'hard', pos: [0, -0.8, 4.5] },
    { part: 'vstab', kind: 'hard', pos: [0, 3.8, 9.8] },
  ],
  engine: { kind: 'jet', dryThrust: 76000, abThrust: 76000, noAb: true, spool: 3, idle: 0.05, burnFull: 0.12, burnIdle: 0.02, burnAb: 0 },
  bodyDrag: { forward: 0.6, side: 12, vertical: 18, cp: 1.0 },
  trimSpeed: 62,
  maxG: 2.5,
  manual: { vFull: 70 },     // unboosted cables on a 31 m wing: famously heavy
  vne: 100,
  aeroelastic: { fh: 1.6 },   // first wing-bending frequency (Hz); torsion stiffness is set by the divergence target
  law: 'DIRECT',     // as built: unboosted manual controls, no computer between stick and surface (L → NORMAL to try it with one)
  fbw: { pMax: 0.6, kp: 3 },
  start: { speed: 190, agl: 19000, throttle: 0.9 },
  eye: [0, 1.2, -5.0],
  camera: { dist: 42, height: 8 },
  wingtips: [[-15.6, 0.6, 1.0], [15.6, 0.6, 1.0]],
  smokePos: [0, 0, 10],

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const black = m.darkGrey;
    const f = g.fuselage;
    f.add(taper(box(1.5, 1.6, 6, black, ...at('fuselage', 0, 0, -6.0)), 0.5, 0.55, -0.1, -1));
    f.add(box(1.6, 1.7, 7, black, ...at('fuselage', 0, 0, -0.3)));
    f.add(cone(0.45, 1.4, 8, black, ...at('fuselage', 0, -0.1, -9.6)));
    const canopy = taper(box(0.8, 0.6, 1.6, m.glass, ...at('fuselage', 0, 1.0, -5.0)), 0.6, 0.6, 0, -1);
    f.add(canopy);
    f.add(wheel(0.4, 0.3, m.dark, ...at('fuselage', 0, -1.15, -2.6)), wheel(0.25, 0.2, m.dark, ...at('fuselage', 0, -0.95, 6.6)));
    const e = g.engine;
    e.add(taper(box(1.6, 1.6, 6, black, ...at('engine', 0, 0, 4.0)), 0.6, 0.6, 0.05));
    for (const s of [-1, 1]) e.add(box(0.5, 0.9, 1.6, black, ...at('engine', s * 1.0, 0.1, 0.5)));   // intakes
    const hinges = [];
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const w = g['wing' + side];
      w.add(panel([at('wing' + side, s * 0.6, 0.6, -1.3), at('wing' + side, s * 15.8, 0.6, 0.3), at('wing' + side, s * 15.8, 0.6, 1.4), at('wing' + side, s * 0.6, 0.6, 2.2)], black));
      w.add(box(0.3, 0.3, 0.6, black, ...at('wing' + side, s * 15.7, 0.35, 0.8)));
      const h = hinge(w, at('wing' + side, s * 11, 0.6, 1.5), 'x', { roll: s * 0.4 });
      h.obj.add(box(5, 0.06, 0.35, m.grey, 0, 0, 0.15));
      hinges.push(h);
    }
    g.hstab.add(panel([at('hstab', -3.0, 0.6, 9.2), at('hstab', 3.0, 0.6, 9.2), at('hstab', 2.6, 0.6, 10.1), at('hstab', -2.6, 0.6, 10.1)], black));
    const el = hinge(g.hstab, at('hstab', 0, 0.6, 10.1), 'x', { pitch: -0.5 });
    el.obj.add(box(5.0, 0.05, 0.4, m.grey, 0, 0, 0.2));
    g.vstab.add(panel([at('vstab', 0, 0.8, 8.0), at('vstab', 0, 3.8, 9.4), at('vstab', 0, 3.8, 10.2), at('vstab', 0, 0.8, 10.4)], black));
    const ru = hinge(g.vstab, at('vstab', 0, 2.2, 10.3), 'y', { yaw: -0.5 });
    ru.obj.add(box(0.06, 2.4, 0.4, m.grey, 0, 0, 0.2));
    hinges.push(el, ru);
    return { root, parts: g, hinges, windshield: canopy };
  },
};
