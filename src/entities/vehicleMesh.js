import * as THREE from 'three';

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.2, ...extra });

/** Car body, cabin, lights and four wheels, built in code. Origin is the chassis centre; +z is forward. */
export function buildVehicleMesh(spec) {
  const root = new THREE.Group();
  const { half: h } = spec;
  const body = new THREE.Mesh(new THREE.BoxGeometry(h.x * 2, h.y * 1.4, h.z * 2), mat(spec.color));
  body.position.y = -h.y * 0.1; body.castShadow = true; root.add(body);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(h.x * 1.8, spec.cabin.h, spec.cabin.len), mat(0x1c2733, { roughness: 0.2, metalness: 0.6 }));
  cab.position.set(0, h.y * 0.6 + spec.cabin.h / 2 - 0.05, spec.cabin.back); cab.castShadow = true; root.add(cab);
  for (const x of [-0.6, 0.6]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.05), mat(0xfff2c0, { emissive: 0xffe9a0, emissiveIntensity: 0.6 }));
    head.position.set(x * h.x, 0, h.z + 0.01); root.add(head);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.05), mat(0xaa1111, { emissive: 0x660000, emissiveIntensity: 0.6 }));
    tail.position.set(x * h.x, 0, -h.z - 0.01); root.add(tail);
  }
  const wheels = [];
  const geo = new THREE.CylinderGeometry(spec.radius, spec.radius, 0.28, 16);
  geo.rotateZ(Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const pivot = new THREE.Group();
    const w = new THREE.Mesh(geo, mat(0x15151a, { roughness: 0.9 }));
    w.castShadow = true;
    pivot.add(w);
    root.add(pivot);
    wheels.push({ pivot, spin: w });
  }
  return { root, wheels };
}
