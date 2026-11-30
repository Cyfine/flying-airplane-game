import { materials, box, taper, cone, panel, scaffold, hinge } from '../modelKit.js';

/**
 * Lun-class ekranoplan ("Caspian Sea Monster" family). 260 t, 8 jets, flying 4 m over the
 * water. In ground effect the wingtip vortices can't fully form, so induced drag collapses:
 * φ = (16h/b)² / (1 + (16h/b)²) — at h = 4 m, b = 44 m that's ~0.6 of the free-air value,
 * and lift rises because the air is rammed under the wing. Climb out of it and the same
 * machine needs far more power. The huge T-tail sits high, out of the ground effect, to
 * keep height stability.
 */
const parts = {
  fuselage: { mass: 170000, center: [0, 2, 0], half: [3.6, 3.6, 34], health: 3000 },
  engine:   { mass: 30000, center: [0, 7.5, -22], half: [6.5, 1.6, 3.5], health: 1500 },
  wingL:    { mass: 25000, center: [-12.5, 1.0, 2], half: [9, 0.7, 7], health: 1500 },
  wingR:    { mass: 25000, center: [12.5, 1.0, 2], half: [9, 0.7, 7], health: 1500 },
  hstab:    { mass: 8000, center: [0, 15, 30], half: [10, 0.4, 4], health: 900 },
  vstab:    { mass: 6000, center: [0, 9.5, 29], half: [0.5, 6, 5], health: 900 },
};

export default {
  id: 'ekranoplan',
  name: 'Ekranoplan',
  tagline: '260 tonnes, 4 m over the water. Ground effect cuts the induced drag — climb out and it struggles.',
  stats: { speed: 4, agility: 0, stability: 3, glide: 2 },
  parts,
  mac: 13,
  wig: { span: 44, chord: 13, k: 9 },   // stronger than McCormick's 16: at h/c ≈ 0.3 the chord-scale ram effect dominates
  surfaces: [
    { name: 'wingL', part: 'wingL', pos: [-12, 1.0, -1.0], normal: [0, 1, 0], area: 270, aspect: 3.2, cla: 4.0, incidence: 0.05, stall: 0.24, cd0: 0.009, chord: 13, mix: { roll: 0.06 } },
    { name: 'wingR', part: 'wingR', pos: [12, 1.0, -1.0], normal: [0, 1, 0], area: 270, aspect: 3.2, cla: 4.0, incidence: 0.05, stall: 0.24, cd0: 0.009, chord: 13, mix: { roll: -0.06 } },
    { name: 'hstab', part: 'hstab', pos: [0, 15, 29], normal: [0, 1, 0], area: 115, aspect: 3.6, cla: 3.6, incidence: 0, stall: 0.3, cd0: 0.008, downwash: true, chord: 6, mix: { pitch: -0.25 } },
    { name: 'vstab', part: 'vstab', pos: [0, 9.5, 29], normal: [1, 0, 0], area: 65, aspect: 1.5, cla: 3, incidence: 0, stall: 0.36, cd0: 0.008, mix: { yaw: -0.3 } },
  ],
  probes: [
    { part: 'fuselage', kind: 'float', pos: [-2.6, -1.5, -22] },
    { part: 'fuselage', kind: 'float', pos: [2.6, -1.5, -22] },
    { part: 'fuselage', kind: 'float', pos: [-2.6, -1.6, 0] },
    { part: 'fuselage', kind: 'float', pos: [2.6, -1.6, 0] },
    { part: 'fuselage', kind: 'float', pos: [-2.6, -1.2, 20] },
    { part: 'fuselage', kind: 'float', pos: [2.6, -1.2, 20] },
    { part: 'wingL', kind: 'float', pos: [-20, -0.2, 3] },
    { part: 'wingR', kind: 'float', pos: [20, -0.2, 3] },
    { part: 'fuselage', kind: 'hard', pos: [0, 0, -35] },
    { part: 'fuselage', kind: 'hard', pos: [0, 5.5, -18] },
    { part: 'hstab', kind: 'hard', pos: [-10, 15, 30] },
    { part: 'hstab', kind: 'hard', pos: [10, 15, 30] },
  ],
  floatArea: 55,
  // Calibrated to the Lun: 8 × NK-87 at 127.5 kN (take-off rating, no reheat used), thrust falling
  // with speed like any turbofan; the big hull + 8 nacelles give C_D0 ≈ 0.08, so full power tops out
  // near the real 550 km/h. Out of ground effect it CAN climb (T/W ≈ 0.25 vs L/D ≈ 5) — slowly, thirstily.
  engine: { kind: 'jet', dryThrust: 1020000, abThrust: 1020000, noAb: true, ram: -1 / 400, spool: 4, idle: 0.05, burnFull: 0.25, burnIdle: 0.03, burnAb: 0.3 },
  bodyDrag: { forward: 39, side: 300, vertical: 600, cp: 4 },
  trimSpeed: 120,
  maxG: 2.2,
  vne: 200,
  aeroelastic: { fh: 2, vdRatio: 2.2 },   // first wing-bending frequency (Hz); torsion stiffness is set by the divergence target
  law: 'SAS',        // as built: the pilot's controls plus an analogue autopilot that damps and steadies — no fly-by-wire
  fbw: { pMax: 0.35, kq: 2.5, kp: 2, kr: 1.5 },
  start: { speed: 115, agl: 4.5, overWater: true, throttle: 0.85, fallbackSpeed: 125, fallbackAgl: 60 },
  eye: [0, 6.5, -27],
  camera: { dist: 125, height: 28 },
  wingtips: [[-21, 1.0, 6], [21, 1.0, 6]],
  smokePos: [0, 2, 35],

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const f = g.fuselage;
    f.add(taper(box(7, 7, 18, m.white, ...at('fuselage', 0, 2.5, -25)), 0.65, 0.7, -0.3, -1));
    f.add(box(7, 7.2, 34, m.white, ...at('fuselage', 0, 2.5, 1)));
    f.add(taper(box(6.5, 6.5, 16, m.white, ...at('fuselage', 0, 3.0, 26)), 0.4, 0.6, 1.2));
    f.add(box(7.1, 1.6, 64, m.teal, ...at('fuselage', 0, -0.6, 0)));                       // hull, boot-topping
    const canopy = box(3, 1.0, 2.5, m.glass, ...at('fuselage', 0, 6.4, -27));
    f.add(canopy);
    for (let i = 0; i < 9; i++) f.add(box(7.15, 0.5, 0.9, m.navy, ...at('fuselage', 0, 4.0, -22 + i * 3.2)));   // windows
    // 8 engines on the canard pylon, blowing under the wing on take-off
    const e = g.engine;
    e.add(box(14, 1.0, 6, m.white, ...at('engine', 0, 7.0, -22)));
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
      const x = s * (1.4 + i * 1.65);
      e.add(box(1.4, 1.4, 5.5, m.grey, ...at('engine', x, 8.2, -22)));
      e.add(cone(0.6, 0.8, 8, m.darkGrey, ...at('engine', x, 8.2, -25), true));
    }
    const hinges = [];
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const w = g['wing' + side];
      w.add(panel([at('wing' + side, s * 3.5, 1.0, -8), at('wing' + side, s * 21, 1.0, -2), at('wing' + side, s * 21, 1.0, 7), at('wing' + side, s * 3.5, 1.0, 9)], m.white));
      w.add(box(1.2, 2.2, 6, m.white, ...at('wing' + side, s * 20.5, 0.0, 2)));            // tip float
      const h = hinge(w, at('wing' + side, s * 15, 1.0, 7.2), 'x', { roll: s * 0.4 });
      h.obj.add(box(8, 0.3, 1.6, m.grey, 0, 0, 0.7));
      hinges.push(h);
    }
    g.vstab.add(panel([at('vstab', 0, 4, 23), at('vstab', 0, 15, 27), at('vstab', 0, 15, 33), at('vstab', 0, 4, 34)], m.white));
    g.hstab.add(panel([at('hstab', -10, 15, 27.5), at('hstab', 10, 15, 27.5), at('hstab', 9, 15, 32.5), at('hstab', -9, 15, 32.5)], m.white));
    const el = hinge(g.hstab, at('hstab', 0, 15, 32.5), 'x', { pitch: -0.5 });
    el.obj.add(box(17, 0.2, 1.8, m.teal, 0, 0, 0.9));
    const ru = hinge(g.vstab, at('vstab', 0, 9.5, 33.5), 'y', { yaw: -0.5 });
    ru.obj.add(box(0.3, 9, 1.8, m.teal, 0, 0, 0.9));
    hinges.push(el, ru);
    return { root, parts: g, hinges, windshield: canopy };
  },
};
