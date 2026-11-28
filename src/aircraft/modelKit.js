import { Group, Mesh, BufferGeometry, Float32BufferAttribute, BoxGeometry, CylinderGeometry, ConeGeometry, CircleGeometry, MeshStandardMaterial, MeshBasicMaterial, DoubleSide } from 'three';

/** Shared low-poly building blocks for every aircraft model. */
export const PALETTE = {
  red: 0xf25346, white: 0xd8d0d1, brown: 0x59332e, pink: 0xf5986e, brownDark: 0x23190f, blue: 0x68c3c0,
  yellow: 0xf2c14e, navy: 0x2b3a67, grey: 0x8d96a3, darkGrey: 0x4a505c, teal: 0x2a9d8f, orange: 0xf4a261,
};

export function materials() {
  const m = (color, o = {}) => new MeshStandardMaterial({ color, flatShading: true, roughness: 0.65, metalness: 0.05, ...o });
  const out = {};
  for (const [k, v] of Object.entries(PALETTE)) out[k] = m(v);
  out.dark = m(PALETTE.brownDark, { roughness: 0.9 });
  out.metal = m(0x9aa3ad, { roughness: 0.35, metalness: 0.6 });
  out.glass = m(PALETTE.blue, { roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.7 });
  return out;
}

export function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new Mesh(new BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Shrink the +z (or -z) end of a box: the Aviator cabin trick. */
export function taper(mesh, sx, sy, dy = 0, end = 1) {
  const p = mesh.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) * end > 0) { p.setX(i, p.getX(i) * sx); p.setY(i, p.getY(i) * sy + dy); }
  }
  p.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
  return mesh;
}

export function wheel(r, w, material, x = 0, y = 0, z = 0) {
  const m = new Mesh(new CylinderGeometry(r, r, w, 10), material);
  m.rotation.z = Math.PI / 2;
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

export function cone(r, h, seg, material, x = 0, y = 0, z = 0, pointForward = true) {
  const m = new Mesh(new ConeGeometry(r, h, seg), material);
  m.rotation.x = pointForward ? -Math.PI / 2 : Math.PI / 2;
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

/** Two-blade propeller + translucent blur disc. */
export function propeller(mats, radius = 1.55) {
  const prop = new Group();
  prop.add(box(0.18, radius * 2, 0.12, mats.dark));
  prop.add(box(0.18, 0.5, 0.13, mats.white, 0, radius - 0.2, 0));
  prop.add(box(0.18, 0.5, 0.13, mats.white, 0, -radius + 0.2, 0));
  const disc = new Mesh(new CircleGeometry(radius + 0.05, 32), new MeshBasicMaterial({ color: 0x302820, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide }));
  disc.position.z = -0.02;
  return { prop, disc };
}

/** The pilot: pink head, brown hair that flutters with airspeed. */
export function pilot(mats) {
  const g = new Group();
  g.add(box(0.55, 0.55, 0.55, mats.pink));
  const hair = new Group();
  for (let i = 0; i < 12; i++) hair.add(box(0.16, 0.16, 0.16, mats.brown, -0.18 + (i % 3) * 0.18, 0.32, -0.18 + Math.floor(i / 3) * 0.12));
  hair.add(box(0.6, 0.12, 0.2, mats.brown, 0, 0.18, 0.25));
  g.add(hair);
  g.add(box(0.1, 0.1, 0.06, mats.dark, -0.13, 0.05, -0.29));
  g.add(box(0.1, 0.1, 0.06, mats.dark, 0.13, 0.05, -0.29));
  return { pilot: g, hair };
}

/**
 * Scaffolding: one Group per part, positioned at that part's centre of mass,
 * plus `at(part, x, y, z)` to convert body coordinates into the part's local frame.
 */
export function scaffold(partsSpec) {
  const root = new Group();
  const parts = {};
  for (const [name, p] of Object.entries(partsSpec)) {
    const g = new Group();
    g.name = name;
    g.position.fromArray(p.center);
    root.add(g);
    parts[name] = g;
  }
  const at = (name, x, y, z) => { const c = partsSpec[name].center; return [x - c[0], y - c[1], z - c[2]]; };
  return { root, parts, at };
}

/** A control surface on a hinge. mix = deflection response to {pitch, roll, yaw} inputs. */
export function hinge(parent, position, axis, mix) {
  const g = new Group();
  g.position.set(...position);
  parent.add(g);
  return { obj: g, axis, mix, group: g };
}

/** Flat convex polygon (fan-triangulated, double-sided): sails, Rogallo wings. */
export function panel(points, material, thickness = 0) {
  const pos = [];
  for (let i = 1; i < points.length - 1; i++) pos.push(...points[0], ...points[i], ...points[i + 1]);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const mat = material.clone(); mat.side = DoubleSide;
  const m = new Mesh(g, mat);
  m.castShadow = true;
  void thickness;
  return m;
}
