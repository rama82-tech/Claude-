import * as THREE from 'three';
import { surface } from '../engine/materials3.js';

const dark = () => surface(0x14141a);
const glass = () => surface(0x35506b, { roughness: 0.15, metalness: 0.5 });

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; return m;
}
const box = (w, h, d, mat, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);

/** A box whose top is pulled in: front/back shrink the top edge in z, side shrinks it in x. */
function tapered(w, h, d, { front = 1, back = 1, side = 1 }) {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) {
      p.setZ(i, p.getZ(i) * (p.getZ(i) > 0 ? front : back));
      p.setX(i, p.getX(i) * side);
    }
  }
  g.computeVertexNormals();
  return g;
}

function wheel(radius, spec) {
  const spin = new THREE.Group();
  const tire = new THREE.CylinderGeometry(radius, radius, 0.28, 14); tire.rotateZ(Math.PI / 2);
  spin.add(mesh(tire, dark()));
  const hub = new THREE.CylinderGeometry(radius * 0.55, radius * 0.55, 0.3, 8); hub.rotateZ(Math.PI / 2);
  spin.add(mesh(hub, surface(spec.kind === 'truck' ? 0x9a9a9a : 0xc9ccd2)));
  spin.add(box(0.31, radius * 0.18, radius * 0.9, dark(), 0, 0, 0)); // a spoke, so the spin is visible
  return spin;
}

/** Car body, cabin, lights and four wheels, built in code. Origin is the chassis centre; +z is forward. */
export function buildVehicleMesh(spec) {
  const root = new THREE.Group();
  // the physics box floats ~0.45 m above the ground on its suspension, so the visible shell hangs lower to meet the wheels
  const shell = new THREE.Group(); shell.position.y = 0.2 * spec.half.y - 0.4 - (spec.radius - 0.34); root.add(shell);
  const { half: h } = spec;
  const paint = surface(spec.color, { roughness: 0.4, metalness: 0.3 });
  const trim = dark();
  const kind = spec.kind || 'sedan';

  // lower body with a lower, tapered hood and tail, plus a darker skirt
  shell.add(mesh(tapered(h.x * 2, h.y * 1.4, h.z * 2, { front: 0.93, back: 0.95, side: 0.96 }), paint, 0, -h.y * 0.1, 0));
  shell.add(box(h.x * 2.03, h.y * 0.28, h.z * 1.9, trim, 0, -h.y * 0.62, 0));
  // cabin: glass greenhouse with a body-coloured roof slab
  const c = spec.cabin;
  const cabY = h.y * 0.6 + c.h / 2 - 0.05;
  const rake = kind === 'truck' ? { front: 0.92, back: 0.95, side: 0.94 } : { front: 0.7, back: 0.8, side: 0.88 };
  shell.add(mesh(tapered(h.x * 1.8, c.h, c.len, rake), glass(), 0, cabY, c.back));
  const roofW = h.x * 1.8 * rake.side;
  shell.add(box(roofW + 0.02, 0.05, c.len * Math.min(rake.front, rake.back) + 0.02, paint, 0, cabY + c.h / 2 + 0.02, c.back));
  // bumpers, grille, plate
  shell.add(box(h.x * 2.06, h.y * 0.35, 0.16, trim, 0, -h.y * 0.5, h.z + 0.02));
  shell.add(box(h.x * 2.06, h.y * 0.35, 0.16, trim, 0, -h.y * 0.5, -h.z - 0.02));
  shell.add(box(h.x * 1.1, h.y * 0.3, 0.04, trim, 0, h.y * 0.12, h.z + 0.02));
  shell.add(box(0.5, 0.14, 0.02, surface(0xe8e8e0), 0, -h.y * 0.5, -h.z - 0.11));
  for (const x of [-0.65, 0.65]) {
    shell.add(box(0.3, 0.14, 0.06, surface(0xfff2c0, { emissive: 0xffe9a0 }), x * h.x, h.y * 0.1, h.z + 0.02));
    shell.add(box(0.3, 0.12, 0.06, surface(0xaa1111, { emissive: 0x660000 }), x * h.x, h.y * 0.1, -h.z - 0.02));
    shell.add(box(0.12, 0.1, 0.18, paint, x * h.x * 1.45, h.y * 0.55, c.back + c.len * 0.45)); // mirrors
  }
  if (kind === 'sports') {
    shell.add(box(h.x * 1.7, 0.05, 0.3, trim, 0, h.y * 0.95, -h.z + 0.25)); // spoiler wing
    for (const x of [-0.6, 0.6]) shell.add(box(0.05, 0.16, 0.1, trim, x * h.x, h.y * 0.8, -h.z + 0.25));
    shell.add(box(0.28, 0.02, h.z * 1.4, surface(0xf4f4f4), 0, h.y * 0.72, h.z * 0.35)); // racing stripe
  }
  if (kind === 'truck') {
    const bedLen = h.z + c.back - c.len / 2 - 0.1;
    const bedZ = -h.z + bedLen / 2 + 0.1;
    shell.add(box(h.x * 1.95, 0.08, bedLen, trim, 0, h.y * 0.62, bedZ));                   // load floor
    for (const x of [-1, 1]) shell.add(box(0.08, 0.5, bedLen, paint, x * h.x * 0.95, h.y * 0.62 + 0.25, bedZ)); // side walls
    shell.add(box(h.x * 1.9, 0.5, 0.08, paint, 0, h.y * 0.62 + 0.25, -h.z + 0.14));        // tailgate
    shell.add(box(h.x * 1.9, 0.5, 0.08, paint, 0, h.y * 0.62 + 0.25, c.back - c.len / 2 - 0.05)); // headboard
  }

  const wheels = [];
  for (let i = 0; i < 4; i++) {
    const pivot = new THREE.Group();
    const spin = wheel(spec.radius, { kind });
    spin.position.x = (i % 2 === 0 ? 1 : -1) * 0.09; // wheels stand just proud of the body sides
    pivot.add(spin);
    root.add(pivot);
    wheels.push({ pivot, spin });
  }
  return { root, wheels };
}
