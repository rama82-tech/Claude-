import { VEHICLE_TYPES } from './vehicleTypes.js';
import { buildVehicleMesh } from './vehicleMesh.js';
import { BlobShadow } from '../engine/blobShadow.js';
import { PS2 } from '../engine/style.js';
import { instantiateVehicleModel } from './vehicleModels.js';
import { createHealth } from '../gameplay/health.js';
import { insideAnyBuilding } from './spawn.js';

const REST = 0.5;            // suspension travel (m)
const MU = 1.3;              // tyre friction coefficient
const GRIP_LOSS_HANDBRAKE = 0.35;
let nextId = 1000;

const rot = (q, v) => { // rotate vector v by quaternion q
  const { x, y, z, w } = q;
  const tx = 2 * (y * v.z - z * v.y), ty = 2 * (z * v.x - x * v.z), tz = 2 * (x * v.y - y * v.x);
  return { x: v.x + w * tx + (y * tz - z * ty), y: v.y + w * ty + (z * tx - x * tz), z: v.z + w * tz + (x * ty - y * tx) };
};
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const quatFromEuler = (yaw, pitch, roll) => { // yaw about Y, pitch about X, roll about Z
  const c1 = Math.cos(yaw / 2), s1 = Math.sin(yaw / 2), c2 = Math.cos(pitch / 2), s2 = Math.sin(pitch / 2), c3 = Math.cos(roll / 2), s3 = Math.sin(roll / 2);
  return { x: s2 * c1 * c3 + c2 * s1 * s3, y: c2 * s1 * c3 - s2 * c1 * s3, z: c2 * c1 * s3 - s2 * s1 * c3, w: c2 * c1 * c3 + s2 * s1 * s3 };
};

export function applyCrashDamage(v, impactSpeed) {
  const dmg = Math.max(0, impactSpeed - 6) * 4;
  if (dmg <= 0 || v.wrecked) return;
  v.health.damage(dmg);
  if (v.health.dead) v.wrecked = true;
}

export function nearestEnterable(playerPos, vehicles, maxDist = 3) {
  let best = null, bd = maxDist;
  for (const v of vehicles) {
    if (v.wrecked) continue;
    const p = v.position();
    const d = Math.hypot(p.x - playerPos.x, p.z - playerPos.z);
    if (d <= bd) { bd = d; best = v; }
  }
  return best;
}

/** A standing spot beside the car (door side first), never inside a building or in water. */
export function exitPosition(v, layout) {
  const p = v.position(), r = v.right();
  const ok = (x, z) => layout.heightAt(x, z) > layout.waterLevel + 0.3 && !insideAnyBuilding(layout, x, layout.heightAt(x, z) + 1, z);
  const flipped = v.isFlipped?.();
  const first = [[-2.2, 0], [2.2, 0], [0, 3.2], [0, -3.2]];
  for (const [side, fwd] of flipped ? first.slice(0, 2) : first) {
    const x = p.x + r.x * side - r.z * fwd, z = p.z + r.z * side + r.x * fwd;
    if (ok(x, z)) return { x, y: layout.heightAt(x, z), z };
  }
  for (let radius = 3; radius <= 15; radius += 1.5) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const x = p.x + Math.cos(a) * radius, z = p.z + Math.sin(a) * radius;
      if (ok(x, z)) return { x, y: layout.heightAt(x, z), z };
    }
  }
  return { x: p.x, y: Math.max(layout.heightAt(p.x, p.z), layout.waterLevel) + 3, z: p.z };
}

export class Vehicle {
  constructor(ctx, type, pos, yaw) {
    this.id = nextId++;
    this.kind = 'car';
    this.type = type;
    this.ctx = ctx;
    this.spec = VEHICLE_TYPES[type];
    this.health = createHealth(this.spec.hp);
    this.throttle = 0; this.brake = 0; this.steer = 0; this.handbrake = false;
    this.wrecked = false; this.driver = null;
    this.flippedFor = 0;
    this.prevVel = { x: 0, y: 0, z: 0 };
    const s = this.spec;
    this.bodyId = ctx.physics.addDynamicBox(pos, s.half, s.mass, { yaw });
    ctx.physics.userData.set(this.bodyId, this);
    const zf = s.wheelBase / 2, mx = s.half.x * s.track, my = -s.half.y * 0.6;
    this.mounts = [{ x: mx, y: my, z: zf, front: true }, { x: -mx, y: my, z: zf, front: true }, { x: mx, y: my, z: -zf, front: false }, { x: -mx, y: my, z: -zf, front: false }];
    this.compress = [0, 0, 0, 0];
    this.spin = 0;
    const template = ctx.models?.vehicles?.[type];
    this.modelSource = template ? 'glb' : 'code';
    this.mesh = template ? instantiateVehicleModel(template, s) : buildVehicleMesh(s);
    ctx.scene?.add(this.mesh.root);
    this.blob = PS2 && ctx.scene ? new BlobShadow(ctx.scene, s.half.x * 2.5, s.half.z * 2.3) : null;
    this.off = ctx.physics.addPreStep((dt) => this.applyForces(dt));
    ctx.vehicles?.push(this);
    this.sync();
  }

  position() { return this.ctx.physics.positionOf(this.bodyId); }
  quat() { return this.ctx.physics.rotationOf(this.bodyId); }
  forward() { return rot(this.quat(), { x: 0, y: 0, z: 1 }); }
  right() { return rot(this.quat(), { x: -1, y: 0, z: 0 }); }
  up() { return rot(this.quat(), { x: 0, y: 1, z: 0 }); }
  yaw() { const f = this.forward(); return Math.atan2(f.x, f.z); }
  velocity() { return this.ctx.physics.velocityOf(this.bodyId); }
  speed() { const v = this.velocity(); return Math.hypot(v.x, v.y, v.z); }
  forwardSpeed() { return dot(this.velocity(), this.forward()); }
  isFlipped() { return this.up().y < 0.2 && this.flippedFor > 2; }
  isInWater() { const l = this.ctx.layout; return !!l && this.position().y < l.waterLevel + 0.1; }

  setOrientation(yaw, pitch, roll) {
    this.ctx.physics.setPositionAndRotation(this.bodyId, this.position(), quatFromEuler(yaw, pitch, roll));
  }
  /** Puts the car back on its wheels, keeping its heading, a little above where it lies. */
  rightCar() {
    const p = this.position();
    this.ctx.physics.setPositionAndRotation(this.bodyId, { x: p.x, y: p.y + 1.5, z: p.z }, quatFromEuler(this.yaw(), 0, 0));
    this.flippedFor = 0;
  }

  applyForces(dt) {
    if (this.disposed) return;
    const P = this.ctx.physics, s = this.spec;
    const q = this.quat(), pos = this.position();
    const fwd = rot(q, { x: 0, y: 0, z: 1 }), right = rot(q, { x: -1, y: 0, z: 0 }), up = rot(q, { x: 0, y: 1, z: 0 });
    const down = { x: -up.x, y: -up.y, z: -up.z };
    const powered = !this.wrecked && !this.isInWater();
    const speedF = dot(P.velocityOf(this.bodyId), fwd);
    const steerAngle = this.steer * s.maxSteer / (1 + Math.abs(speedF) / 25);
    const cs = Math.cos(steerAngle), sn = Math.sin(steerAngle);
    const wm = s.mass / 4;
    const k = (s.mass * 9.81) / 4 / 0.18;       // spring: 0.18 m static compression
    const c = 0.7 * 2 * Math.sqrt(k * wm);

    this.mounts.forEach((m, i) => {
      const lp = rot(q, m);
      const p = { x: pos.x + lp.x, y: pos.y + lp.y, z: pos.z + lp.z };
      const hit = P.raycast(p, down, REST + s.radius, { ignore: this.bodyId });
      if (!hit) { this.compress[i] = 0; return; }
      const comp = Math.min(REST, REST + s.radius - hit.distance);
      this.compress[i] = comp;
      const pv = P.pointVelocity(this.bodyId, p);
      const normal = Math.max(0, k * comp - c * dot(pv, up));
      P.applyImpulse(this.bodyId, { x: up.x * normal * dt, y: up.y * normal * dt, z: up.z * normal * dt }, p);

      // tyre forces act at the wheel's x/z but at centre-of-mass height, so they don't pitch the car
      const pc = { x: p.x, y: pos.y, z: p.z };
      const wf = m.front ? { x: fwd.x * cs + right.x * sn, y: fwd.y * cs + right.y * sn, z: fwd.z * cs + right.z * sn } : fwd;
      const wr = m.front ? { x: right.x * cs - fwd.x * sn, y: right.y * cs - fwd.y * sn, z: right.z * cs - fwd.z * sn } : right;
      const vLong = dot(pv, wf), vLat = dot(pv, wr);
      const mu = MU * (!m.front && this.handbrake ? GRIP_LOSS_HANDBRAKE : 1);
      const cap = mu * normal * dt;

      let longImp = 0;
      if (powered && this.throttle !== 0) {
        const limit = this.throttle > 0 ? s.topSpeed : 8;
        const falloff = Math.max(0, 1 - Math.abs(speedF) / limit);
        longImp = this.throttle * (s.engineTorque / 4) * falloff * dt;
      }
      if (this.brake > 0 || this.handbrake) {
        const b = Math.min(this.brake * s.mass * 12 / 4 * dt, Math.abs(vLong) * wm, cap);
        longImp -= Math.sign(vLong) * b;
      }
      if (this.throttle === 0 && this.brake === 0) longImp -= vLong * wm * 0.05 * dt;
      longImp = Math.max(-cap, Math.min(cap, longImp));
      const latImp = Math.max(-cap, Math.min(cap, -vLat * wm));
      P.applyImpulse(this.bodyId, {
        x: wf.x * longImp + wr.x * latImp, y: wf.y * longImp + wr.y * latImp, z: wf.z * longImp + wr.z * latImp,
      }, pc);
    });
  }

  sync() {
    const p = this.position(), q = this.quat();
    this.mesh.root.position.set(p.x, p.y, p.z);
    this.mesh.root.quaternion.set(q.x, q.y, q.z, q.w);
    this.blob?.update(p.x, this.ctx.layout ? this.ctx.layout.heightAt(p.x, p.z) + 0.12 : p.y - 0.5, p.z, this.yaw());
    const s = this.spec;
    this.mounts.forEach((m, i) => {
      const w = this.mesh.wheels[i];
      w.pivot.position.set(m.x + Math.sign(m.x) * 0.0, m.y - (REST - this.compress[i]) , m.z);
      w.pivot.rotation.y = m.front ? -this.steer * s.maxSteer * 0.6 : 0;
      w.spin.rotation.x = this.spin;
    });
  }

  update(dt) {
    const up = this.up();
    this.flippedFor = up.y < 0.2 ? this.flippedFor + dt : 0;
    const v = this.velocity();
    const dv = Math.hypot(v.x - this.prevVel.x, v.y - this.prevVel.y, v.z - this.prevVel.z);
    if (dt > 0 && dv > 6 && !this.justSpawned) applyCrashDamage(this, dv);
    this.justSpawned = false;
    this.prevVel = v;
    this.spin += (this.forwardSpeed() / this.spec.radius) * dt;
    this.sync();
  }

  dispose() {
    this.disposed = true;
    this.off?.();
    this.ctx.scene?.remove(this.mesh.root);
    this.blob?.dispose();
    this.ctx.physics.removeBody(this.bodyId);
    const i = this.ctx.vehicles?.indexOf(this);
    if (i >= 0) this.ctx.vehicles.splice(i, 1);
  }
}
