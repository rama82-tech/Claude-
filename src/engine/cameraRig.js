const PITCH_MIN = -0.6, PITCH_MAX = 1.2;

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.yaw = 0;
    this.pitch = 0.35;
  }

  applyLook(dx, dy, sens = 0.0022) {
    this.yaw -= dx * sens;
    this.pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, this.pitch + dy * sens));
  }

  /** Third-person boom behind `target`; shortened when the physics world has geometry in the way. */
  follow(target, _dt, { distance, height = 0, physics = null }) {
    const px = target.x, py = target.y + height, pz = target.z;
    const cp = Math.cos(this.pitch);
    const dir = { x: Math.sin(this.yaw) * cp, y: Math.sin(this.pitch), z: Math.cos(this.yaw) * cp };
    let d = distance;
    const hit = physics?.raycast({ x: px, y: py, z: pz }, dir, distance);
    if (hit) d = Math.max(0.4, Math.min(distance, hit.distance - 0.3));
    this.camera.position.set(px + dir.x * d, py + dir.y * d, pz + dir.z * d);
    this.camera.lookAt(px, py, pz);
  }
}
