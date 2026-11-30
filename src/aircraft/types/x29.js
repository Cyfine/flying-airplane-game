import { BufferGeometry, BufferAttribute, Mesh, MeshBasicMaterial, CylinderGeometry, Color, AdditiveBlending, Group } from 'three';
import { materials, box, taper, wheel, cone, scaffold, hinge } from '../modelKit.js';

/**
 * Grumman X-29 (1984): forward-swept wing + all-moving canards + strake flaps.
 *  - CG ~0.9 m behind the neutral point (≈ −40 % MAC here; the real aircraft was about −35 %).
 *    Without the flight control computer it diverges in a fraction of a second.
 *  - Forward sweep makes the wing ROOT stall first, so the outboard flaperons keep working at
 *    high AoA (the opposite of a swept-back wing). Modelled with two strips per side.
 *  - Canard ahead of the CG lifts UP to raise the nose: no trim-drag penalty, but it adds to
 *    the instability. The computer moves it constantly even when the stick is still.
 */
const parts = {
  fuselage: { mass: 4800, center: [0, 0.1, -1.1], half: [0.8, 0.9, 6.8], health: 220 },
  engine:   { mass: 1500, center: [0, 0.05, 3.8], half: [0.65, 0.65, 1.6], health: 140 },
  wingL:    { mass: 380, center: [-2.4, -0.05, 0.4], half: [1.8, 0.12, 1.4], health: 130 },
  wingR:    { mass: 380, center: [2.4, -0.05, 0.4], half: [1.8, 0.12, 1.4], health: 130 },
  canardL:  { mass: 110, center: [-1.6, 0.15, -2.5], half: [0.85, 0.06, 0.6], health: 90 },
  canardR:  { mass: 110, center: [1.6, 0.15, -2.5], half: [0.85, 0.06, 0.6], health: 90 },
  vstab:    { mass: 140, center: [0, 1.7, 5.4], half: [0.08, 1.2, 1.1], health: 90 },
  gearN:    { mass: 60, center: [0, -1.25, -4.5], half: [0.15, 0.6, 0.25], health: 90 },
  gearL:    { mass: 90, center: [-1.1, -1.2, 1.6], half: [0.2, 0.6, 0.3], health: 100 },
  gearR:    { mass: 90, center: [1.1, -1.2, 1.6], half: [0.2, 0.6, 0.3], health: 100 },
};

/** Forward-swept trapezoid panel (thin prism). Tip leading edge is AHEAD of the root's. */
function fswPanel(s, material) {
  const t = 0.11;
  const A = [0.8 * s, 0, -0.1], B = [0.8 * s, 0, 2.6], C = [4.2 * s, 0, -0.7], D = [4.2 * s, 0, -1.7];
  const up = (p, d) => [p[0], p[1] + d, p[2]];
  const [Au, Bu, Cu, Du, Ad, Bd, Cd, Dd] = [up(A, t), up(B, t * 0.6), up(C, 0.03), up(D, 0.04), up(A, -t), up(B, -t * 0.6), up(C, -0.03), up(D, -0.04)];
  const v = [];
  const quad = (a, b, c, d) => v.push(...a, ...b, ...c, ...a, ...c, ...d);
  if (s > 0) { quad(Au, Bu, Cu, Du); quad(Ad, Dd, Cd, Bd); quad(Au, Du, Dd, Ad); quad(Bu, Bd, Cd, Cu); quad(Du, Cu, Cd, Dd); }
  else { quad(Au, Du, Cu, Bu); quad(Ad, Bd, Cd, Dd); quad(Au, Ad, Dd, Du); quad(Bu, Cu, Cd, Bd); quad(Du, Dd, Cd, Cu); }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(v), 3));
  g.computeVertexNormals();
  const m = new Mesh(g, material);
  m.castShadow = m.receiveShadow = true;
  return m;
}

export default {
  id: 'x29',
  name: 'X-29',
  tagline: 'Forward-swept, canard, −35 % static margin. Flyable only through the computer — try SAS or DIRECT (L).',
  stats: { speed: 5, agility: 5, stability: 0, glide: 1 },
  parts,
  mac: 2.25,
  mcrit: 0.82,              // supercritical airfoil: drag rise delayed
  actuatorRate: 5,
  surfaces: [
    { name: 'wingInL', part: 'wingL', pos: [-1.65, -0.05, 0.07], normal: [0, 1, 0], area: 4.2, aspect: 4, cla: 3.8, incidence: 0.02, stall: 0.30, cd0: 0.008, chord: 2.3, mix: { roll: 0.04 } },
    { name: 'wingInR', part: 'wingR', pos: [1.65, -0.05, 0.07], normal: [0, 1, 0], area: 4.2, aspect: 4, cla: 3.8, incidence: 0.02, stall: 0.30, cd0: 0.008, chord: 2.3, mix: { roll: -0.04 } },
    { name: 'wingOutL', part: 'wingL', pos: [-3.35, -0.05, -0.94], normal: [0, 1, 0], area: 4.6, aspect: 4, cla: 3.8, incidence: 0.02, stall: 0.42, cd0: 0.008, chord: 1.45, mix: { roll: 0.13 } },
    { name: 'wingOutR', part: 'wingR', pos: [3.35, -0.05, -0.94], normal: [0, 1, 0], area: 4.6, aspect: 4, cla: 3.8, incidence: 0.02, stall: 0.42, cd0: 0.008, chord: 1.45, mix: { roll: -0.13 } },
    { name: 'canardL', part: 'canardL', pos: [-1.6, 0.15, -2.55], normal: [0, 1, 0], area: 1.8, aspect: 3, cla: 3.5, incidence: 0, stall: 0.5, cd0: 0.008, chord: 1.2, mix: { pitch: 0.55 } },
    { name: 'canardR', part: 'canardR', pos: [1.6, 0.15, -2.55], normal: [0, 1, 0], area: 1.8, aspect: 3, cla: 3.5, incidence: 0, stall: 0.5, cd0: 0.008, chord: 1.2, mix: { pitch: 0.55 } },
    { name: 'strake', part: 'fuselage', pos: [0, -0.15, 6.3], normal: [0, 1, 0], area: 1.4, aspect: 2, cla: 3.0, incidence: 0, stall: 0.4, cd0: 0.006, chord: 0.8, downwash: true, mix: { pitch: -0.45 } },
    { name: 'vstab', part: 'vstab', pos: [0, 1.7, 5.4], normal: [1, 0, 0], area: 3.6, aspect: 1.5, cla: 2.6, incidence: 0, stall: 0.45, cd0: 0.008, chord: 2.0, mix: { yaw: -0.3 } },
  ],
  probes: [
    { part: 'gearL', kind: 'gear', pos: [-1.1, -1.95, 1.6] },
    { part: 'gearR', kind: 'gear', pos: [1.1, -1.95, 1.6] },
    { part: 'gearN', kind: 'nose', pos: [0, -1.95, -4.5], steer: 0.35 },
    { part: 'fuselage', kind: 'hard', pos: [0, 0.0, -7.3] },
    { part: 'fuselage', kind: 'hard', pos: [0, 1.2, -3.7] },
    { part: 'fuselage', kind: 'hard', pos: [0, -0.95, 0.3] },
    { part: 'engine', kind: 'skid', pos: [0, -0.8, 6.0] },
    { part: 'wingL', kind: 'hard', pos: [-4.2, -0.05, -1.2] },
    { part: 'wingR', kind: 'hard', pos: [4.2, -0.05, -1.2] },
    { part: 'wingL', kind: 'hard', pos: [-2.0, -0.1, 0.8] },
    { part: 'wingR', kind: 'hard', pos: [2.0, -0.1, 0.8] },
    { part: 'canardL', kind: 'hard', pos: [-2.45, 0.15, -2.4] },
    { part: 'canardR', kind: 'hard', pos: [2.45, 0.15, -2.4] },
    { part: 'vstab', kind: 'hard', pos: [0, 2.9, 6.0] },
  ],
  engine: { kind: 'jet', dryThrust: 47000, abThrust: 71000, spool: 1.4, idle: 0.06, burnFull: 0.4, burnIdle: 0.05, burnAb: 0.9 },
  bodyDrag: { forward: 0.8, side: 8, vertical: 12, cp: 0.6 },   // slender nose, fat engine/intake section: crossflow centroid aft of the CG
  trimSpeed: 130,
  maxG: 8,
  vne: 400,
  aeroelastic: { fh: 9, sweep: -0.52, kappa: 0.15 },   // 30° forward sweep; composite tailoring cuts the bend–twist coupling   // never-exceed speed (m/s): flutter beyond
  law: 'NORMAL',     // as built: triplex fly-by-wire — nobody could fly it without
  fbw: { takeoff: true, alphaMax: 0.26, pMax: 3.2, kq: 7, kp: 7, kr: 3, damp: [3, 4, 2] },
  start: { speed: 160, agl: 2500 },   // test range altitude: a departure costs ~1 km
  eye: [0, 1.25, -3.7],
  camera: { dist: 24, height: 5.2 },
  wingtips: [[-4.2, -0.05, -0.8], [4.2, -0.05, -0.8]],
  smokePos: [0, 0.05, 7.0],
  engineSmokePos: [0, 0.6, 4.2],
  nozzle: [0, 0.05, 6.7],
  // Spin chute on the tail boom: CdS ≈ 0.6 × 15 m² canopy; risers rated ~60 kN
  // (q̄ ≈ 6.7 kPa → ~380 km/h at sea level). Deploy slow, or lose it.
  spinChute: { pos: [0, 0.6, 7.0], cds: 9, maxLoad: 60000, inflateTime: 0.8, riser: 14 },

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const f = g.fuselage;
    f.add(taper(box(1.5, 1.45, 7.0, m.white, ...at('fuselage', 0, 0.1, -3.4)), 0.4, 0.45, 0.08, -1));
    f.add(box(1.6, 1.45, 4.2, m.white, ...at('fuselage', 0, 0.1, 1.9)));
    f.add(cone(0.36, 1.3, 8, m.navy, ...at('fuselage', 0, 0.0, -7.4)));
    const canopy = taper(box(0.72, 0.62, 2.4, m.glass, ...at('fuselage', 0, 0.95, -3.9)), 0.5, 0.4, -0.1, -1);
    f.add(canopy);
    for (const s of [-1, 1]) {
      f.add(taper(box(0.6, 1.0, 2.8, m.grey, ...at('fuselage', s * 1.0, -0.05, -0.9)), 1, 1, 0, -1));   // intakes
      f.add(box(0.6, 0.12, 4.6, m.white, ...at('fuselage', s * 1.05, -0.2, 3.9)));                        // strakes
    }
    f.add(box(1.62, 0.14, 7.0, m.navy, ...at('fuselage', 0, -0.4, -1.6)));
    const sf = hinge(f, at('fuselage', 0, -0.2, 6.2), 'x', { pitch: -0.5 });
    sf.obj.add(box(2.5, 0.08, 0.7, m.navy, 0, 0, 0.35));

    const e = g.engine;
    e.add(taper(box(1.45, 1.3, 2.8, m.white, ...at('engine', 0, 0.05, 4.4)), 0.75, 0.75, 0));
    const noz = new Mesh(new CylinderGeometry(0.55, 0.45, 0.8, 10, 1, true), m.metal);
    noz.rotation.x = Math.PI / 2;
    noz.position.set(...at('engine', 0, 0.05, 6.3));
    e.add(noz);
    const burner = new Mesh(new CylinderGeometry(0.38, 0.05, 3.0, 10, 1, true), new MeshBasicMaterial({ color: new Color(3.5, 1.6, 0.6), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }));
    burner.rotation.x = -Math.PI / 2;
    burner.position.set(...at('engine', 0, 0.05, 8.1));
    burner.layers.set(1);
    e.add(burner);

    const hinges = [];
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const w = g['wing' + side];
      const panel = fswPanel(s, m.white);
      panel.position.set(...at('wing' + side, 0, -0.05, 0));
      w.add(panel);
      w.add(box(0.12, 0.24, 1.0, m.navy, ...at('wing' + side, s * 4.15, -0.05, -1.2)));
      // flaperons along the forward-swept trailing edge (outer strip carries most roll)
      const fl = hinge(w, at('wing' + side, s * 3.1, -0.05, 0.25), 'x', { roll: s * 0.5 });
      const flap = box(1.9, 0.07, 0.45, m.grey, 0, 0, 0.22);
      flap.rotation.y = s * 0.55;
      fl.obj.add(flap);
      hinges.push(fl);
      // all-moving canard on a pivot
      const c = g['canard' + side];
      const pivot = new Group();
      pivot.position.set(...at('canard' + side, s * 1.6, 0.15, -2.5));
      c.add(pivot);
      const cn = taper(box(1.7, 0.08, 1.3, m.white, s * 0.05, 0, 0), 1, 1, 0);
      pivot.add(cn);
      pivot.add(box(0.3, 0.09, 1.32, m.navy, s * 0.7, 0, 0));
      hinges.push({ obj: pivot, axis: 'x', mix: { pitch: 0.9 } });
    }
    hinges.push(sf);
    g.vstab.add(taper(box(0.14, 2.4, 2.4, m.white, ...at('vstab', 0, 1.7, 5.2)), 1, 1, 0, -1));
    g.vstab.add(box(0.15, 0.5, 1.0, m.navy, ...at('vstab', 0, 2.6, 5.6)));
    const ru = hinge(g.vstab, at('vstab', 0, 1.6, 6.3), 'y', { yaw: -0.5 });
    ru.obj.add(box(0.1, 1.8, 0.45, m.grey, 0, 0, 0.22));
    hinges.push(ru);
    g.gearN.add(box(0.12, 1.1, 0.12, m.metal, 0, 0.1, 0), wheel(0.3, 0.18, m.dark, 0, -0.4, 0));
    for (const side of ['L', 'R']) g['gear' + side].add(box(0.14, 1.1, 0.16, m.metal, 0, 0.15, 0), wheel(0.36, 0.24, m.dark, 0, -0.38, 0));
    return { root, parts: g, hinges, windshield: canopy, burner };
  },
};
