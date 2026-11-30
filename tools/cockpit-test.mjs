/**
 * From the pilot's seat, is any of the aircraft's own skin closer than the near plane?  node tools/cockpit-test.mjs
 * What is closer gets clipped, and through the hole you see the ground: a slit along the bottom of the screen.
 * Rays are cast through the picture (16:9, 21:9 and upright 9:16; densest along the bottom) against the model, canopy and pilot hidden
 * as they are in the cockpit view; the depth of the nearest hit must be beyond the near plane with some margin.
 */
import { PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three';
import { AIRCRAFT } from '../src/aircraft/types/index.js';

const NEAR = 0.4, MARGIN = 1.15, FOV = 70;     // 0.4 m is the cockpit near plane without a reversed depth buffer (0.2 m with one)
const only = process.argv[2];
let bad = 0;
for (const t of AIRCRAFT) {
  if (only && t.id !== only) continue;
  let m;
  try { m = t.build(); } catch (e) { console.log(`${t.id.padEnd(11)} cannot be built here: ${e.message}`); continue; }
  const root = m.root ?? m;
  root.updateMatrixWorld(true);
  const hidden = new Set();
  for (const h of [m.pilot, m.windshield]) h?.traverse((o) => hidden.add(o));
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && !hidden.has(o) && o.visible) meshes.push(o); });
  const eye = new Vector3().fromArray(t.eye);
  let least = Infinity, where = '';
  for (const aspect of [16 / 9, 21 / 9, 9 / 16]) {
    const cam = new PerspectiveCamera(FOV, aspect, 0.01, 1000);
    cam.position.copy(eye);
    cam.lookAt(eye.x, eye.y - 0.8, eye.z - 50);          // the cockpit view looks 0.8 m down at 50 m
    cam.updateMatrixWorld(true);
    const fwd = cam.getWorldDirection(new Vector3()), ray = new Raycaster();
    for (const y of [-1, -0.94, -0.85, -0.7, -0.5, -0.2, 0.2, 0.6, 1]) {
      for (let i = 0; i <= 24; i++) {
        const x = -1 + i / 12;
        ray.setFromCamera(new Vector2(x, y), cam);
        const hit = ray.intersectObjects(meshes, false)[0];
        if (!hit) continue;
        const depth = hit.point.clone().sub(eye).dot(fwd);
        if (depth < least) { least = depth; where = `${aspect > 2 ? '21:9' : aspect > 1 ? '16:9' : '9:16'} x ${x.toFixed(2)} y ${y}`; }
      }
    }
  }
  const ok = least > NEAR * MARGIN;
  if (!ok) bad++;
  console.log(`${t.id.padEnd(11)} eye [${t.eye.join(', ')}]  nearest skin at depth ${least === Infinity ? '—' : least.toFixed(2) + ' m'}  ${ok ? '' : `✗ inside the near plane (${NEAR} m): ${where}`}`);
}
console.log(bad ? `\n${bad} aircraft show through from the cockpit` : '\nno aircraft shows through from the cockpit');
process.exit(bad ? 1 : 0);
