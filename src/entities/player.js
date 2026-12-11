import * as THREE from 'three';
import { buildHumanoid } from './humanoid.js';
import { BlobShadow } from '../engine/blobShadow.js';
import { PS2 } from '../engine/style.js';
import { createHealth } from '../gameplay/health.js';
import { SafePointTracker, RespawnMonitor, insideAnyBuilding } from './spawn.js';
import { nearestEnterable, exitPosition } from './vehicle.js';

export const SPEEDS = { walk: 1.8, run: 4.5, sprint: 7 };
const RADIUS = 0.35, HEIGHT = 1.8, GRAVITY = 20, JUMP_V = Math.sqrt(2 * GRAVITY * 1.0);

let nextId = 1;

export class Player {
  constructor(ctx, spawn) {
    this.id = nextId++;
    this.kind = 'player';
    this.ctx = ctx;
    this.health = createHealth(100);
    this.onFoot = true;
    this.vehicle = null;
    this.velocity = { x: 0, y: 0, z: 0 };
    this.pending = null;
    this.facing = 0;
    this.tracker = new SafePointTracker({ waterLevel: ctx.layout.waterLevel, initial: spawn });
    this.monitor = new RespawnMonitor();
    this.checkTimer = 0;

    const { physics } = ctx;
    const J = physics.Jolt;
    this.J = J;
    const cs = new J.CharacterVirtualSettings();
    cs.mMass = 80;
    cs.mMaxSlopeAngle = (50 * Math.PI) / 180;
    cs.mShape = new J.CapsuleShape((HEIGHT - 2 * RADIUS) / 2, RADIUS);
    cs.mUp = new J.Vec3(0, 1, 0);
    cs.mSupportingVolume = new J.Plane(new J.Vec3(0, 1, 0), -RADIUS);
    const pos = new J.RVec3(spawn.x, spawn.y + HEIGHT / 2 + 0.05, spawn.z);
    this.character = new J.CharacterVirtual(cs, pos, new J.Quat(0, 0, 0, 1), physics.system);
    J.destroy(cs); J.destroy(pos);
    this.ext = new J.ExtendedUpdateSettings();
    this.ext.mStickToFloorStepDown = new J.Vec3(0, -0.5, 0);
    this.ext.mWalkStairsStepUp = new J.Vec3(0, 0.4, 0);
    this.gravityVec = new J.Vec3(0, -GRAVITY, 0);
    this.tmp = new J.Vec3(0, 0, 0);

    const colors = { shirt: 0xd9a21b, pants: 0x2a3a5a, skin: 0xe0b090 };
    // ozz-driven GLB character when the model assets are loaded, otherwise the code-built humanoid
    this.model = ctx.models?.character ? ctx.models.character(colors) : buildHumanoid(colors);
    this.model.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    ctx.scene.add(this.model.root);
    this.blob = PS2 ? new BlobShadow(ctx.scene, 0.9, 0.9) : null;
    this.placeModel();
  }

  /** Feet position. */
  pos() {
    const p = this.character.GetPosition();
    return { x: p.GetX(), y: p.GetY() - HEIGHT / 2, z: p.GetZ() };
  }

  grounded() { return this.character.GetGroundState() === this.J.EGroundState_OnGround; }

  placeModel() {
    const p = this.pos();
    this.model.root.position.set(p.x, p.y, p.z);
    this.model.root.rotation.y = this.facing;
    this.blob?.update(p.x, p.y, p.z);
    this.blob?.setVisible(this.model.root.visible);
  }

  setPosition(x, y, z) {
    const p = new this.J.RVec3(x, y + HEIGHT / 2 + 0.05, z);
    this.character.SetPosition(p);
    this.J.destroy(p);
    this.velocity = { x: 0, y: 0, z: 0 };
    this.placeModel();
  }

  /** Moves the player to (x,z) once that chunk (and so its physics ground) has loaded. */
  teleport(x, z) { this.pending = { x, z }; }

  respawn() {
    const p = this.tracker.last();
    this.setPosition(p.x, p.y + 0.3, p.z);
    this.monitor.reset();
  }

  update(dt, ctx) {
    const { physics, input, layout } = ctx;
    if (this.pending) {
      if (!ctx.chunks.has(this.pending.x, this.pending.z)) return;
      const { x, z } = this.pending;
      this.pending = null;
      this.setPosition(x, layout.heightAt(x, z) + 0.3, z);
      this.tracker.point = { x, y: layout.heightAt(x, z), z };
      return;
    }
    if (input.pressed('KeyF')) {
      if (this.onFoot) { const v = nearestEnterable(this.pos(), ctx.vehicles ?? []); if (v) this.enter(v); }
      else { this.exit(); return; }
    }
    if (!this.onFoot) { this.drive(dt, ctx); return; }

    // desired horizontal velocity relative to the camera
    const yaw = ctx.rig.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const f = (input.held('KeyW') ? 1 : 0) - (input.held('KeyS') ? 1 : 0);
    const r = (input.held('KeyD') ? 1 : 0) - (input.held('KeyA') ? 1 : 0);
    let mx = fx * f + rx * r, mz = fz * f + rz * r;
    const len = Math.hypot(mx, mz);
    const moving = len > 0;
    const speed = input.held('ShiftLeft') || input.held('ShiftRight') ? SPEEDS.sprint
      : input.held('ControlLeft') || input.held('AltLeft') ? SPEEDS.walk : SPEEDS.run;
    if (moving) { mx = (mx / len) * speed; mz = (mz / len) * speed; }
    const k = Math.min(1, dt * 12);
    this.velocity.x += (mx - this.velocity.x) * k;
    this.velocity.z += (mz - this.velocity.z) * k;

    const grounded = this.grounded();
    if (grounded) {
      this.velocity.y = 0;
      if (input.pressed('Space')) this.velocity.y = JUMP_V;
    } else this.velocity.y -= GRAVITY * dt;

    this.tmp.Set(this.velocity.x, this.velocity.y, this.velocity.z);
    this.character.SetLinearVelocity(this.tmp);
    this.character.ExtendedUpdate(dt, this.gravityVec, this.ext, physics.bpFilter, physics.objFilter, physics.bodyFilter, physics.shapeFilter, physics.jolt.GetTempAllocator());
    const v = this.character.GetLinearVelocity();
    this.velocity.y = v.GetY();

    if (moving) {
      const target = Math.atan2(mx, mz);
      let d = target - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * Math.min(1, dt * 12);
    }
    const p = this.pos();
    this.model.play(!grounded ? 'run' : moving ? (speed > SPEEDS.run ? 'run' : speed > SPEEDS.walk ? 'run' : 'walk') : input.lookDown() ? 'aim' : 'idle');
    this.model.update(dt);
    this.placeModel();

    this.tracker.record(p, grounded, dt);
    this.checkTimer += dt;
    const groundY = layout.heightAt(p.x, p.z);
    const inside = this.checkTimer > 0.25 ? insideAnyBuilding(layout, p.x, p.y + 0.9, p.z) : false;
    if (this.checkTimer > 0.25) this.checkTimer = 0;
    if (this.monitor.update(dt, { y: p.y, groundY, waterLevel: layout.waterLevel, insideBuilding: inside })) this.respawn();
  }

  enter(v) {
    this.vehicle = v; v.driver = this; this.onFoot = false;
    this.model.root.visible = false;
    this.velocity = { x: 0, y: 0, z: 0 };
  }

  exit() {
    const v = this.vehicle;
    const p = exitPosition(v, this.ctx.layout);
    v.driver = null; v.throttle = 0; v.steer = 0; v.brake = 0.6;
    this.vehicle = null; this.onFoot = true;
    this.model.root.visible = true;
    this.setPosition(p.x, p.y + 0.2, p.z);
    this.monitor.reset();
  }

  drive(dt, ctx) {
    const { input } = ctx, v = this.vehicle;
    const w = input.held('KeyW'), s = input.held('KeyS');
    const fs = v.forwardSpeed();
    v.throttle = w ? 1 : s && fs <= 1 ? -0.6 : 0;
    v.brake = s && fs > 1 ? 1 : w && fs < -1 ? 1 : 0;
    const target = (input.held('KeyD') ? 1 : 0) - (input.held('KeyA') ? 1 : 0);
    v.steer += (target - v.steer) * Math.min(1, dt * 6);
    v.handbrake = input.held('Space');
    if (input.pressed('KeyR') && v.isFlipped()) v.rightCar();
    const p = v.position();
    const q = new this.J.RVec3(p.x, p.y, p.z);
    this.character.SetPosition(q);
    this.J.destroy(q);
  }

  dispose() { this.ctx.scene.remove(this.model.root); this.blob?.dispose(); }
}
