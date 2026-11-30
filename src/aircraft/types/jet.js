import { BufferGeometry, BufferAttribute, Mesh, MeshBasicMaterial, CylinderGeometry, Color, AdditiveBlending } from 'three';
import { materials, box, taper, wheel, cone, scaffold, hinge } from '../modelKit.js';

/**
 * Tailless delta jet. Low aspect ratio (~2.2): shallow lift slope but it keeps lifting to
 * ~32° AoA (leading-edge vortex lift), and induced drag at high AoA is enormous — hard
 * turns bleed energy fast. Pitch AND roll come from the same trailing-edge elevons
 * (control mixing). Turbofan thrust barely changes with speed but spools slowly;
 * afterburner above 85 % throttle.
 */
const parts = {
  fuselage: { mass: 3200, center: [0, 0.1, 0.0], half: [0.85, 0.9, 6.0], health: 220 },
  engine:   { mass: 1300, center: [0, 0.05, 4.2], half: [0.7, 0.7, 1.5], health: 140 },
  wingL:    { mass: 450, center: [-2.7, -0.15, 2.4], half: [2.0, 0.12, 2.6], health: 140 },
  wingR:    { mass: 450, center: [2.7, -0.15, 2.4], half: [2.0, 0.12, 2.6], health: 140 },
  vstab:    { mass: 120, center: [0, 1.7, 4.6], half: [0.08, 1.2, 1.3], health: 90 },
  gearN:    { mass: 60, center: [0, -1.25, -3.6], half: [0.15, 0.6, 0.25], health: 90 },
  gearL:    { mass: 90, center: [-1.5, -1.2, 1.6], half: [0.2, 0.6, 0.3], health: 100 },
  gearR:    { mass: 90, center: [1.5, -1.2, 1.6], half: [0.2, 0.6, 0.3], health: 100 },
};

function deltaPanel(side, material) {
  // thin prism: root chord from z=-0.6 to z=5.0 at x=0.7, tip at x=4.8, z=4.6
  const s = side;
  const t = 0.12;
  const A = [0.7 * s, 0, -0.6], B = [0.7 * s, 0, 5.0], C = [4.8 * s, 0, 4.5];
  const up = (p, d) => [p[0], p[1] + d, p[2]];
  const v = [];
  const tri = (a, b, c) => v.push(...a, ...b, ...c);
  const [Au, Bu, Cu, Ad, Bd, Cd] = [up(A, t), up(B, t * 0.6), up(C, 0.02), up(A, -t), up(B, -t * 0.6), up(C, -0.02)];
  if (s > 0) { tri(Au, Bu, Cu); tri(Ad, Cd, Bd); tri(Au, Cu, Cd); tri(Au, Cd, Ad); tri(Bu, Bd, Cd); tri(Bu, Cd, Cu); }
  else { tri(Au, Cu, Bu); tri(Ad, Bd, Cd); tri(Au, Cd, Cu); tri(Au, Ad, Cd); tri(Bu, Cd, Bd); tri(Bu, Cu, Cd); }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(v), 3));
  g.computeVertexNormals();
  const m = new Mesh(g, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export default {
  id: 'jet',
  name: 'Delta',
  tagline: 'Tailless delta jet with elevons and afterburner. 900 km/h, lands fast.',
  stats: { speed: 5, agility: 4, stability: 3, glide: 1 },
  parts,
  mac: 3.8,
  mcrit: 0.78,
  actuatorRate: 4,
  surfaces: [
    { name: 'wingL', part: 'wingL', pos: [-2.2, -0.15, 1.27], normal: [0, 1, 0], area: 16, aspect: 2.2, cla: 2.9, incidence: 0.01, stall: 0.55, cd0: 0.009, chord: 4.2 },
    { name: 'wingR', part: 'wingR', pos: [2.2, -0.15, 1.27], normal: [0, 1, 0], area: 16, aspect: 2.2, cla: 2.9, incidence: 0.01, stall: 0.55, cd0: 0.009, chord: 4.2 },
    { name: 'elevonL', part: 'wingL', pos: [-2.6, -0.15, 4.6], normal: [0, 1, 0], area: 2.2, aspect: 3, cla: 3.2, incidence: 0, stall: 0.6, cd0: 0.006, mix: { pitch: -0.2, roll: 0.22 } },
    { name: 'elevonR', part: 'wingR', pos: [2.6, -0.15, 4.6], normal: [0, 1, 0], area: 2.2, aspect: 3, cla: 3.2, incidence: 0, stall: 0.6, cd0: 0.006, mix: { pitch: -0.2, roll: -0.22 } },
    { name: 'vstab', part: 'vstab', pos: [0, 1.7, 4.8], normal: [1, 0, 0], area: 4.0, aspect: 1.3, cla: 2.4, incidence: 0, stall: 0.45, cd0: 0.008, mix: { yaw: -0.25 } },
  ],
  probes: [
    { part: 'gearL', kind: 'gear', pos: [-1.5, -1.95, 1.6] },
    { part: 'gearR', kind: 'gear', pos: [1.5, -1.95, 1.6] },
    { part: 'gearN', kind: 'nose', pos: [0, -1.95, -3.6], steer: 0.35 },
    { part: 'fuselage', kind: 'hard', pos: [0, 0.0, -6.6] },
    { part: 'fuselage', kind: 'hard', pos: [0, 1.15, -3.2] },
    { part: 'fuselage', kind: 'hard', pos: [0, -0.95, 0.4] },
    { part: 'engine', kind: 'skid', pos: [0, -0.75, 5.5] },
    { part: 'wingL', kind: 'hard', pos: [-4.7, -0.15, 4.4] },
    { part: 'wingR', kind: 'hard', pos: [4.7, -0.15, 4.4] },
    { part: 'wingL', kind: 'hard', pos: [-2.4, -0.2, 2.0] },
    { part: 'wingR', kind: 'hard', pos: [2.4, -0.2, 2.0] },
    { part: 'vstab', kind: 'hard', pos: [0, 2.9, 5.6] },
  ],
  engine: { kind: 'jet', dryThrust: 36000, abThrust: 60000, spool: 1.6, idle: 0.06, burnFull: 0.4, burnIdle: 0.05, burnAb: 0.9 },
  bodyDrag: { forward: 0.9, side: 9, vertical: 14 },
  trimSpeed: 115,
  maxG: 7.5,
  vne: 280,   // never-exceed speed (m/s): flutter beyond
  aeroelastic: { fh: 6, vdRatio: 2.6 },   // torsion/bending ≥ 2.5 keeps the modes apart (flutter); first wing-bending frequency (Hz); torsion stiffness is set by the divergence target
  law: 'NORMAL',
  fbw: { pMax: 2.6, alphaMax: 0.45 },
  start: { speed: 150, agl: 450 },
  eye: [0, 1.2, -2.8],
  camera: { dist: 26, height: 5.5 },
  wingtips: [[-4.7, -0.15, 4.6], [4.7, -0.15, 4.6]],
  smokePos: [0, 0.05, 6.2],
  engineSmokePos: [0, 0.6, 4.5],
  nozzle: [0, 0.05, 6.0],

  build() {
    const m = materials();
    const { root, parts: g, at } = scaffold(parts);
    const f = g.fuselage;
    f.add(taper(box(1.5, 1.4, 6.0, m.grey, ...at('fuselage', 0, 0.1, -2.6)), 0.45, 0.5, 0.1, -1));
    f.add(box(1.6, 1.4, 4.0, m.grey, ...at('fuselage', 0, 0.1, 2.3)));
    f.add(cone(0.42, 1.4, 8, m.darkGrey, ...at('fuselage', 0, 0.0, -6.2)));
    const canopy = taper(box(0.75, 0.6, 2.2, m.glass, ...at('fuselage', 0, 0.95, -3.0)), 0.5, 0.4, -0.1, -1);
    f.add(canopy);
    for (const s of [-1, 1]) f.add(taper(box(0.6, 0.9, 2.6, m.darkGrey, ...at('fuselage', s * 1.0, -0.05, -0.6)), 1, 1, 0, -1)); // intakes
    f.add(box(1.62, 0.12, 6.0, m.navy, ...at('fuselage', 0, -0.35, -0.6)));

    const e = g.engine;
    e.add(taper(box(1.5, 1.35, 3.0, m.grey, ...at('engine', 0, 0.05, 4.4)), 0.75, 0.75, 0));
    const noz = new Mesh(new CylinderGeometry(0.62, 0.5, 0.9, 10, 1, true), m.metal);
    noz.rotation.x = Math.PI / 2;
    noz.position.set(...at('engine', 0, 0.05, 6.1));
    e.add(noz);
    const burner = new Mesh(new CylinderGeometry(0.42, 0.05, 3.2, 10, 1, true), new MeshBasicMaterial({ color: new Color(3.5, 1.6, 0.6), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false }));
    burner.rotation.x = -Math.PI / 2;
    burner.position.set(...at('engine', 0, 0.05, 7.9));
    burner.layers.set(1);
    e.add(burner);

    const hinges = [];
    for (const [side, s] of [['L', -1], ['R', 1]]) {
      const w = g['wing' + side];
      const panel = deltaPanel(s, m.grey);
      panel.position.set(...at('wing' + side, 0, -0.15, 0));
      w.add(panel);
      w.add(box(0.12, 0.26, 1.4, m.navy, ...at('wing' + side, s * 4.6, -0.12, 4.0)));
      const h = hinge(w, at('wing' + side, s * 2.7, -0.15, 4.85), 'x', { pitch: -0.5, roll: s * 0.4 });
      h.obj.add(box(3.4, 0.08, 0.5, m.darkGrey, 0, 0, 0.25));
      hinges.push(h);
    }
    g.vstab.add(taper(box(0.14, 2.4, 2.6, m.grey, ...at('vstab', 0, 1.7, 4.4)), 1, 1, 0, -1));
    g.vstab.add(box(0.15, 0.4, 0.9, m.red, ...at('vstab', 0, 2.6, 5.0)));
    const ru = hinge(g.vstab, at('vstab', 0, 1.6, 5.7), 'y', { yaw: -0.5 });
    ru.obj.add(box(0.1, 1.8, 0.45, m.darkGrey, 0, 0, 0.22));
    hinges.push(ru);
    g.gearN.add(box(0.12, 1.1, 0.12, m.metal, 0, 0.1, 0), wheel(0.3, 0.18, m.dark, 0, -0.4, 0));
    for (const side of ['L', 'R']) g['gear' + side].add(box(0.14, 1.1, 0.16, m.metal, 0, 0.15, 0), wheel(0.38, 0.26, m.dark, 0, -0.38, 0));
    return { root, parts: g, hinges, windshield: canopy, burner };
  },
};
