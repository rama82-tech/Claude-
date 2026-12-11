import * as THREE from 'three';

let shared = null;
function material() {
  if (shared || typeof document === 'undefined') return shared;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 31);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)'); grad.addColorStop(0.6, 'rgba(0,0,0,0.3)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  shared = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false });
  return shared;
}

/** The round dark patch PS2 games drew under characters and cars instead of real-time shadows. */
export class BlobShadow {
  constructor(scene, width, length) {
    const m = material();
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m ?? new THREE.MeshBasicMaterial({ visible: false }));
    this.mesh.scale.set(width, 1, length);
    this.mesh.renderOrder = 3;
    scene.add(this.mesh);
  }
  /** Places the blob on the ground at (x, z); `yaw` turns it with the car. */
  update(x, groundY, z, yaw = 0) { this.mesh.position.set(x, groundY + 0.06, z); this.mesh.rotation.y = yaw; }
  setVisible(v) { this.mesh.visible = v; }
  dispose() { this.mesh.parent?.remove(this.mesh); this.mesh.geometry.dispose(); }
}
